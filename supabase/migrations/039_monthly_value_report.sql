-- ============================================================
-- 039_monthly_value_report.sql  (SML-23, CHƯA ÁP DỤNG — chờ chủ sở hữu duyệt)
-- Báo cáo giá trị hằng tháng cho cả 3 gói trả phí.
--   1) client_monthly_metrics : số liệu Google do nhân viên / chủ quán NHẬP TAY mỗi tháng
--      (cuộc gọi, chỉ đường, vào website, lượt xem; tuỳ chọn: điểm sao, tổng đánh giá).
--   2) client_report_settings : chi tiêu trung bình mỗi khách + tỉ lệ thành khách để ước tính tiền (do chủ quán / nhân viên đặt).
--   3) agency_monthly_reports : thêm link chia sẻ (share_token) có hạn dùng, gửi qua Zalo không cần đăng nhập.
-- Không đụng bảng khác. Idempotent. Không phụ thuộc 038 (dành cho SML-20).
-- Truy cập: chỉ service_role (API server kiểm quyền thành viên / nhân viên trước khi ghi). anon/authenticated không có quyền trực tiếp.
-- ============================================================

-- 1) Số liệu nhập tay theo tháng --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_monthly_metrics (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  client_id     uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  period_month  date NOT NULL CHECK (extract(day FROM period_month) = 1),   -- ngày 1 của tháng (giờ VN)
  calls         integer CHECK (calls IS NULL OR (calls >= 0 AND calls <= 1000000)),
  directions    integer CHECK (directions IS NULL OR (directions >= 0 AND directions <= 1000000)),
  website_clicks integer CHECK (website_clicks IS NULL OR (website_clicks >= 0 AND website_clicks <= 1000000)),
  views         integer CHECK (views IS NULL OR (views >= 0 AND views <= 100000000)),
  rating        numeric(2,1) CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  review_total  integer CHECK (review_total IS NULL OR (review_total >= 0 AND review_total <= 1000000)),
  entered_by    uuid,                                   -- không FK để giữ số liệu khi xoá user
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, period_month)
);
CREATE INDEX IF NOT EXISTS client_monthly_metrics_ws_idx ON public.client_monthly_metrics (workspace_id);
ALTER TABLE public.client_monthly_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_monthly_metrics FROM anon, authenticated;

-- 2) Giả định ước tính tiền, 1 hàng / khách ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_report_settings (
  client_id            uuid PRIMARY KEY REFERENCES public.clients(id) ON DELETE CASCADE,
  workspace_id         uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  avg_order_value_vnd  integer CHECK (avg_order_value_vnd IS NULL OR (avg_order_value_vnd >= 1000 AND avg_order_value_vnd <= 1000000000)),
  conversion_pct       smallint CHECK (conversion_pct IS NULL OR (conversion_pct >= 1 AND conversion_pct <= 100)),
  updated_by           uuid,
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_report_settings_ws_idx ON public.client_report_settings (workspace_id);
ALTER TABLE public.client_report_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_report_settings FROM anon, authenticated;

-- 3) Link chia sẻ báo cáo ---------------------------------------------------------------------------------
ALTER TABLE public.agency_monthly_reports ADD COLUMN IF NOT EXISTS share_token text;
ALTER TABLE public.agency_monthly_reports ADD COLUMN IF NOT EXISTS share_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS agency_reports_share_token_uidx ON public.agency_monthly_reports (share_token) WHERE share_token IS NOT NULL;
-- Cột mới KHÔNG nằm trong GRANT SELECT của authenticated (032) nên khách không đọc được token qua REST; chỉ service_role.
