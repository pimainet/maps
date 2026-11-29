# Thư viện ảnh Google Maps

Đăng ảnh định kỳ lên **thư viện** hồ sơ Google Business Profile (không phải bài What's New).

## Bật tính năng

1. Chạy migration `supabase/migrations/037_photo_gallery.sql` trên project maps (chưa tự apply).
2. Đặt `NEXT_PUBLIC_PHOTO_GALLERY_ENABLED=true` trên Vercel rồi redeploy.
3. (Tuỳ chọn, để đăng tự động) khách/staff kết nối Google Business Profile trên trang Kho ảnh. Cần các biến OAuth sẵn có: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, khoá mã hoá token.

`AUTO_POST_ENABLED` vẫn tắt đăng bài local posts. Kho ảnh và link `/u/<token>` mở khi **một trong hai** cờ bật.

Không thêm cron Vercel mới: đề xuất lô + đăng ảnh đã duyệt + xoá file gốc > 30 ngày được gộp vào `/api/cron/billing` (cần `CRON_SECRET` như hiện tại).

## Người dùng thấy gì

- **Nhân viên:** Kho ảnh, gửi/tải ảnh, sửa danh mục (mặt tiền, món, thực đơn…), số ảnh/tuần (mặc định 3), nút **Copy tin nhắn Zalo** (tin ngắn + link `/g/<token>`), đổi link, tải về để đăng tay và bấm **Đã đăng** nếu chưa kết nối Google.
- **Chủ quán (không cần đăng nhập):** mở link, xem ảnh + danh mục, duyệt tất cả / duyệt từng tấm / từ chối. Link hết hạn sau 14 ngày, chỉ của một doanh nghiệp.
- **Đăng tự động:** sau khi duyệt, app gọi Media API bằng token `google_connections` (`business.manage`). Chưa kết nối thì chỉ có luồng đăng tay.

## Bảo vệ dữ liệu

- Token duyệt không cấp qua REST (authenticated không SELECT được cột `token`), không có trong bản xuất tài khoản.
- Ảnh gốc (`original_path`) xoá khỏi Storage sau 30 ngày; ảnh chuẩn hoá giữ để đăng.
- Chỉ lưu tên tài nguyên GBP (`gbp_media_name`), không lưu file ảnh của Google.
