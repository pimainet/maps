-- ============================================================
-- Migration 045: chặn đăng trùng khi không biết bài đã lên Google hay chưa.
--
-- Trước đây: bài ở 'posting' quá p_minutes (120) mà Make không báo kết quả -> 'cancelled' (last_error = 'timeout')
-- và ảnh về kho 'ready' như chưa từng đăng. Nếu Google thực ra đã đăng bài nhưng bước báo kết quả về hệ thống lỗi,
-- lượt sau có thể chọn lại đúng ảnh đó -> đăng trùng ảnh.
--
-- Sau migration này, CHỈ nhánh 'posting' quá hạn thay đổi:
--   - last_error = 'posting_unconfirmed' (thay cho 'timeout'), để nhân viên biết cần kiểm tra trên Google Maps.
--   - ảnh vẫn về 'ready' nhưng last_posted_at = now(), nên pick_next_post coi như ảnh vừa đăng: cooldown 90 ngày
--     và chặn ảnh gần trùng (phash) cũng áp dụng. used_count KHÔNG tăng (chưa chắc đã đăng).
--   - Nếu Make báo thành công muộn, report_post_result vẫn nhận (route chỉ bỏ qua báo LỖI cho bài cancelled) và ghi posted như cũ.
--   - Nếu kiểm tra thấy bài KHÔNG lên Google: đặt lại last_posted_at của ảnh về giá trị cũ (thường NULL) để dùng lại.
-- Nhánh 'picked' và 'captioned' giữ nguyên y hệt (last_error = 'timeout', ảnh về kho, không đụng last_posted_at).
-- Không đổi chữ ký hàm, không đổi bảng, không đổi route. Idempotent, 1 transaction.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.release_stale_autopost(p_minutes integer DEFAULT 120)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n int; m int;
BEGIN
  -- 1) Bài Make đã nhận ('posting') nhưng không báo kết quả: có thể đã lên Google -> không cho dùng lại ảnh ngay.
  WITH unconfirmed AS (
    UPDATE public.autopost_queue aq SET status = 'cancelled', last_error = 'posting_unconfirmed'
     WHERE aq.status = 'posting' AND aq.locked_at < now() - make_interval(mins => p_minutes)
    RETURNING aq.photo_id
  )
  UPDATE public.client_photos p SET status = 'ready', last_posted_at = now()
    FROM unconfirmed WHERE p.id = unconfirmed.photo_id AND p.status = 'reserved';
  GET DIAGNOSTICS m = ROW_COUNT;

  -- 2) Như cũ: bài chưa từng giao cho Make ('picked' kẹt, 'captioned' quá hạn) -> huỷ, ảnh về kho.
  WITH stale AS (
    UPDATE public.autopost_queue aq SET status = 'cancelled', last_error = 'timeout'
     WHERE (aq.status = 'picked' AND aq.locked_at < now() - make_interval(mins => p_minutes))
        OR (aq.status = 'captioned' AND aq.locked_at < now() - CASE
              WHEN EXISTS (SELECT 1 FROM public.clients cl WHERE cl.id = aq.client_id AND cl.autopost_group IS NOT NULL)
              THEN interval '96 hours' ELSE interval '36 hours' END)
    RETURNING aq.photo_id
  )
  UPDATE public.client_photos p SET status = 'ready'
    FROM stale WHERE p.id = stale.photo_id AND p.status = 'reserved';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n + m;
END $function$;

-- Giữ nguyên quyền: chỉ service_role.
REVOKE ALL ON FUNCTION public.release_stale_autopost(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_stale_autopost(integer) TO service_role;

COMMIT;
