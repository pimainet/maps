# Màn hình chủ quán (SML-18)

Màn hình riêng cho **chủ doanh nghiệp không biết gì về SEO Maps**. Không dùng thuật ngữ (điểm audit, lưới thứ hạng, NAP, "task").
Mục tiêu: chủ quán thấy rõ khách tìm tới mình ra sao, đã được làm những việc gì, và số tiền bỏ ra đáng giá — kể cả có lời.

- Đường dẫn: `/clients/[id]/owner`.
- Cờ: `NEXT_PUBLIC_OWNER_VIEW_ENABLED=true` (trong `lib/features.ts`, mặc định BẬT; đặt `=false` để tắt). **Không cần migration.**
- API: `GET /api/owner?client_id=…` → `OwnerViewData` (`lib/owner/types.ts`). Quyền: JWT người dùng
  (`getClientById` + RLS) trước khi đọc bằng service role; mọi truy vấn lọc theo `client_id` **và** `workspace_id`.
  Không mở rộng quyền so với trước.
- Trang minh hoạ: `/owner-preview?state=connected|not_connected` — dữ liệu giả (`lib/owner/demo.ts`), luôn gắn nhãn
  "Bản minh hoạ" / "Số liệu minh hoạ". Chỉ mở khi `NODE_ENV !== 'production'` hoặc `NEXT_PUBLIC_OWNER_VIEW_DEMO=true`.

## Ai vào màn hình này lúc đăng nhập?

Hệ thống **không có** membership theo từng quán. Chỉ có `workspace_members.role`:

| Vai trò | Là ai | Khi cờ bật |
|---|---|---|
| `member` (thành viên được mời) | Chủ quán / người được mời xem báo cáo | Mở `/` hoặc giao diện nhân viên → chuyển tới `/clients/[id]/owner`. Một quán thì vào thẳng; nhiều quán thì trang chọn quán (không tự lấy quán mới nhất). Không có nút quay lại giao diện nhân viên; menu chỉ còn Báo cáo / quán, Cài đặt, đăng xuất. |
| `owner` / `admin` | Người mở workspace hoặc quản trị viên (đội vận hành) | Giữ giao diện nhân viên. Trên trang doanh nghiệp có nút **Xem báo cáo chủ quán**; trên báo cáo có nút **Về trang làm việc**. |
| Superadmin nền tảng | `profiles.is_superadmin` | Luôn coi là nhân viên, không bị chuyển hướng — kể cả khi role workspace là `member`. |

Quy tắc nằm ở `lib/owner/access.ts` (có test). Cờ tắt thì không chuyển hướng, không đổi menu.

## Chủ quán thấy gì (theo thứ tự)

1. **Kết quả 4 tuần gần nhất** (Business Profile Performance API `fetchMultiDailyMetricsTimeSeries`):
   lượt khách nhìn thấy quán (tổng 4 loại impressions Maps/Search × mobile/desktop), cuộc gọi, lượt hỏi đường, lượt vào website —
   so với 4 tuần liền trước. Kỳ kết thúc ở *hôm nay − 3 ngày* (giờ VN) vì Google trễ 2–3 ngày.
   - Chưa kết nối Google → khối giải thích + nút **Kết nối Google** (`/api/google-connect/start`), không hiện con số nào.
   - Đã kết nối nhưng Google từ chối/lỗi → nói thật lý do (hết hạn, thiếu quyền, hồ sơ không tìm thấy…), không ước đoán.
2. **Chờ anh/chị duyệt** — một chạm: lô ảnh thư viện (`POST /api/photos/gallery {action:'approve_all'}`, cần cờ thư viện ảnh)
   và bài đăng `waiting_approval` (`PATCH /api/content/[id] {status:'approved'}`).
3. **Nếu thuê lẻ bên ngoài · 30 ngày qua** — sổ từng việc đã làm, cột **Giá thuê lẻ** (không dùng chữ "đơn giá").
   Câu so sánh: "Nếu thuê lẻ, tháng này tốn X đ — anh/chị chỉ trả Y đ cho gói (gấp Z lần)." (Z làm tròn **xuống** 1 chữ số).
   Dòng giải thích: "Giá tham khảo nếu anh/chị thuê người làm lẻ từng việc. Anh/chị chỉ trả theo gói."
   Gói miễn phí: "…anh/chị đang dùng gói miễn phí, không phải trả từng việc." Đây **không** phải phí tính thêm.
4. **Ước tính tiền vào thêm** — có công thức hiển thị và giả định sửa được (lưu `localStorage` theo từng doanh nghiệp).
5. **Khách nói gì về bạn** — điểm sao + tổng đánh giá (snapshot ≤ 30 ngày), số đánh giá mới, % đã phản hồi, thời gian phản hồi TB.
6. **Vị trí khi khách tìm gần quán** — câu chữ đời thường từ lần khảo sát lưới gần nhất (≤ 30 ngày), kèm 3 quán xung quanh.
   Ẩn khi `NEXT_PUBLIC_RANK_GRID_ENABLED` tắt hoặc chưa có lần khảo sát.
7. **Việc đã làm cho bạn · có bằng chứng** — dòng thời gian: ảnh (ảnh thu nhỏ), phản hồi (trích nguyên văn), bài (trích),
   cập nhật hồ sơ, khảo sát vị trí, kiểm tra hồ sơ. Văn bản đều qua `stripPhoneNumbers`.

