-- ============================================================
-- Migration 043: Nhóm lịch cố định A / B / C cho tự đăng bài (việc 2).
--
-- 1) clients.autopost_group: NULL (mặc định, như cũ) hoặc 'A' | 'B' | 'C'.
--    Ngày của nhóm do app tính (lib/autopost/prepare-mode.ts): 16/12/2026 = A, 17/12 = B, 18/12 = C, rồi lặp lại.
-- 2) pick_next_post thêm p_group, p_include_ungrouped (mặc định NULL / true = không lọc, y hệt 042).
--    Thân hàm giữ nguyên 042, chỉ thêm 1 điều kiện lọc nhóm.
-- 3) release_stale_autopost: bài ĐÃ DUYỆT của cơ sở CÓ nhóm được giữ tới 96 giờ (thay vì 36 giờ), để bài duyệt
--    trễ (sau lượt 9:00 ngày nhóm) chờ được tới ngày nhóm kế tiếp (3 ngày sau). Cơ sở chưa gán nhóm: giữ 36 giờ như cũ.
--    Các nhánh khác (picked/posting quá p_minutes; needs_review không tự huỷ) giữ nguyên.
--
-- Không đổi hàm nào khác. Chạy được cả khi chưa có 042 (xoá cả chữ ký 7 và 8 tham số). Idempotent, 1 transaction.
-- Thứ tự triển khai: migration này trước, sau đó mới gửi "group" từ Make. Lời gọi không có "group" chạy được trước và sau.
-- ============================================================

BEGIN;

-- 1) Cột nhóm ----------------------------------------------------------------------------------
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS autopost_group text;
ALTER TABLE public.clients DROP CONSTRAINT IF EXISTS clients_autopost_group_chk;
ALTER TABLE public.clients ADD CONSTRAINT clients_autopost_group_chk
  CHECK (autopost_group IS NULL OR autopost_group IN ('A', 'B', 'C'));
CREATE INDEX IF NOT EXISTS idx_clients_autopost_group ON public.clients (autopost_group) WHERE autopost_group IS NOT NULL;
COMMENT ON COLUMN public.clients.autopost_group IS
  'Nhóm lịch tự đăng: NULL = theo nhịp 3 ngày như cũ; A/B/C = chỉ soạn chiều hôm trước và đăng 9:00 đúng ngày của nhóm.';

-- 2) pick_next_post ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.pick_next_post(uuid, int, text, text[], int, int, numeric);
DROP FUNCTION IF EXISTS public.pick_next_post(uuid, int, text, text[], int, int, numeric, int);

CREATE OR REPLACE FUNCTION public.pick_next_post(
  p_client_id uuid DEFAULT NULL,       -- NULL = mọi khách đến lượt
  p_limit int DEFAULT 20,
  p_topic text DEFAULT NULL,
  p_topic_tags text[] DEFAULT '{}',
  p_cooldown_days int DEFAULT 90,
  p_phash_threshold int DEFAULT 8,
  p_min_quality numeric DEFAULT 0.5,
  p_due_ahead_hours int DEFAULT 0,     -- >0: soạn trước cho khách đến hạn trong N giờ tới (tối đa 48)
  p_group text DEFAULT NULL,           -- NULL = không lọc nhóm (như cũ); 'A'|'B'|'C' = chỉ nhóm đó
  p_include_ungrouped boolean DEFAULT true -- khi có p_group: phục vụ thêm cơ sở chưa gán nhóm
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
      -- nhóm lịch cố định (043)
      AND (p_group IS NULL OR cl.autopost_group = p_group
           OR (coalesce(p_include_ungrouped, true) AND cl.autopost_group IS NULL))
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

REVOKE EXECUTE ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int, text, boolean) TO service_role;
COMMENT ON FUNCTION public.pick_next_post(uuid, int, text, text[], int, int, numeric, int, text, boolean) IS
  'Chọn ảnh + tạo hàng đợi cho khách đến hạn. p_due_ahead_hours > 0: soạn trước. p_group: chỉ một nhóm lịch (+ cơ sở chưa gán nhóm nếu p_include_ungrouped).';

-- 3) release_stale_autopost (cùng chữ ký, CREATE OR REPLACE giữ nguyên quyền) ------------------
CREATE OR REPLACE FUNCTION public.release_stale_autopost(p_minutes int DEFAULT 120)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  WITH stale AS (
    UPDATE public.autopost_queue aq SET status = 'cancelled', last_error = 'timeout'
     WHERE (aq.status IN ('picked', 'posting') AND aq.locked_at < now() - make_interval(mins => p_minutes))
        OR (aq.status = 'captioned' AND aq.locked_at < now() - CASE
              WHEN EXISTS (SELECT 1 FROM public.clients cl WHERE cl.id = aq.client_id AND cl.autopost_group IS NOT NULL)
              THEN interval '96 hours' ELSE interval '36 hours' END)
    RETURNING aq.photo_id
  )
  UPDATE public.client_photos p SET status = 'ready'
    FROM stale WHERE p.id = stale.photo_id AND p.status = 'reserved';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
