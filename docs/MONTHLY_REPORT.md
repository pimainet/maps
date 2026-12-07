# Báo cáo giá trị hằng tháng (SML-23)

Mục tiêu: chủ quán mở lên là thấy ngay **vì sao đáng đầu tư tiếp** (họ cũng là người gia hạn tên miền từ năm 2). Ngắn, một màn hình điện thoại, đọc ~20 giây, phong cách ít chữ như SML-19.

## Ai có
Cả 3 gói trả phí: Tự Động, Làm Hộ, Toàn Diện (`ENTITLEMENTS[*].monthlyReport`). Gói Miễn phí không có.
- Làm Hộ / Toàn Diện (khi `NEXT_PUBLIC_DONE_FOR_YOU_ENABLED=true`): cron tạo BẢN NHÁP, nhân viên xem lại rồi "Gửi cho khách". Chủ quán chỉ thấy bản đã gửi.
- Tự Động (và Làm Hộ khi công cụ nhân viên tắt): cron tự công bố + gửi email, chỉ khi báo cáo có ít nhất một khối số liệu; chủ quán còn xem được bản "đến hôm nay" của tháng hiện tại.

## Nội dung (so với tháng trước, ▲/▼)
1. **Câu kết quả** đầu trang. Số giảm ≥10% thì nói thật trước, kèm hướng xử lý.
2. 3–4 ô số lớn, **ô thiếu dữ liệu thì ẨN** (không bao giờ hiện số 0 giả):
   - Khách liên hệ: cuộc gọi + chỉ đường + vào website (nhập tay).
   - Khách nói gì: điểm sao + đánh giá mới.
   - Vị trí Google Maps: % điểm top 3 và hạng TB của từ khoá chính (từ lưới thứ hạng), kèm bản đồ nhiệt mini trước/sau nếu có.
   - Việc đã làm cho anh/chị: bài đăng, trả lời đánh giá, ảnh, cập nhật hồ sơ.
3. **Ước tính giá trị**: lượt gọi/chỉ đường tăng thêm × tỉ lệ thành khách (mặc định theo ngành, sửa được) × giá trị một đơn (chủ quán/nhân viên nhập). Luôn có nhãn "Ước tính", hiện công thức, ẨN khi thiếu giá trị đơn, thiếu tháng trước, hoặc không tăng.
4. Tối đa 3 điểm sáng, 1–2 việc tháng tới, 1 dòng mời gia hạn / nâng gói (nhẹ nhàng).
- Dữ liệu minh hoạ (`/report-preview`, chỉ dev hoặc `NEXT_PUBLIC_OWNER_VIEW_DEMO=true`) luôn có nhãn "Dữ liệu minh hoạ".
- Không có số điện thoại trong chữ sinh ra (`stripPhoneNumbers`).

## Nguồn số liệu
| Khối | Nguồn |
|---|---|
| Khách liên hệ, lượt xem, điểm sao/tổng đánh giá | **Nhập tay** mỗi tháng (form "Số liệu để báo cáo đẹp hơn", chủ quán hoặc nhân viên), bảng `client_monthly_metrics`. Điểm sao/tổng đánh giá có thể lấy từ `gbp_snapshots` nếu không nhập. |
| Thứ hạng | `rank_scans` + `rank_scan_points` (lần quét mới nhất tháng này vs tháng trước) |
| Việc đã làm | `contents` đã đăng / `autopost_log`, `client_reviews` đã trả lời, `tasks` hồ sơ xong, thư viện ảnh |
| Giả định ước tính | `client_report_settings` (giá trị đơn, tỉ lệ thành khách) |
Số liệu hiệu suất Google **không** được lấy tự động và lưu (quy tắc nội dung Google 30 ngày); chỉ lưu số do chủ quán/nhân viên tự nhập. Cần luật sư xác nhận trước khi dùng rộng rãi.

## Chia sẻ qua Zalo
Sau khi báo cáo được gửi: link `/m/<token>` (token ngẫu nhiên 24 byte, hạn 60 ngày, đổi được bằng "Tạo link mới", noindex, chỉ đọc, không lộ mục "chưa có dữ liệu"). Có sẵn nút "Chép tin nhắn Zalo". Không xuất PNG (link mở nhanh hơn trên điện thoại và luôn mới nhất).

## Kiến trúc
- `lib/report/value-report.ts`: hàm thuần dựng báo cáo (có test `scripts/test-value-report.ts`).
- `lib/report/server.ts`: gom dữ liệu bằng service role (chỉ đọc DB, không AI, không API trả phí nên không tốn hạn mức fair-use).
- `lib/report/payload.ts`: payload + hành động dùng chung cho `/api/report` (chủ quán) và `/api/admin/agency/report` (nhân viên); `app/api/public/report` + `app/m/[token]` cho link.
- Báo cáo lưu ở `agency_monthly_reports.summary` (jsonb, `version: 2`); mỗi khách tối đa 1 báo cáo/tháng. Lưu số liệu của tháng sẽ tự dựng lại báo cáo đã lưu của tháng đó và tháng kế.
- Migration `039_monthly_value_report.sql`: 2 bảng mới (RLS bật, chỉ service_role) + 2 cột share trên `agency_monthly_reports`. Chưa có migration thì số liệu nhập tay/link chia sẻ báo lỗi nhẹ, báo cáo vẫn dựng được từ phần còn lại.

## Tên miền
Gói Toàn Diện: tên miền miễn phí năm đầu, từ năm 2 khách tự trả phí gia hạn (`DOMAIN_RENEWAL_NOTE`, thẻ gói trong `PLAN_COPY`).