## Sổ giá trị — nguồn đếm (30 ngày qua)

| Dòng | Đếm từ |
|---|---|
| Ảnh mới lên Google Maps | `photo_gallery_items` status `published`/`manual_done` theo `published_at` (qua `photo_gallery_batches` của khách). Khi thư viện ảnh tắt: `tasks` loại `photo` đã xong. |
| Phản hồi đánh giá | `client_reviews` status `posted`/`manual_copied` theo `status_changed_at`. Khi hộp thư review tắt: thêm `tasks` loại `review` đã xong. |
| Bài đăng | `contents` status `published` theo `published_at` + `autopost_log` thành công không gắn bài viết (tránh đếm trùng). |
| Cập nhật thông tin quán | `tasks` loại `profile_update`/`description_update` đã xong theo `completed_at`. |
| Khảo sát vị trí | `rank_scans` `done`/`partial` theo `completed_at` (chỉ khi cờ lưới bật). |
| Kiểm tra hồ sơ | `audits` status `finalized` theo `created_at`. |

### Bảng giá (sửa ở đâu)

`lib/owner/price-list.ts` → `OWNER_PRICE_LIST`. Đây là **giá tham khảo nếu thuê lẻ** do chính nhà vận hành đặt
(không phải giá thị trường do bên thứ ba công bố, cũng không phải số tiền tính thêm cho khách). Sửa số rồi deploy lại.
Mặc định (VND / đơn vị), hiện trên màn hình dưới cột "Giá thuê lẻ":

| Dòng | Giá |
|---|---|
| Ảnh mới lên Google Maps | 25.000 / ảnh |
| Phản hồi đánh giá | 20.000 / phản hồi |
| Bài đăng trên hồ sơ | 80.000 / bài |
| Cập nhật thông tin quán | 60.000 / lần |
| Khảo sát vị trí quanh quán | 50.000 / lần |
| Kiểm tra toàn bộ hồ sơ | 200.000 / lần |

Giá gói lấy từ `MONTHLY_PRICE_VND` (`lib/billing/plans.ts`) theo gói hiệu lực (`getPlanState`).

## Ước tính doanh thu thêm — giả định

Công thức: `(gọi + hỏi đường kỳ này − kỳ trước) × tỉ lệ thành khách`, làm tròn **xuống** số khách, `× chi tiêu TB/khách`.
Thận trọng có chủ đích: chỉ tính phần **tăng thêm**; không tính lượt xem/website; kỳ trước = 0 → không ước tính;
không tăng → nói thật "chưa tăng", không hiện số.

Mặc định theo ngành (`INDUSTRY_ROI_DEFAULTS`, khớp theo tên ngành tiếng Việt của doanh nghiệp):

| Ngành | Tỉ lệ thành khách | Chi tiêu TB |
|---|---|---|
| Cà phê, trà sữa | 25% | 70.000đ |
| Nhà hàng, quán ăn | 25% | 250.000đ |
| Spa, làm đẹp, tóc, nail | 20% | 400.000đ |
| Nha khoa, phòng khám | 10% | 1.000.000đ |
| Khách sạn, homestay | 10% | 700.000đ |
| Cửa hàng bán lẻ | 20% | 300.000đ |
| Ngành khác | 15% | 300.000đ |

## Số liệu Google & giới hạn lưu trữ

- Gọi `GET https://businessprofileperformance.googleapis.com/v1/locations/{id}:fetchMultiDailyMetricsTimeSeries`
  một lần cho cả 56 ngày, bằng token của `google_connections` (scope `business.manage`, tự refresh qua `getValidAccessToken`).
- **Không lưu DB.** Chỉ giữ trong bộ nhớ tiến trình 6 giờ (`PERF_CACHE_TTL_MS`), lỗi tạm thời giữ 10 phút — luôn dưới giới hạn 30 ngày.
- Điểm sao/tổng đánh giá (snapshot) và tên/điểm quán xung quanh (khảo sát lưới) chỉ hiển thị nếu được lấy trong 30 ngày.
- Cần bật **Business Profile Performance API** trong Google Cloud project của OAuth client (khác với Business Information API).

## Kiểm thử

- `scripts/test-owner-view.ts` (trong `test:logic`): sổ giá trị, so sánh thuê lẻ vs gói (không có chữ "đơn giá"),
  "gấp X lần" làm tròn xuống, ước tính doanh thu (chỉ phần tăng, từ chối khi không có mốc/không tăng), kỳ 28+28 ngày
  theo giờ VN, cộng số liệu Performance API, % thay đổi, sức khoẻ review, câu chữ không thuật ngữ, bản minh hoạ luôn
  `demo: true` và không có số điện thoại, quy tắc chuyển hướng theo vai trò.
- Ảnh chụp: chạy `next dev` với `NEXT_PUBLIC_OWNER_VIEW_ENABLED=true`, mở `/owner-preview?state=connected` và `?state=not_connected`.

## Bật lên production

1. Mặc định bật; muốn tắt: Vercel `NEXT_PUBLIC_OWNER_VIEW_ENABLED=false` → redeploy.
2. Google Cloud: bật Business Profile Performance API cho project OAuth.
3. Không có migration.
