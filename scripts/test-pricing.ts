// SML-21: 3 gói (Tự Động / Làm Hộ / Toàn Diện), ưu đãi trả 2 tháng dùng 3 tháng, số tiền đơn + mã QR + đối soát,
// ánh xạ gói cũ -> mới, và việc không cần migration. Thuần logic, không DB/mạng.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  ENTITLEMENTS, MONTHLY_PRICE_VND, PERIODS, PLAN_LABEL, PLAN_ORDER, PROMO_ACCESS_MONTHS, PROMO_PAID_MONTHS,
  EXAMPLE_CUSTOMER_VALUE_VND, INVEST_REASONS, PLAN_COPY, POPULAR_BADGE, POPULAR_PLAN, PROMO_BANNER,
  dailyEquivalentDisplay, effectiveMonthlyDisplay, exampleCustomersToCover, isPaidPlan, isPeriod, isSelfServePlan, isStaffManaged, normalizePlan, paidMonthsFor, priceFor, resolveEffectivePlan, roiLine,
  type PaidPlan,
} from '../lib/billing/plans'
import { parseAdminOrder } from '../lib/agency/order'
import { readBankInfo, vietQrUrl } from '../lib/billing/orders'
import { extractOrderCodes } from '../lib/billing/match'
import { buildValueLedger, estimateRoi, hireOutComparison } from '../lib/owner/math'
import { demoOwnerView } from '../lib/owner/demo'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

// ── Đúng 3 gói, đúng giá, đúng tên ─────────────────────────────────────────
assert.deepEqual(PLAN_ORDER, ['full', 'done_for_you', 'basic'])
assert.deepEqual(PLAN_LABEL, { free: 'Miễn phí', basic: 'Tự Động', done_for_you: 'Làm Hộ', full: 'Toàn Diện' })
assert.deepEqual(MONTHLY_PRICE_VND, { basic: 1_351_000, done_for_you: 2_992_000, full: 6_290_000 })
assert.deepEqual(PERIODS, [1, 3])
assert.ok(PLAN_ORDER.every((p) => isPaidPlan(p) && isSelfServePlan(p)))

// ── Ưu đãi trả 2 tháng, dùng 3 tháng: số tiền CHÍNH XÁC, không làm tròn ─────
assert.equal(PROMO_PAID_MONTHS, 2)
assert.equal(PROMO_ACCESS_MONTHS, 3)
assert.equal(paidMonthsFor(1), 1)
assert.equal(paidMonthsFor(3), 2)
const expected: Record<PaidPlan, [number, number]> = {
  basic: [1_351_000, 2_702_000],
  done_for_you: [2_992_000, 5_984_000],
  full: [6_290_000, 12_580_000],
}
for (const p of PLAN_ORDER) {
  assert.equal(priceFor(p, 1), expected[p][0], `${p} 1 tháng`)
  assert.equal(priceFor(p, 3), expected[p][1], `${p} 2 tháng (3 tháng dùng)`)
  assert.equal(priceFor(p, 3), 2 * MONTHLY_PRICE_VND[p])
  assert.ok(priceFor(p, 3) < 3 * MONTHLY_PRICE_VND[p])
}
// giá quy ra tháng hiển thị: ~900.000 / ~1.995.000 / ~4.195.000
assert.equal(effectiveMonthlyDisplay('basic'), 900_000)
assert.equal(effectiveMonthlyDisplay('done_for_you'), 1_995_000)
assert.equal(effectiveMonthlyDisplay('full'), 4_195_000)
// kỳ hạn
assert.ok(isPeriod(1) && isPeriod(3) && !isPeriod(2) && !isPeriod(12) && !isPeriod('3') && !isPeriod(0))

// ── Đơn admin: cùng số tiền với đơn tự mua ─────────────────────────────────
for (const p of PLAN_ORDER) {
  for (const m of [1, 3] as const) {
    const o = parseAdminOrder({ plan: p, months: m })
    assert.ok(o.ok && o.value.amount === priceFor(p, m) && !o.value.customAmount, `${p}/${m}`)
  }
}
assert.equal(parseAdminOrder({ plan: 'full', months: 12 }).ok, false)
const custom = parseAdminOrder({ plan: 'basic', months: 3, amount_vnd: 2_000_000 })
assert.ok(custom.ok && custom.value.customAmount && custom.value.amount === 2_000_000)

