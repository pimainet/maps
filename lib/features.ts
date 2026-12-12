/**
 * Feature flags dùng chung cho cả client lẫn server.
 *
 * AUTO_POST_ENABLED = false  -> ẩn đăng bài What's New tự động (local posts),
 * API /api/autopost/* và (khi PHOTO_GALLERY_ENABLED cũng tắt) kho ảnh + link /u.
 * Các việc nội dung chuyển sang dạng hướng dẫn thủ công.
 * Muốn bật lại: đổi thành true, đặt AUTOPOST_SECRET, rồi redeploy.
 */
export const AUTO_POST_ENABLED = false

/**
 * PHOTO_GALLERY_ENABLED (mặc định TẮT) -> kho ảnh + link gửi ảnh /u/<token>,
 * duyệt lô ảnh đăng lên thư viện Google Maps (/g/<token>, sao chép tin nhắn Zalo),
 * đăng qua Media API (hoặc tải về đăng tay nếu chưa kết nối Google).
 * Độc lập với AUTO_POST_ENABLED (cờ đó chỉ còn cho bài What's New / local posts).
 * Bật bằng NEXT_PUBLIC_PHOTO_GALLERY_ENABLED=true rồi redeploy.
 * Trước khi bật: chạy migration 037_photo_gallery.sql.
 */
export const PHOTO_GALLERY_ENABLED = process.env.NEXT_PUBLIC_PHOTO_GALLERY_ENABLED === 'true'

/** Kho ảnh và link /u dùng chung cho đăng bài tự động lẫn thư viện Maps. */
export function photosLibraryOn(): boolean {
  return AUTO_POST_ENABLED || PHOTO_GALLERY_ENABLED
}

/**
 * RANK_GRID_ENABLED (mặc định TẮT) -> lưới thứ hạng + bản đồ nhiệt (trang /clients/[id]/rank, API /api/rankgrid*,
 * cron rankgrid-*, VY02/VY04 trong audit). Bật bằng biến môi trường NEXT_PUBLIC_RANK_GRID_ENABLED=true trên Vercel
 * rồi redeploy (biến NEXT_PUBLIC_ được nhúng lúc build nên dùng được cả ở trình duyệt lẫn server).
 * Trước khi bật: chạy migration 027 và đặt DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD + RANKGRID_PINGBACK_SECRET.
 */
export const RANK_GRID_ENABLED = process.env.NEXT_PUBLIC_RANK_GRID_ENABLED === 'true'

/**
 * REVIEW_INBOX_ENABLED (mặc định TẮT) -> hộp thư review: trang /clients/[id]/reviews, link duyệt /r/<token>,
 * API /api/reviews/* và /api/public/reviews. Bật bằng NEXT_PUBLIC_REVIEW_INBOX_ENABLED=true rồi redeploy.
 * Trước khi bật: chạy migration 029_review_inbox.sql (và có ANTHROPIC_API_KEY để soạn nháp).
 * Cron tự lấy review (tốn credit) cần THÊM REVIEW_WATCH_ENABLED=true (chỉ đọc ở server).
 */
export const REVIEW_INBOX_ENABLED = process.env.NEXT_PUBLIC_REVIEW_INBOX_ENABLED === 'true'

export function reviewWatchCronOn(): boolean {
  return REVIEW_INBOX_ENABLED && process.env.REVIEW_WATCH_ENABLED === 'true'
}

/**
 * DONE_FOR_YOU_ENABLED (mặc định TẮT) -> công cụ cho nhân viên của gói Làm Hộ / Toàn Diện (các gói tự mua trên /billing, không phụ thuộc cờ này):
 * hàng đợi công việc của nhân viên (/agency), tạo đơn cho khách (/api/admin/billing/orders), báo cáo tháng.
 * Bật bằng NEXT_PUBLIC_DONE_FOR_YOU_ENABLED=true rồi redeploy. Trước khi bật: chạy migration 032_done_for_you.sql.
 * Từng phần của hàng đợi vẫn theo cờ riêng: bài tự đăng cần AUTO_POST_ENABLED, thư viện ảnh Maps cần PHOTO_GALLERY_ENABLED, phản hồi review cần REVIEW_INBOX_ENABLED,
 * báo cáo thứ hạng cần RANK_GRID_ENABLED.
 */
export const DONE_FOR_YOU_ENABLED = process.env.NEXT_PUBLIC_DONE_FOR_YOU_ENABLED === 'true'

/**
 * OWNER_VIEW_ENABLED (mặc định BẬT; tắt bằng NEXT_PUBLIC_OWNER_VIEW_ENABLED=false) -> màn hình dành cho CHỦ QUÁN (/clients/[id]/owner, API /api/owner):
 * kết quả từ Google (lượt xem, gọi, chỉ đường, bấm website), giá trị nhận được, việc chờ duyệt, việc đã làm.
 * Khách hàng (thành viên được mời và chủ tài khoản tự đăng ký, không phải superadmin) vào màn hình này mặc định. Đặt NEXT_PUBLIC_OWNER_VIEW_ENABLED=false rồi redeploy để tắt. Không cần migration.
 * Số liệu Google cần kết nối Google (business.manage) và bật "Business Profile Performance API" trong Google Cloud.
 * Trang minh hoạ /owner-preview (dữ liệu giả, luôn gắn nhãn) chỉ mở khi chạy dev hoặc NEXT_PUBLIC_OWNER_VIEW_DEMO=true.
 */
export const OWNER_VIEW_ENABLED = process.env.NEXT_PUBLIC_OWNER_VIEW_ENABLED !== 'false'

export function ownerPreviewOn(): boolean {
  return OWNER_VIEW_ENABLED && (process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_OWNER_VIEW_DEMO === 'true')
}

/** Trang minh hoạ báo cáo tháng /report-preview (SML-23): chỉ khi chạy dev hoặc NEXT_PUBLIC_OWNER_VIEW_DEMO=true. Không phụ thuộc OWNER_VIEW_ENABLED vì báo cáo có ở mọi gói trả phí. */
export function reportPreviewOn(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_OWNER_VIEW_DEMO === 'true'
}
