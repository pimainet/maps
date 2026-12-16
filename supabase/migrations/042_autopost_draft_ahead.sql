-- ============================================================
-- Migration 042: Soạn bài trước một ngày (autopost "draft" chiều hôm trước, "post" lúc 9:00).
--
-- Thêm tham số p_due_ahead_hours (mặc định 0) vào pick_next_post: khách được coi là "đến hạn" nếu
-- lần đăng thành công gần nhất cũ hơn (autopost_every_days ngày - p_due_ahead_hours giờ).
--   * p_due_ahead_hours = 0  -> y hệt hàm cũ (lượt 9:00 hiện tại không đổi hành vi).
--   * p_due_ahead_hours = 24 -> lượt soạn lúc 15:00 bắt được khách sẽ đến hạn trước 15:00 hôm sau,
--     để chủ cơ sở / nhân viên duyệt buổi tối và 9:00 sáng hôm sau bài lên đúng ngày.
-- Giới hạn tối đa 48 giờ trong SQL (route chỉ cho tối đa 30).
--
-- Không đổi: luật một bài đang chạy mỗi khách (uq_autopost_queue_active), chọn ảnh, release_stale_autopost
-- (picked/posting > 120 phút, captioned > 36 giờ kể từ lúc duyệt; needs_review không tự huỷ).
--
-- Phải DROP hàm cũ (7 tham số) vì đổi chữ ký; nếu chỉ CREATE OR REPLACE sẽ thành 2 hàm trùng tên và
-- PostgREST báo lỗi "could not choose the best candidate function". Chạy trong 1 transaction.
-- Thứ tự triển khai: chạy migration này TRƯỚC khi gọi prepare với {"mode":"draft"}.
-- Lời gọi cũ {"limit":20} không gửi p_due_ahead_hours nên chạy được cả trước lẫn sau migration.
-- Idempotent: chạy lại an toàn.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.pick_next_post(uuid, int, text, text[], int, int, numeric);

CREATE OR REPLACE FUNCTION public.pick_next_post(
  p_client_id uuid DEFAULT NULL,       -- NULL = mọi khách đến lượt
  p_limit int DEFAULT 20,
  p_topic text DEFAULT NULL,
  p_topic_tags text[] DEFAULT '{}',
  p_cooldown_days int DEFAULT 90,
  p_phash_threshold int DEFAULT 8,
  p_min_quality numeric DEFAULT 0.5,
  p_due_ahead_hours int DEFAULT 0      -- >0: soạn trước cho khách đến hạn trong N giờ tới (tối đa 48)
) RETURNS TABLE (
  queue_id uuid, client_id uuid, workspace_id uuid, client_name text,
  location_resource text, photo_id uuid, storage_bucket text, storage_path text,
  ai_description text, ai_tags text[], cta_type text, cta_url text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record;
  ph record;
  q_id uuid;
  loc text;
BEGIN
  FOR c IN
    SELECT cl.id, cl.workspace_id, cl.name, cl.autopost_cta, cl.autopost_cta_url,
           cl.gbp_location_resource AS agency_loc
    FROM public.clients cl
    WHERE cl.autopost_enabled
      AND (p_client_id IS NULL OR cl.id = p_client_id)
      -- chưa có bài đang chạy dở
      AND NOT EXISTS (SELECT 1 FROM public.autopost_queue aq
                      WHERE aq.client_id = cl.id
                        AND aq.status IN ('picked','captioned','needs_review','posting'))
      -- đến hạn theo tần suất (tính từ lần đăng thành công gần nhất)
      AND NOT EXISTS (SELECT 1 FROM public.autopost_log al
                      WHERE al.client_id = cl.id AND al.success
                        AND al.created_at > now() + make_interval(hours => least(greatest(coalesce(p_due_ahead_hours, 0), 0), 48))
                                            - make_interval(days => cl.autopost_every_days))
    ORDER BY cl.id
    LIMIT greatest(p_limit, 1)
    FOR UPDATE OF cl SKIP LOCKED
  LOOP
    -- location: ưu tiên chế độ agency (clients.gbp_location_resource), sau đó
    -- connection self-serve của chính khách (google_connections, migration 013).
    loc := c.agency_loc;
    IF loc IS NULL THEN
      SELECT gc.gbp_location_resource INTO loc
      FROM public.google_connections gc
      WHERE gc.client_id = c.id AND gc.status = 'connected';
    END IF;
    CONTINUE WHEN loc IS NULL;

    SELECT p.* INTO ph
    FROM public.client_photos p
    WHERE p.client_id = c.id
      AND p.status = 'ready'
      AND p.storage_path IS NOT NULL
      AND coalesce(p.quality_score, 0) >= p_min_quality
      AND (p.last_posted_at IS NULL OR p.last_posted_at < now() - make_interval(days => p_cooldown_days))
      -- không gần trùng ảnh nào đã đăng trong cửa sổ cooldown
      AND NOT EXISTS (
        SELECT 1 FROM public.client_photos used
        WHERE used.client_id = c.id AND used.id <> p.id
          AND used.last_posted_at > now() - make_interval(days => p_cooldown_days)
          AND used.phash IS NOT NULL AND p.phash IS NOT NULL
          AND public.phash_distance(used.phash, p.phash) <= p_phash_threshold)
    ORDER BY
      p.used_count ASC,                                                   -- ảnh chưa dùng trước
      cardinality(ARRAY(SELECT unnest(p.ai_tags) INTERSECT SELECT unnest(p_topic_tags))) DESC, -- khớp chủ đề
      p.quality_score DESC NULLS LAST,
      random()
    LIMIT 1
    FOR UPDATE OF p SKIP LOCKED;

    CONTINUE WHEN ph.id IS NULL;

    INSERT INTO public.autopost_queue (workspace_id, client_id, photo_id, topic, topic_tags, cta_type, cta_url, status, locked_at)
    VALUES (c.workspace_id, c.id, ph.id, p_topic, coalesce(p_topic_tags,'{}'),
            c.autopost_cta, c.autopost_cta_url, 'picked', now())
    RETURNING id INTO q_id;

    UPDATE public.client_photos SET status = 'reserved' WHERE id = ph.id;

    queue_id := q_id; client_id := c.id; workspace_id := c.workspace_id; client_name := c.name;
    location_resource := loc; photo_id := ph.id; storage_bucket := ph.storage_bucket;
    storage_path := ph.storage_path; ai_description := ph.ai_description; ai_tags := ph.ai_tags;
    cta_type := c.autopost_cta; cta_url := c.autopost_cta_url;
    RETURN NEXT;
    ph := NULL;
  END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int) TO service_role;

COMMENT ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int) IS
  'Chọn ảnh + tạo hàng đợi cho khách đến hạn. p_due_ahead_hours > 0: soạn trước (lượt draft chiều hôm trước).';

COMMIT;

NOTIFY pgrst, 'reload schema';
