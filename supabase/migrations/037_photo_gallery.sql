-- ============================================================
-- Migration 037: Thư viện ảnh Google Maps (photo gallery)
--
-- Lô ảnh đề xuất từ kho client_photos -> chủ quán duyệt qua link /g/<token>
-- (sao chép tin nhắn vào Zalo cá nhân, không cần Zalo OA) -> đăng lên
-- thư viện GBP (Media API) hoặc đánh dấu đăng tay nếu chưa kết nối Google.
--
-- Nguyên tắc giống 025 / 035 / 036:
--   * Mọi bảng có workspace_id + client_id; RLS dùng is_workspace_member()
--     / is_superadmin(); (select ...) không bắt buộc vì policy không gọi auth.uid() trực tiếp.
--   * Token duyệt KHÔNG cấp cho authenticated (tránh lộ qua REST). Chỉ service_role đọc/ghi token.
--   * GHI lô/ảnh trong lô chỉ service_role (API đã kiểm tra thành viên, hoặc cron, hoặc link công khai).
--   * Không tạo hàm SECURITY DEFINER mới.
-- Idempotent. CHƯA chạy trên production — chờ duyệt.
-- ============================================================

-- 0) Cấu hình tần suất theo khách (mặc định 3 ảnh/tuần)
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS photo_gallery_per_week int NOT NULL DEFAULT 3
    CONSTRAINT clients_photo_gallery_per_week_range CHECK (photo_gallery_per_week BETWEEN 1 AND 14);

COMMENT ON COLUMN public.clients.photo_gallery_per_week IS 'Số ảnh đề xuất đăng lên thư viện Google Maps mỗi tuần (ICT), mặc định 3.';

-- 1) Lô duyệt ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photo_gallery_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  token text UNIQUE,
  token_expires_at timestamptz,
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','partial','ready_to_publish','publishing','done','cancelled')),
  week_start date NOT NULL,
  proposed_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  last_published_at timestamptz,
  low_library_notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_photo_gallery_batches_open
  ON public.photo_gallery_batches (client_id)
  WHERE status IN ('pending_approval', 'partial', 'ready_to_publish', 'publishing');

CREATE INDEX IF NOT EXISTS idx_photo_gallery_batches_workspace
  ON public.photo_gallery_batches (workspace_id);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_batches_client
  ON public.photo_gallery_batches (client_id, proposed_at DESC);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_batches_week
  ON public.photo_gallery_batches (client_id, week_start);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_batches_token
  ON public.photo_gallery_batches (token)
  WHERE token IS NOT NULL;

COMMENT ON TABLE public.photo_gallery_batches IS 'Lô ảnh đề xuất đăng thư viện Google Maps; token duyệt công khai (hết hạn), không xuất trong bản export tài khoản.';