// ── Thanh toán: QR mang đúng số tiền; đơn lưu amount_vnd + period_months, cấp đúng số tháng ──
const bank = readBankInfo({ BILLING_BANK_ID: 'ACB', BILLING_ACCOUNT_NO: '123456', BILLING_ACCOUNT_NAME: 'NGUYEN VAN A' })!
assert.ok(bank)
for (const p of PLAN_ORDER) {
  for (const m of PERIODS) {
    const url = new URL(vietQrUrl(bank, priceFor(p, m), 170000000042))
    assert.equal(url.searchParams.get('amount'), String(priceFor(p, m)), `QR ${p}/${m}`)
    assert.ok((url.searchParams.get('addInfo') || '').includes('LGOS170000000042'))
  }
}
assert.deepEqual(extractOrderCodes('LGOS170000000042').candidates, [170000000042])

// API tạo đơn tự mua: amount_vnd = priceFor(plan, months), period_months = months (3 = cấp 3 tháng, thu 2 tháng)
const orders = read('app/api/billing/orders/route.ts')
assert.match(orders, /const amount = priceFor\(plan, months\)/)
assert.match(orders, /period_months: months, amount_vnd: amount/)
assert.match(orders, /isSelfServePlan\(plan\)/)
const plansApi = read('app/api/billing/plan/route.ts')
assert.match(plansApi, /PLAN_ORDER\.map/)
assert.match(plansApi, /paid_months: paidMonthsFor\(m\)/)

// Đối soát (SQL 030/032): so tiền chuyển với amount_vnd ĐÃ LƯU trên đơn (không tính lại theo bảng giá hiện tại) và cấp
// make_interval(months => period_months) => đơn cũ giữ nguyên số tiền, đơn 3 tháng cấp đủ 3 tháng.
const m030 = read('supabase/migrations/030_billing_reconcile.sql')
assert.match(m030, /pay\.amount_vnd/)
assert.match(m030, /make_interval\(months => p_months\)/)
const m032 = read('supabase/migrations/032_done_for_you.sql')
assert.match(m032, /plan IN \('basic', 'full', 'done_for_you'\)/, 'DB đã cho phép cả 3 khoá gói -> không cần migration')
assert.match(read('supabase/migrations/024_billing.sql'), /period_months\s+integer NOT NULL CHECK \(period_months IN \(1, 3, 12\)\)/, 'kỳ 3 tháng đã hợp lệ ở DB')
// không có migration mới nào thêm vào trong SML-21
const migs = readdirSync(join(root, 'supabase/migrations')).filter((f) => /^\d+_/.test(f))
assert.ok(!migs.some((f) => /pric|plan/i.test(f) && Number(f.slice(0, 3)) > 37), 'SML-21 không thêm migration')

// ── Ánh xạ gói cũ -> mới + quyền lợi ────────────────────────────────────────
// basic (Khởi động) -> Tự Động; done_for_you (Làm hộ) -> Làm Hộ; full (Nâng cao) -> Toàn Diện; plan thủ công lạ -> Toàn Diện.
assert.equal(normalizePlan('basic'), 'basic')
assert.equal(normalizePlan('full'), 'full')
assert.equal(resolveEffectivePlan('agency', null), 'full')
assert.equal(resolveEffectivePlan('basic', null), 'basic')
assert.equal(isStaffManaged('basic'), false)
assert.equal(isStaffManaged('done_for_you'), true)
assert.equal(isStaffManaged('full'), true)
// Toàn Diện >= Làm Hộ >= Tự Động
const e = ENTITLEMENTS
for (const k of ['monitoring', 'advanceAdvice', 'staffManaged', 'monthlyReport'] as const) {
  assert.ok(Number(e.full[k]) >= Number(e.done_for_you[k]) && Number(e.done_for_you[k]) >= Number(e.basic[k]), k)
}
assert.ok(e.full.website && !e.done_for_you.website && !e.basic.website && !e.free.website)
assert.equal(e.full.rankGrid.maxKeywords, e.done_for_you.rankGrid.maxKeywords)
assert.equal(e.full.reviews.monthlyDrafts, e.done_for_you.reviews.monthlyDrafts)
assert.ok(e.basic.reviews.postViaMake, 'Tự Động tự đăng lên Google qua Make sau khi chủ quán duyệt')
assert.equal(e.basic.reviews.autoDraft, true)

