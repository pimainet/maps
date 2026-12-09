# Bảng giá (SML-21, chốt 6/12/2026; Toàn Diện 6.290.000đ từ 9/12/2026)

Nguồn duy nhất: `lib/billing/plans.ts` (`MONTHLY_PRICE_VND`, `PLAN_LABEL`, `ENTITLEMENTS`). Mọi số tiền đơn do SERVER tính từ đây.

| Gói | Khoá DB | Giá / tháng | Trả 2 tháng, dùng 3 tháng | ~ mỗi tháng |
|---|---|---|---|---|
| Toàn Diện | `full` | 6.290.000đ | 12.580.000đ | ~4.195.000đ |
| Làm Hộ (Được chọn nhiều nhất) | `done_for_you` | 2.992.000đ | 5.984.000đ | ~1.995.000đ |
| Tự Động | `basic` | 1.351.000đ | 2.702.000đ | ~900.000đ |

- Đơn 1 tháng: `period_months = 1`, `amount_vnd = giá tháng`. Ưu đãi: `period_months = 3` (cấp 3 tháng), `amount_vnd = 2 × giá tháng`, không làm tròn.
- Không cần migration: `payments`/`subscriptions` đã cho phép 3 khoá gói (032) và kỳ 1/3/12 tháng (024). Đối soát SQL (030) so tiền với `amount_vnd` đã lưu trên đơn,
  nên đơn tạo trước khi đổi giá giữ nguyên số tiền cũ — hãy huỷ đơn chờ cũ khi đổi giá.
- Đổi tên gói cũ -> mới: Khởi động (`basic`) -> Tự Động; Làm hộ (`done_for_you`) -> Làm Hộ; Nâng cao (`full`) -> Toàn Diện; gói thủ công lạ (vd `agency`) -> như Toàn Diện.
- Màn hình chủ quán (`/clients/[id]/owner`): so sánh "nếu thuê lẻ" dùng giá gói ở trên; khi tổng thuê lẻ chưa đạt 1× giá gói thì không hiện "gấp x lần".

## Fair-use: không có hạn mức số lượng theo gói (chốt 6/12/2026)

Gói trả phí **không** có số bài/ảnh/phản hồi review/lần quét cố định theo gói. Việc chạy theo những gì hệ thống/lịch tạo ra; ba gói giống hệt nhau về số lượng
(chỉ khác tính năng: duyệt qua link cho chủ quán ở Tự Động, nhân viên duyệt thay ở Làm Hộ/Toàn Diện, website ở Toàn Diện). Thay vào đó có **trần chống lạm dụng**
đặt rất cao, tất cả ở MỘT file: `lib/billing/fair-use.ts` (phần đọc DB: `lib/billing/fair-use-server.ts`). Khách **không thấy** con số nào
(không còn "đã dùng X/Y", "còn N lần" ở gói trả phí; khi chạm trần chỉ thấy thông báo chung `FAIR_USE_MESSAGE`). **Gói Miễn phí giữ nguyên hạn mức cũ và vẫn hiện bộ đếm.**

Đã bỏ cho gói trả phí: 40/400 bản nháp review mỗi tháng, 2/30 lần "Kiểm tra review ngay", 2/12 lần quét tay lưới, 5/10 từ khoá, trần 450/5.500 điểm quét,
lưới chỉ 5×5, quét 2 tuần/lần, quét review hàng tuần (Tự Động), 3 audit/30 ngày, 6 nháp và 5 việc review xấu mỗi lượt cron.

### Trần (đơn giá lấy từ code/docs: `docs/AUDIT_SCORING.md`, `lib/billing/plans.ts`, `lib/rankgrid/dataforseo.ts`, `README.md`)

