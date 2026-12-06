# Bảng giá (SML-21, chốt 6/12/2026)

Nguồn duy nhất: `lib/billing/plans.ts` (`MONTHLY_PRICE_VND`, `PLAN_LABEL`, `ENTITLEMENTS`). Mọi số tiền đơn do SERVER tính từ đây.

| Gói | Khoá DB | Giá / tháng | Trả 2 tháng, dùng 3 tháng | ~ mỗi tháng |
|---|---|---|---|---|
| Tự Động | `basic` | 1.351.000đ | 2.702.000đ | ~900.000đ |
| Làm Hộ (Được chọn nhiều nhất) | `done_for_you` | 2.992.000đ | 5.984.000đ | ~1.995.000đ |
| Toàn Diện | `full` | 5.363.000đ | 10.726.000đ | ~3.575.000đ |

- Đơn 1 tháng: `period_months = 1`, `amount_vnd = giá tháng`. Ưu đãi: `period_months = 3` (cấp 3 tháng), `amount_vnd = 2 × giá tháng`, không làm tròn.
- Không cần migration: `payments`/`subscriptions` đã cho phép 3 khoá gói (032) và kỳ 1/3/12 tháng (024). Đối soát SQL (030) so tiền với `amount_vnd` đã lưu trên đơn,
  nên đơn tạo trước khi đổi giá giữ nguyên số tiền cũ — hãy huỷ đơn chờ cũ khi đổi giá.
- Đổi tên gói cũ -> mới: Khởi động (`basic`) -> Tự Động; Làm hộ (`done_for_you`) -> Làm Hộ; Nâng cao (`full`) -> Toàn Diện; gói thủ công lạ (vd `agency`) -> như Toàn Diện.
- Màn hình chủ quán (`/clients/[id]/owner`): so sánh "nếu thuê lẻ" dùng giá gói ở trên; khi tổng thuê lẻ chưa đạt 1× giá gói thì không hiện "gấp x lần".