// ── Màn hình chủ quán: giá gói lấy từ bảng giá mới; không nói "gấp 0,x lần" ────
const demo = demoOwnerView('connected')
assert.equal(demo.plan.key, 'done_for_you')
assert.equal(demo.plan.label, 'Làm Hộ')
assert.equal(demo.plan.monthlyPrice, 2_992_000)
const lowTotal = buildValueLedger({ photo: 10 }, 2_992_000) // 250.000đ << 2.992.000đ
assert.equal(lowTotal.multiple, null)
const txt = hireOutComparison(lowTotal.total, lowTotal.planPrice, 'Làm Hộ', lowTotal.multiple)!
assert.ok(txt.includes('2.992.000đ') && !txt.includes('gấp'))
assert.equal(buildValueLedger({ photo: 200 }, 2_992_000).multiple, 1.6) // 5.000.000 / 2.992.000 = 1.67 -> 1.6
const roi = estimateRoi({ views: 0, calls: 200, directions: 200, website: 0 }, { views: 0, calls: 100, directions: 100, website: 0 }, { conversionRate: 0.2, avgOrderValue: 10_000 }, 2_992_000)
assert.ok(roi.ok && roi.vsPlan === null, 'ước tính doanh thu < giá gói -> không hiện "lần chi phí gói"')

// ── Không còn giá/tên cũ trong code chạy ────────────────────────────────────
for (const f of ['lib/billing/plans.ts', 'app/(dashboard)/billing/page.tsx', 'app/(dashboard)/agency/page.tsx', 'app/terms/page.tsx', 'lib/owner/demo.ts', 'app/api/billing/plan/route.ts']) {
  const src = read(f)
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /349_000|799_000|2_490_000|2\.490\.000|349\.000đ|799\.000đ/, f)
}
assert.equal(dailyEquivalentDisplay('basic'), 45_000)
assert.equal(dailyEquivalentDisplay('done_for_you'), 99_700)
assert.equal(dailyEquivalentDisplay('full'), 209_700)
assert.equal(EXAMPLE_CUSTOMER_VALUE_VND, 300_000)
assert.equal(exampleCustomersToCover('basic'), 5)
assert.equal(exampleCustomersToCover('done_for_you'), 10)
assert.equal(exampleCustomersToCover('full'), 21)
for (const k of ['basic', 'done_for_you', 'full'] as const) {
  assert.ok(roiLine(k).startsWith('Ví dụ:'), k)
  assert.ok(PLAN_COPY[k].tagline.length > 0 && PLAN_COPY[k].bullets.length >= 3 && PLAN_COPY[k].bullets.length <= 4, k)
}
assert.equal(PLAN_COPY.done_for_you.gift?.badge.includes('fanpage'), true)
assert.ok(PLAN_COPY.full.gift?.badge.toLowerCase().includes('website') && PLAN_COPY.full.gift?.note?.includes('thuộc về anh/chị'))
assert.equal(PLAN_COPY.basic.gift, null)
// SML-23: tên miền miễn phí năm đầu, khách trả gia hạn từ năm 2
assert.ok(PLAN_COPY.full.bullets.some((b) => b.includes('năm 2') && b.includes('tên miền')) && PLAN_COPY.full.gift?.note?.includes('năm đầu') && PLAN_COPY.full.gift?.note?.includes('năm 2'))
assert.ok(PLAN_COPY.basic.bullets.some((b) => b.includes('Báo cáo hằng tháng')))
assert.equal(INVEST_REASONS.length, 5)
assert.ok(PROMO_BANNER.includes('2 tháng') && PROMO_BANNER.includes('3 tháng') && PROMO_BANNER.includes('cả 3 gói'))
assert.equal(POPULAR_PLAN, 'done_for_you')
assert.equal(POPULAR_BADGE, 'Được chọn nhiều nhất')

const billingPage = read('app/(dashboard)/billing/page.tsx')
for (const t of ['POPULAR_BADGE', 'Vì sao nên đầu tư Maps, fanpage, website', 'PROMO_BANNER', 'PLAN_COPY', 'roiLine', 'dailyEquivalentDisplay']) assert.ok(billingPage.includes(t), t)
assert.doesNotMatch(billingPage, /không lo bị hớ|Thấy tận mắt từng việc|Không hứa top 1|Gồm những gì/)
assert.doesNotMatch(billingPage, /gia hạn tên miền|chưa kiểm thử|chưa test/i, 'không đưa lưu ý nội bộ vào giao diện')

console.log('test-pricing: OK')
