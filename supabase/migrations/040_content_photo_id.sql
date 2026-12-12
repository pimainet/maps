-- ============================================================
-- 040_content_photo_id.sql  (CHƯA ÁP DỤNG — chờ chủ sở hữu duyệt)
-- Ảnh đi kèm bài đăng.
-- Lưu ảnh anh/chị đã chọn cho mỗi bài (contents.photo_id -> client_photos.id).
-- Tuỳ chọn: chưa chạy thì trang bài viết vẫn gợi ý ảnh hợp nhất và cho đổi / tải ảnh,
-- chỉ là lựa chọn không được lưu lại giữa các lần mở (trình duyệt vẫn nhớ tạm).
-- Chạy được nhiều lần (IF NOT EXISTS). Không xoá hay sửa dữ liệu có sẵn.

ALTER TABLE public.contents
  ADD COLUMN IF NOT EXISTS photo_id uuid REFERENCES public.client_photos(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS contents_photo_id_idx
  ON public.contents (photo_id)
  WHERE photo_id IS NOT NULL;

-- PostgREST nạp lại schema để API thấy cột mới ngay.
NOTIFY pgrst, 'reload schema';