| Hành động | Đơn giá ước tính | Trần (mỗi doanh nghiệp / workspace) | Mức dùng bình thường |
|---|---|---|---|
| Audit | ≤13.500đ (Claude ≤3.400 + Outscraper ≤4.000 + review đối thủ ≤4.700 + lưới mini 1.300) | 20 / 30 ngày, 3 / ngày (mỗi doanh nghiệp); 10 / ngày (workspace) | 1–4 / tháng |
| Lập kế hoạch AI, tạo việc từ kế hoạch | ~3.500đ (Claude Sonnet) | 10 và 20 / ngày / workspace | vài lần / tháng |
| Viết nội dung | ~700đ | 300 / ngày / workspace | vài lượt / ngày |
| Tìm doanh nghiệp (Places/Outscraper) | ~700đ | 300 / ngày / workspace | vài lượt |
| Bản nháp phản hồi review | ~170đ | 1.500 / tháng và 100 / ngày (workspace) | 10–150 / tháng |
| "Kiểm tra review ngay" (Outscraper / SearchApi / SerpApi) | ~2.500đ | 100 / tháng / doanh nghiệp (+ cooldown 1 giờ) | 0–4 / tháng |
| Tự soạn nháp mỗi lượt cron (mỗi doanh nghiệp) / việc review xấu mỗi lượt | — | 30 / 20 (phần dư sang lượt kế tiếp, review ≤30 ngày) | 0–5 |
| Điểm quét lưới (DataForSEO ~16đ/điểm Standard, ~32đ/điểm Priority) | 0,0006 / 0,0012 USD | 15.000 điểm / tháng / doanh nghiệp | ~2.500 (10 từ khoá × 49 điểm × ~4,3 tuần) |
| Từ khoá theo dõi | — | 30 / doanh nghiệp | 5–10 |
| Quét tay lưới | ≤ 81 điểm × 32đ | 120 / tháng, 12 / ngày (workspace) | 0–6 / tháng |

Còn có sẵn từ trước và giữ nguyên: giới hạn tốc độ theo người dùng (`AI_BURST_LIMITS`, vd audit 5 lượt / 10 phút / người), trần ngân sách toàn hệ thống
`RANKGRID_MONTHLY_BUDGET_USD`, số dư tối thiểu DataForSEO, số doanh nghiệp theo workspace (giá tính theo 1 doanh nghiệp). Lịch ảnh thư viện (3 ảnh/tuần mặc định, tối đa 14)
là lựa chọn nhịp đăng của từng doanh nghiệp, không phải hạn mức gói.

### Cầu dao chi phí (mỗi workspace mỗi ngày)

- Chi phí ước tính trong ngày (giờ VN) = lượt AI × đơn giá (bảng `ai_usage_events`) + nháp review × 170đ (`review_draft_events`) + chi phí quét lưới thật (`rank_scans.cost_usd` × 26.800).
  Cộng thêm đơn giá hành động sắp chạy; **vượt `DAILY_COST_BREAKER_VND` = 150.000đ** thì các hành động tốn tiền BẤM TAY (audit, kế hoạch, nội dung, tìm doanh nghiệp, quét tay, kiểm tra review, soạn lại nháp)
  bị giữ tới 0h giờ VN. Việc theo lịch của hệ thống (cron quét lưới, quét review) không bị cầu dao chặn.
- Lý do chọn 150.000đ: ngày trung bình ~5.000–7.000đ, ngày bận (có 1 audit đầy đủ) ~17.000đ → trần ≈ 9× ngày bận, 20–25× ngày trung bình, và chỉ ≈ 11% giá 1 tháng gói rẻ nhất (1.351.000đ):
  thiệt hại tối đa của một ngày bị lạm dụng được chặn lại trước khi ăn vào biên lợi nhuận. Ghi đè bằng env `FAIR_USE_DAILY_COST_BREAKER_VND` (10.000 – 5.000.000).
- Khi cầu dao nhảy: ghi `console.error` và 1 dòng/ngày/workspace vào `agency_actions` (`kind = 'fair_use_trip'`, `ref_id` = ngày, `data` = hành động, chi phí ước tính, trần) để nhân viên thấy ở nhật ký agency.
  Lỗi đọc DB thì cho qua (không chặn quán bình thường vì sự cố hạ tầng).
