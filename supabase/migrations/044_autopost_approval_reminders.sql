-- ============================================================
-- Migration 044: Nhắc duyệt bài theo gói (việc 3).
--
-- Chỉ áp dụng cho bài do lượt soạn trước (prepare mode "draft", việc 1) tạo ra. Bài cũ (slot_at = NULL), ví dụ bài
-- đang chờ duyệt của Hoàng Xuân, KHÔNG bao giờ bị đụng tới: không hết hạn, không vào danh sách gửi link.
--
-- 1) autopost_queue thêm cột (đều NULL được, không đổi dữ liệu cũ):
--    slot_at                lượt đăng 9:00 (giờ Việt Nam) mà bài được soạn cho.
--    approver               'owner' (chủ cơ sở duyệt qua link /p/<token>) | 'staff' (nhân viên duyệt trên /agency).
--    approval_link_sent_at  lúc đã gửi link duyệt (Zalo OA sau này ghi vào đây).
--    approval_reminded_at   lúc đã nhắc lại 1 lần.
--    skipped_at             lúc bài bị bỏ lượt vì chủ cơ sở chưa duyệt kịp.
-- 2) skip_unapproved_autopost(): bài 'needs_review' có approver = 'owner' và slot_at đã qua -> 'cancelled',
--    last_error = 'skipped_unapproved', ảnh về kho. Cơ sở hết bị chặn, lượt soạn sau tạo bài mới.
--    Bài của gói Làm hộ (approver = 'staff') không bị bỏ lượt tự động.
-- 3) autopost_approval_outbox(kind): danh sách bài cần gửi link ('send') hoặc cần nhắc ('remind') cho Zalo OA.
-- 4) autopost_mark_approval_message(queue_id, kind): ghi đã gửi / đã nhắc, mỗi việc đúng 1 lần (giữ chỗ trước khi gửi).
--
-- Không đổi hàm nào có sẵn. Chỉ service_role gọi được 3 hàm mới. Idempotent, 1 transaction.
-- ============================================================

BEGIN;

ALTER TABLE public.autopost_queue ADD COLUMN IF NOT EXISTS slot_at timestamptz;
ALTER TABLE public.autopost_queue ADD COLUMN IF NOT EXISTS approver text;
ALTER TABLE public.autopost_queue ADD COLUMN IF NOT EXISTS approval_link_sent_at timestamptz;
ALTER TABLE public.autopost_queue ADD COLUMN IF NOT EXISTS approval_reminded_at timestamptz;
ALTER TABLE public.autopost_queue ADD COLUMN IF NOT EXISTS skipped_at timestamptz;
ALTER TABLE public.autopost_queue DROP CONSTRAINT IF EXISTS autopost_queue_approver_chk;
ALTER TABLE public.autopost_queue ADD CONSTRAINT autopost_queue_approver_chk CHECK (approver IS NULL OR approver IN ('owner', 'staff'));
CREATE INDEX IF NOT EXISTS idx_autopost_queue_slot_pending
  ON public.autopost_queue (slot_at) WHERE status = 'needs_review' AND slot_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_autopost_queue_skipped
  ON public.autopost_queue (skipped_at DESC) WHERE skipped_at IS NOT NULL;

-- 2) Bỏ lượt bài chủ cơ sở chưa duyệt khi đã qua giờ đăng --------------------------------------
CREATE OR REPLACE FUNCTION public.skip_unapproved_autopost()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  WITH s AS (
    UPDATE public.autopost_queue
       SET status = 'cancelled', last_error = 'skipped_unapproved', skipped_at = now()
     WHERE status = 'needs_review'
       AND approver = 'owner'
       AND slot_at IS NOT NULL
       AND slot_at <= now()
    RETURNING id, photo_id
  ), freed AS (
    UPDATE public.client_photos p SET status = 'ready'
      FROM s WHERE p.id = s.photo_id AND p.status = 'reserved'
    RETURNING p.id
  )
  SELECT count(*) INTO n FROM s;
  RETURN n;
END $$;

-- 3) Hộp thư đi cho Zalo OA ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.autopost_approval_outbox(
  p_kind text, p_remind_after_minutes int DEFAULT 180, p_limit int DEFAULT 50
) RETURNS TABLE (
  queue_id uuid, client_id uuid, workspace_id uuid, client_name text,
  slot_at timestamptz, approval_link_sent_at timestamptz, created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.client_id, q.workspace_id, c.name, q.slot_at, q.approval_link_sent_at, q.created_at
  FROM public.autopost_queue q
  JOIN public.clients c ON c.id = q.client_id
  WHERE q.status = 'needs_review'
    AND q.approver = 'owner'
    AND q.slot_at IS NOT NULL
    AND q.slot_at > now()
    AND (
      (p_kind = 'send' AND q.approval_link_sent_at IS NULL)
      OR (p_kind = 'remind' AND q.approval_link_sent_at IS NOT NULL AND q.approval_reminded_at IS NULL
          AND q.approval_link_sent_at <= now() - make_interval(mins => greatest(coalesce(p_remind_after_minutes, 180), 0)))
    )
  ORDER BY q.slot_at, q.created_at
  LIMIT greatest(least(coalesce(p_limit, 50), 200), 1)
$$;

-- 4) Ghi đã gửi / đã nhắc (mỗi việc 1 lần). Bên gửi gọi 'sent' / 'reminded' TRƯỚC khi gửi; chỉ gửi khi ok = true.
--    Gửi lỗi thì gọi 'send_failed' / 'remind_failed' để bài quay lại danh sách.
CREATE OR REPLACE FUNCTION public.autopost_mark_approval_message(p_queue_id uuid, p_kind text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.autopost_queue%ROWTYPE;
BEGIN
  SELECT * INTO q FROM public.autopost_queue WHERE id = p_queue_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  IF p_kind NOT IN ('sent', 'reminded', 'send_failed', 'remind_failed') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_kind');
  END IF;
  IF p_kind = 'send_failed' THEN
    IF q.approval_reminded_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already_reminded'); END IF;
    UPDATE public.autopost_queue SET approval_link_sent_at = NULL WHERE id = q.id;
    RETURN jsonb_build_object('ok', true);
  END IF;
  IF p_kind = 'remind_failed' THEN
    UPDATE public.autopost_queue SET approval_reminded_at = NULL WHERE id = q.id;
    RETURN jsonb_build_object('ok', true);
  END IF;
  IF q.status <> 'needs_review' OR q.approver IS DISTINCT FROM 'owner' OR q.slot_at IS NULL OR q.slot_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', q.status);
  END IF;
  IF p_kind = 'sent' THEN
    IF q.approval_link_sent_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already'); END IF;
    UPDATE public.autopost_queue SET approval_link_sent_at = now() WHERE id = q.id;
    RETURN jsonb_build_object('ok', true);
  END IF;
  -- reminded
  IF q.approval_link_sent_at IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_sent'); END IF;
  IF q.approval_reminded_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'already'); END IF;
  UPDATE public.autopost_queue SET approval_reminded_at = now() WHERE id = q.id;
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE EXECUTE ON FUNCTION public.skip_unapproved_autopost() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.autopost_approval_outbox(text, int, int) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.autopost_mark_approval_message(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.skip_unapproved_autopost() TO service_role;
GRANT EXECUTE ON FUNCTION public.autopost_approval_outbox(text, int, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.autopost_mark_approval_message(uuid, text) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