-- 2) Ảnh trong lô -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photo_gallery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.photo_gallery_batches(id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES public.client_photos(id) ON DELETE CASCADE,
  gbp_category text NOT NULL DEFAULT 'ADDITIONAL'
    CHECK (gbp_category IN ('COVER','PROFILE','LOGO','EXTERIOR','INTERIOR','PRODUCT','AT_WORK',
                            'FOOD_AND_DRINK','MENU','COMMON_AREA','ROOMS','TEAMS','ADDITIONAL')),
  status text NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed','approved','rejected','publishing','published','failed','manual_done')),
  gbp_media_name text,
  published_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  decided_at timestamptz,
  decided_via text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, photo_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_photo_gallery_items_open_photo
  ON public.photo_gallery_items (photo_id)
  WHERE status IN ('proposed','approved','publishing','failed');
CREATE UNIQUE INDEX IF NOT EXISTS uq_photo_gallery_items_done_photo
  ON public.photo_gallery_items (photo_id)
  WHERE status IN ('published','manual_done');
CREATE UNIQUE INDEX IF NOT EXISTS uq_photo_gallery_items_media_name
  ON public.photo_gallery_items (gbp_media_name)
  WHERE gbp_media_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_photo_gallery_items_workspace
  ON public.photo_gallery_items (workspace_id);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_items_batch
  ON public.photo_gallery_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_items_photo
  ON public.photo_gallery_items (photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_gallery_items_status
  ON public.photo_gallery_items (status, published_at);

COMMENT ON TABLE public.photo_gallery_items IS 'Một ảnh trong lô duyệt/đăng thư viện Maps. gbp_media_name lưu mã tài nguyên Media API, không lưu nội dung ảnh Google.';
COMMENT ON COLUMN public.photo_gallery_items.gbp_media_name IS 'accounts/{a}/locations/{l}/media/{id} — chỉ tên tài nguyên, dùng để không đăng trùng.';

-- 3) updated_at -------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_photo_gallery_batches_touch ON public.photo_gallery_batches;
CREATE TRIGGER trg_photo_gallery_batches_touch BEFORE UPDATE ON public.photo_gallery_batches
  FOR EACH ROW EXECUTE FUNCTION public.autopost_touch_updated_at();

DROP TRIGGER IF EXISTS trg_photo_gallery_items_touch ON public.photo_gallery_items;
CREATE TRIGGER trg_photo_gallery_items_touch BEFORE UPDATE ON public.photo_gallery_items
  FOR EACH ROW EXECUTE FUNCTION public.autopost_touch_updated_at();

-- 4) RLS + GRANT (035/036) --------------------------------------------------
ALTER TABLE public.photo_gallery_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_gallery_items   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.photo_gallery_batches FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.photo_gallery_items   FROM PUBLIC, anon, authenticated;

-- Thành viên được ĐỌC lô/ảnh, trừ cột token (chỉ service_role / API dựng link).
GRANT SELECT (
  id, workspace_id, client_id, token_expires_at, status, week_start,
  proposed_at, decided_at, last_published_at, low_library_notified_at,
  created_at, updated_at
) ON public.photo_gallery_batches TO authenticated;

GRANT SELECT ON public.photo_gallery_items TO authenticated;

DROP POLICY IF EXISTS "Members can view photo gallery batches" ON public.photo_gallery_batches;
CREATE POLICY "Members can view photo gallery batches" ON public.photo_gallery_batches
  FOR SELECT TO authenticated
  USING (public.is_superadmin() OR public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Members can view photo gallery items" ON public.photo_gallery_items;
CREATE POLICY "Members can view photo gallery items" ON public.photo_gallery_items
  FOR SELECT TO authenticated
  USING (public.is_superadmin() OR public.is_workspace_member(workspace_id));

-- 5) Retention: gia hạn hàm 033 (gốc + ảnh + token hết hạn) -----------------
-- File gốc khách gửi chỉ cần giữ 30 ngày để đối chiếu; ảnh chuẩn hoá (storage_path) giữ để đăng.
-- Token duyệt hết hạn > 30 ngày: xoá cột token. SQL không xoá file Storage — cron TypeScript dọn original_path.
CREATE OR REPLACE FUNCTION public.run_privacy_retention() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n integer;
  out jsonb := '{}'::jsonb;