- Không cần migration: dùng lại `ai_usage_events`, `review_draft_events`, `rank_scans`, `agency_actions`, `audits`, `reserve_audit_quota(p_limit)` (migration 019) và `rankgrid_reserve_points(p_limit)`.
- Trần ngày + cầu dao áp cho mọi gói (kể cả Miễn phí); với Miễn phí, hạn mức cũ vẫn chặt hơn nhiều nên các trần này không bao giờ là lớp chặn đầu tiên.


## Lời bán trên /billing (SML-21)

Nguồn duy nhất: `lib/billing/plans.ts` (`PLAN_COPY`, `INVEST_REASONS`, `PROMO_BANNER`, `dailyEquivalentDisplay`, `roiLine`). Trang `/billing` chỉ hiển thị, không tự viết thêm.

- Mỗi thẻ: câu punchline, giá / tháng, giá quy ra ngày (giá tháng ÷ 30, làm tròn 100đ, thứ tự Toàn Diện / Làm Hộ / Tự Động: ≈209.700 / ≈99.700 / ≈45.000), 3–4 gạch đầu dòng, huy hiệu quà (Làm Hộ: trợ lý AI fanpage; Toàn Diện: website + tên miền năm đầu + SEO, kèm “website thuộc về anh/chị”), một dòng ROI.
- **Tên miền (SML-23):** gói Toàn Diện tặng tên miền **miễn phí năm đầu**; từ **năm 2 khách tự trả phí gia hạn** (phí do nhà cung cấp tên miền thu, đội ngũ nhắc trước hạn). Câu chữ ngắn, không doạ: `DOMAIN_RENEWAL_NOTE` trong `lib/billing/plans.ts`; thẻ Toàn Diện có dòng “Từ năm 2, anh/chị chỉ trả phí gia hạn tên miền”. Báo cáo hằng tháng là bằng chứng giá trị để khách yên tâm gia hạn.
- Huy hiệu “Được chọn nhiều nhất” gắn Làm Hộ. Banner ưu đãi: đăng ký 2 tháng, dùng 3 tháng — cả 3 gói.
- Dòng ROI luôn mở đầu bằng “Ví dụ”, lấy `EXAMPLE_CUSTOMER_VALUE_VND` = 300.000đ (Tự Động ≈ 5 khách/tháng, Làm Hộ ≈ 10, Toàn Diện ≈ 21). Không đưa số liệu thống kê bịa.
- Khối “Vì sao nên đầu tư Maps, fanpage, website”: 5 lý do (icon + dòng đậm + một câu). Trên điện thoại gấp lại; máy tính mở sẵn. Không còn khối “không lo bị hớ”.
- Thứ tự hiển thị (`PLAN_ORDER`): gói cao nhất trước, **Toàn Diện → Làm Hộ → Tự Động**, giống nhau trên máy tính và điện thoại (huy hiệu “Được chọn nhiều nhất” vẫn ở Làm Hộ).
- Điện thoại (375px): một cột theo thứ tự trên, nút bấm lớn, thanh chọn kỳ hạn + “Lấy mã chuyển khoản” dính đáy. Máy tính: 3 cột.


## Báo cáo hằng tháng (SML-23)

Cả 3 gói trả phí (Tự Động, Làm Hộ, Toàn Diện) có báo cáo giá trị hằng tháng (`ENTITLEMENTS[*].monthlyReport`). Gói Miễn phí không có. Chi tiết: `docs/MONTHLY_REPORT.md`.
- Chỉ đọc DB (không AI, không API trả phí) nên không tốn hạn mức fair-use; mỗi khách tối đa 1 báo cáo/tháng do cron tạo, "xem ngay" chỉ là truy vấn nhẹ.
