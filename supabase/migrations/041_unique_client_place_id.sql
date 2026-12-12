-- ============================================================
-- 041_unique_client_place_id.sql  (CHƯA ÁP DỤNG — chờ chủ sở hữu duyệt)
-- Mỗi Google Place chỉ thuộc MỘT cơ sở trên toàn hệ thống (không chỉ trong từng tài khoản).
-- Hiện có ràng buộc 006 (workspace_id, place_id); ràng buộc này chặn trùng giữa các tài khoản khác nhau.
--
-- ĐIỀU KIỆN TRƯỚC KHI CHẠY: phải dọn hết các cơ sở trùng đang có, nếu không CREATE UNIQUE INDEX sẽ lỗi.
-- Kiểm tra (phải trả về 0 dòng):
--   SELECT btrim(place_id) AS place_id, count(*) FROM public.clients
--   WHERE place_id IS NOT NULL AND btrim(place_id) <> ''
--   GROUP BY 1 HAVING count(*) > 1;
-- (Cột trong bảng tên là place_id, không phải google_place_id.)
-- Idempotent. Không xoá hay sửa dữ liệu.
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS clients_google_place_id_unique_idx
  ON public.clients (place_id)
  WHERE place_id IS NOT NULL AND btrim(place_id) <> '';