BEGIN
  -- a) gbp_snapshots.raw_json: bỏ payload thô của nhà cung cấp
  UPDATE public.gbp_snapshots s
     SET raw_json = COALESCE((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(s.raw_json) e
                               WHERE e.key IN ('source', 'source_used', 'coverage', 'reply_field_present', 'raw_review_count', 'deep')),
                             '{}'::jsonb) || '{"minimized": true}'::jsonb
   WHERE s.raw_json IS NOT NULL AND jsonb_typeof(s.raw_json) = 'object'
     AND NOT (s.raw_json ? 'minimized');
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('snapshot_raw_minimized', n);

  -- b) Review trong snapshot > 30 ngày: bỏ nội dung
  UPDATE public.gbp_snapshots
     SET reviews = '[]'::jsonb
   WHERE COALESCE(captured_at, created_at) < now() - interval '30 days'
     AND reviews IS NOT NULL AND jsonb_typeof(reviews) = 'array' AND jsonb_array_length(reviews) > 0;
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('snapshot_reviews_cleared', n);

  -- c) Snapshot cũ > 90 ngày: xoá, trừ bản ok/partial mới nhất của mỗi doanh nghiệp
  DELETE FROM public.gbp_snapshots s
   WHERE COALESCE(s.captured_at, s.created_at) < now() - interval '90 days'
     AND (s.status NOT IN ('ok', 'partial')
          OR EXISTS (SELECT 1 FROM public.gbp_snapshots t
                      WHERE t.client_id = s.client_id AND t.status IN ('ok', 'partial') AND t.id <> s.id
                        AND COALESCE(t.captured_at, t.created_at) > COALESCE(s.captured_at, s.created_at)));
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('snapshots_deleted', n);

  -- d) Toạ độ lấy từ Places API > 30 ngày
  UPDATE public.clients
     SET latitude = NULL, longitude = NULL, latlng_source = NULL, latlng_cached_at = NULL
   WHERE latlng_source = 'places' AND latlng_cached_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('places_latlng_cleared', n);

  -- e) Tên người viết review
  UPDATE public.client_reviews
     SET author_name = NULL
   WHERE author_name IS NOT NULL
     AND ((status IN ('posted', 'manual_copied', 'ignored', 'replied_elsewhere')
           AND COALESCE(status_changed_at, updated_at, created_at) < now() - interval '90 days')
          OR COALESCE(first_seen_at, created_at) < now() - interval '365 days');
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('review_authors_cleared', n);

  -- f) Lead demo
  UPDATE public.demo_leads SET raw = raw - 'ip'
   WHERE raw ? 'ip' AND created_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('lead_ip_cleared', n);
  DELETE FROM public.demo_leads WHERE created_at < now() - interval '730 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('leads_deleted', n);

  -- g) Yêu cầu tư vấn đã đóng > 730 ngày
  UPDATE public.consultation_requests
     SET contact_name = '[đã ẩn danh]', phone = '[ẩn danh]', email = NULL, message = NULL, updated_at = now()
   WHERE status IN ('won', 'lost') AND created_at < now() - interval '730 days' AND contact_name <> '[đã ẩn danh]';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('consultations_anonymized', n);

  -- h) Cache AI > 30 ngày
  DELETE FROM public.ai_classification_cache WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('ai_cache_deleted', n);

  -- i) Nhật ký kỹ thuật > 365 ngày
  DELETE FROM public.autopost_log WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('autopost_log_deleted', n);
  DELETE FROM public.review_reply_log WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('review_reply_log_deleted', n);
  DELETE FROM public.review_draft_events WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('review_draft_events_deleted', n);
  DELETE FROM public.ai_usage_events WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('ai_usage_events_deleted', n);
  DELETE FROM public.audit_quota_events WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('audit_quota_events_deleted', n);

  -- j) Bằng chứng đồng ý / hồ sơ yêu cầu của tài khoản đã xoá > 5 năm
  DELETE FROM public.consent_records WHERE subject_deleted_at < now() - interval '5 years';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('consent_records_deleted', n);
  DELETE FROM public.data_requests
   WHERE status IN ('done', 'cancelled', 'rejected') AND COALESCE(completed_at, cancelled_at, received_at) < now() - interval '5 years';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('data_requests_deleted', n);

  -- k) Ảnh gốc khách gửi: xoá đường dẫn sau 30 ngày (file Storage do cron TypeScript dọn trước/cùng lúc)
  UPDATE public.client_photos
     SET original_path = NULL
   WHERE original_path IS NOT NULL AND created_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('photo_originals_cleared', n);

  -- l) Token duyệt ảnh đã hết hạn > 30 ngày (link /g không còn dùng được từ lúc hết hạn)
  UPDATE public.photo_gallery_batches
     SET token = NULL
   WHERE token IS NOT NULL AND token_expires_at IS NOT NULL AND token_expires_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; out := out || jsonb_build_object('gallery_tokens_cleared', n);

  DELETE FROM public.privacy_retention_runs WHERE ran_at < now() - interval '365 days';
  INSERT INTO public.privacy_retention_runs (result) VALUES (out);
  RETURN out;
END $$;

REVOKE EXECUTE ON FUNCTION public.run_privacy_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_privacy_retention() TO service_role;
