// Màn hình chủ quán (SML-18): sổ giá trị, "gấp X lần", ước tính doanh thu, kỳ so sánh, cộng số liệu Google,
// sức khoẻ review, câu chữ vị trí, so sánh thuê lẻ, chuyển hướng theo vai trò. Thuần logic, không DB/mạng.
import assert from 'node:assert/strict'
import {
  buildValueLedger,
  clampAssumptions,
  computeReviewHealth,
  coverageSentence,
  estimateRoi,
  formatVnd,
  formatVndShort,
  hireOutComparison,
  pctChange,
  perfPeriods,
  replyTimeText,
  standingSentence,
  totalsFromPerformance,
  ymdKey,
  PERF_DAILY_METRICS,
} from '../lib/owner/math'
import { LEDGER_ORDER, OWNER_PRICE_LIST, roiDefaultsFor, GENERIC_ROI_DEFAULT } from '../lib/owner/price-list'
import { buildPerfUrl, perfLocationName } from '../lib/owner/performance'
import { demoOwnerView } from '../lib/owner/demo'
import { canSeeStaffUi, clientIdInPath, customerRoleOf, isShopOwnerAllowedPath, isShopOwnerViewer, shopOwnerHomePath, shopOwnerRedirect } from '../lib/owner/access'
import { hasPhoneNumber } from '../lib/content-phone'

let n = 0
const t = (name: string, fn: () => void) => {
  fn()
  n++
  void name
}

// ── Bảng giá ──────────────────────────────────────────────────────────────────
t('price list complete and positive VND integers', () => {
  for (const k of LEDGER_ORDER) {
    const p = OWNER_PRICE_LIST[k]
    assert.ok(p, k)
    assert.ok(Number.isInteger(p.unitPrice) && p.unitPrice > 0, k)
    assert.ok(p.label && p.unit && p.explain, k)
  }
  assert.equal(Object.keys(OWNER_PRICE_LIST).length, LEDGER_ORDER.length)
})

// ── Sổ giá trị ───────────────────────────────────────────────────────────────
t('ledger sums count × unit price, skips zero lines, keeps order', () => {
  const prices = {
    photo: { ...OWNER_PRICE_LIST.photo, unitPrice: 25_000 },
    review_reply: { ...OWNER_PRICE_LIST.review_reply, unitPrice: 20_000 },
    post: { ...OWNER_PRICE_LIST.post, unitPrice: 80_000 },
    profile_update: { ...OWNER_PRICE_LIST.profile_update, unitPrice: 60_000 },
    rank_check: { ...OWNER_PRICE_LIST.rank_check, unitPrice: 50_000 },
    audit: { ...OWNER_PRICE_LIST.audit, unitPrice: 200_000 },
  }
  const l = buildValueLedger({ audit: 1, photo: 12, review_reply: 9, post: 8, profile_update: 0 }, 799_000, prices)
  assert.deepEqual(l.lines.map((x) => x.key), ['photo', 'review_reply', 'post', 'audit'])
  assert.equal(l.lines[0].subtotal, 300_000)
  assert.equal(l.total, 300_000 + 180_000 + 640_000 + 200_000) // 1.320.000
  // 1.320.000 / 799.000 = 1.652… → làm tròn XUỐNG 1.6
  assert.equal(l.multiple, 1.6)
  assert.equal(l.planPrice, 799_000)
})
t('ledger multiple floors, never rounds up', () => {
  const p = { ...OWNER_PRICE_LIST, photo: { ...OWNER_PRICE_LIST.photo, unitPrice: 1_000 } }
  assert.equal(buildValueLedger({ photo: 1999 }, 1_000_000, p).multiple, 1.9) // 1.999 → 1.9
  assert.equal(buildValueLedger({ photo: 3000 }, 1_000_000, p).multiple, 3)
})
t('ledger: free plan / no work → no multiple; junk counts ignored', () => {
  assert.equal(buildValueLedger({ photo: 5 }, 0).multiple, null)
  assert.equal(buildValueLedger({}, 349_000).multiple, null)
  assert.equal(buildValueLedger({}, 349_000).total, 0)
  const junk = buildValueLedger({ photo: -3, post: NaN as any, audit: 2.9 }, 349_000)
  assert.deepEqual(junk.lines.map((x) => [x.key, x.count]), [['audit', 2]])
  assert.equal(buildValueLedger({ photo: 2 }, -5).planPrice, 0)
})

// ── Ước tính doanh thu ───────────────────────────────────────────────────────
const tot = (calls: number, directions: number) => ({ views: 1000, calls, directions, website: 10 })
t('roi uses only the INCREASE in calls + directions, floors customers', () => {
  const r = estimateRoi(tot(61, 148), tot(47, 112), { conversionRate: 0.2, avgOrderValue: 400_000 }, 799_000)
  assert.ok(r.ok)
  if (!r.ok) return
  assert.equal(r.extraActions, 50) // 209 − 159
  assert.equal(r.extraCustomers, 10)
  assert.equal(r.revenue, 4_000_000)
  assert.equal(r.vsPlan, 5) // 4.000.000 / 799.000 = 5.006 → 5
  const odd = estimateRoi(tot(10, 3), tot(5, 1), { conversionRate: 0.25, avgOrderValue: 100_000 }, 0)
  assert.ok(odd.ok && odd.extraActions === 7 && odd.extraCustomers === 1 && odd.revenue === 100_000 && odd.vsPlan === null)
})
t('roi refuses to claim without baseline, growth or data', () => {
  const a = { conversionRate: 0.2, avgOrderValue: 300_000 }
  assert.deepEqual(estimateRoi(tot(30, 30), tot(0, 0), a, 349_000), { ok: false, reason: 'no_baseline' })
  assert.deepEqual(estimateRoi(tot(10, 10), tot(10, 10), a, 349_000), { ok: false, reason: 'no_growth' })
  assert.deepEqual(estimateRoi(tot(5, 5), tot(10, 10), a, 349_000), { ok: false, reason: 'no_growth' })
  assert.deepEqual(estimateRoi(null, null, a, 349_000), { ok: false, reason: 'no_data' })
})
t('assumptions clamp to sane values, fall back on junk', () => {
  const fb = { conversionRate: 0.15, avgOrderValue: 300_000 }
  assert.deepEqual(clampAssumptions({ conversionRate: 2, avgOrderValue: 250_000.4 }, fb), { conversionRate: 1, avgOrderValue: 250_000 })
  assert.deepEqual(clampAssumptions({ conversionRate: 0, avgOrderValue: -1 }, fb), fb)
  assert.deepEqual(clampAssumptions({ conversionRate: NaN }, fb), fb)
})
t('industry defaults: conservative and matched by Vietnamese names', () => {
  assert.equal(roiDefaultsFor('Spa').key, 'spa')
  assert.equal(roiDefaultsFor('Nhà hàng hải sản').key, 'restaurant')
  assert.equal(roiDefaultsFor('Quán cà phê').key, 'cafe')
  assert.equal(roiDefaultsFor('Nha khoa').key, 'clinic')
  assert.equal(roiDefaultsFor('Khách sạn').key, 'hotel')
  assert.equal(roiDefaultsFor('').key, 'generic')
  assert.equal(roiDefaultsFor('Gara ô tô').key, GENERIC_ROI_DEFAULT.key)
  for (const k of ['Spa', 'Nhà hàng', 'Quán cà phê', 'Nha khoa', 'Khách sạn', 'Cửa hàng', 'x']) {
    const d = roiDefaultsFor(k)
    assert.ok(d.conversionRate > 0 && d.conversionRate <= 0.3, k)
  }
})

// ── Kỳ so sánh + số liệu Google ──────────────────────────────────────────────
t('perf periods: 28 + 28 days, ending today−3 in ICT', () => {
  // 2026-12-05 01:00 ICT = 2026-12-04 18:00Z → hôm nay (ICT) là 05/12, kết thúc 02/12
  const p = perfPeriods(new Date('2026-12-04T18:00:00Z'))
  assert.equal(ymdKey(p.current.end), '2026-12-02')
  assert.equal(ymdKey(p.current.start), '2026-11-05')
  assert.equal(ymdKey(p.previous.end), '2026-11-04')
  assert.equal(ymdKey(p.previous.start), '2026-10-08')
})
t('totals from fetchMultiDailyMetricsTimeSeries split by period; missing value = 0', () => {
  const p = perfPeriods(new Date('2026-12-04T18:00:00Z'))
  const body = {
    multiDailyMetricTimeSeries: [
      {
        dailyMetricTimeSeries: [
          { dailyMetric: 'BUSINESS_IMPRESSIONS_MOBILE_MAPS', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 1 }, value: '100' }, { date: { year: 2026, month: 10, day: 9 }, value: '40' }] } },
          { dailyMetric: 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 20 }, value: '7' }] } },
          { dailyMetric: 'CALL_CLICKS', timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 6 } }, { date: { year: 2026, month: 11, day: 7 }, value: '3' }] } },
          { dailyMetric: 'BUSINESS_DIRECTION_REQUESTS', timeSeries: { datedValues: [{ date: { year: 2026, month: 11, day: 1 }, value: '5' }] } },
          { dailyMetric: 'WEBSITE_CLICKS', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 3 }, value: '99' }] } }, // ngoài kỳ
          { dailyMetric: 'BUSINESS_FOOD_ORDERS', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 1 }, value: '9' }] } }, // bỏ qua
        ],
      },
    ],
  }
  const r = totalsFromPerformance(body, p)
  assert.deepEqual(r.current, { views: 107, calls: 3, directions: 0, website: 0 })
  assert.deepEqual(r.previous, { views: 40, calls: 0, directions: 5, website: 0 })
  assert.deepEqual(totalsFromPerformance({}, p).current, { views: 0, calls: 0, directions: 0, website: 0 })
})
t('pctChange never invents a % without a baseline', () => {
  assert.equal(pctChange(120, 100), 20)
  assert.equal(pctChange(80, 100), -20)
  assert.equal(pctChange(5, 0), null)
})
t('perf URL + location name', () => {
  assert.equal(perfLocationName('accounts/1/locations/987'), 'locations/987')
  assert.equal(perfLocationName('locations/55'), 'locations/55')
  assert.equal(perfLocationName(''), null)
  const url = buildPerfUrl('locations/55', perfPeriods(new Date('2026-12-04T18:00:00Z')))
  assert.ok(url.startsWith('https://businessprofileperformance.googleapis.com/v1/locations/55:fetchMultiDailyMetricsTimeSeries?'))
  const q = new URL(url).searchParams
  assert.deepEqual(q.getAll('dailyMetrics').sort(), [...PERF_DAILY_METRICS].sort())
  assert.equal(q.get('dailyRange.startDate.month'), '10')
  assert.equal(q.get('dailyRange.startDate.day'), '8')
  assert.equal(q.get('dailyRange.endDate.day'), '2')
})

// ── Review ───────────────────────────────────────────────────────────────────
t('review health: new, replied %, avg reply time (exact only), ignores old', () => {
  const now = new Date('2026-12-05T00:00:00Z')
  const h = (x: number) => new Date(now.getTime() - x * 3_600_000).toISOString()
  const rows = [
    { rating: 5, first_seen_at: h(10), reviewed_at: h(12), reviewed_at_exact: true, status: 'posted', owner_reply: null, posted_at: h(8) }, // 4h
    { rating: 4, first_seen_at: h(30), reviewed_at: h(32), reviewed_at_exact: true, status: 'manual_copied', owner_reply: null, posted_at: h(24) }, // 8h
    { rating: 3, first_seen_at: h(5), reviewed_at: null, reviewed_at_exact: false, status: 'drafted', owner_reply: null, posted_at: null },
    { rating: 5, first_seen_at: h(5), reviewed_at: null, reviewed_at_exact: false, status: 'new', owner_reply: 'Cảm ơn bạn', posted_at: null }, // đã trả lời trên Google
    { rating: 1, first_seen_at: h(6), reviewed_at: null, reviewed_at_exact: false, status: 'ignored', owner_reply: null, posted_at: null },
    { rating: 5, first_seen_at: h(2), reviewed_at: h(24 * 60), reviewed_at_exact: false, status: 'new', owner_reply: null, posted_at: null }, // review cũ mới đồng bộ
  ]
  const r = computeReviewHealth(rows, now)
  assert.equal(r.newCount, 5)
  assert.equal(r.repliedPct, 75) // 3/4 (bỏ 'ignored')
  assert.equal(r.waiting, 1)
  assert.equal(r.avgReplyHours, 6)
  assert.equal(r.newAvgRating, 3.6)
  assert.deepEqual(computeReviewHealth([], now), { newCount: 0, newAvgRating: null, repliedPct: null, avgReplyHours: null, waiting: 0 })
  assert.equal(replyTimeText(6), 'khoảng 6 giờ')
  assert.equal(replyTimeText(50), 'khoảng 2 ngày')
  assert.equal(replyTimeText(0.4), 'chưa tới 1 giờ')
  assert.equal(replyTimeText(null), null)
})

// ── Câu chữ ──────────────────────────────────────────────────────────────────
t('standing sentences in plain words, no jargon', () => {
  assert.match(standingSentence('spa Sầm Sơn', 3), /vị trí số 3/)
  assert.match(standingSentence('spa Sầm Sơn', 1), /đầu tiên/)
  assert.match(standingSentence('spa Sầm Sơn', null), /chưa thấy cơ sở/)
  assert.match(coverageSentence(58)!, /khoảng 6 phố/)
  assert.equal(coverageSentence(null), null)
  for (const s of [standingSentence('a', 3), standingSentence('a', 15), coverageSentence(30)!]) {
    assert.doesNotMatch(s, /SoLV|ARP|NAP|grid|lưới|audit|điểm số/i)
  }
})
t('VND formatting', () => {
  assert.equal(formatVnd(1_250_000), '1.250.000đ')
  assert.equal(formatVndShort(1_256_000), '1,25 triệu')
  assert.equal(formatVndShort(4_000_000), '4 triệu')
  assert.equal(formatVndShort(900_000), '900.000đ')
})

// ── Bản minh hoạ ─────────────────────────────────────────────────────────────
t('demo payload is always flagged demo and phone-free', () => {
  for (const s of ['connected', 'not_connected'] as const) {
    const d = demoOwnerView(s, new Date('2026-12-05T00:00:00Z'))
    assert.equal(d.demo, true)
    assert.equal(d.results.state, s)
    const text = JSON.stringify(d)
    assert.equal(hasPhoneNumber(text.replace(/data:image[^"]+/g, '')), false)
    assert.ok(d.ledger.multiple !== null && d.ledger.multiple > 1)
  }
})


// ── Câu so sánh thuê lẻ vs gói ───────────────────────────────────────────────
t('hire-out comparison never says đơn giá and states the package is what they pay', () => {
  const l = buildValueLedger({ photo: 12, review_reply: 9, post: 8, profile_update: 3, rank_check: 8, audit: 1 }, 799_000)
  const text = hireOutComparison(l.total, l.planPrice, 'Nâng cao', l.multiple)!
  assert.equal(text, 'Nếu thuê lẻ, tháng này tốn 1.900.000đ — anh/chị chỉ trả 799.000đ cho gói Nâng cao (gấp 2,3 lần).')
  assert.doesNotMatch(text, /đơn giá/i)
  assert.equal(hireOutComparison(500_000, 0, 'Miễn phí', null), 'Nếu thuê lẻ, tháng này tốn 500.000đ — anh/chị đang dùng gói miễn phí, không phải trả từng việc.')
  assert.equal(hireOutComparison(0, 799_000, 'Nâng cao', null), null)
  const demo = JSON.stringify(demoOwnerView('connected', new Date('2026-12-05T00:00:00Z')))
  assert.doesNotMatch(demo, /đơn giá/i)
})

// ── Phân quyền / chuyển hướng ────────────────────────────────────────────────
t('only invited members (not owner/admin/superadmin) are shop-owner viewers', () => {
  assert.equal(isShopOwnerViewer({ role: 'member' }), true)
  // Chủ tài khoản tự đăng ký (owner, không phải superadmin) cũng là khách hàng
  assert.equal(isShopOwnerViewer({ role: 'owner' }), true)
  assert.equal(isShopOwnerViewer({ role: 'owner', isSuperadmin: true }), false)
  assert.equal(isShopOwnerViewer({ role: 'admin' }), false)
  assert.equal(isShopOwnerViewer({ role: 'member', isSuperadmin: true }), false)
  assert.equal(isShopOwnerViewer({ role: null }), false)
  assert.equal(canSeeStaffUi({ role: 'owner' }), false)
  assert.equal(canSeeStaffUi({ role: 'owner', isSuperadmin: true }), true)
  assert.equal(canSeeStaffUi({ role: 'admin' }), true)
  assert.equal(canSeeStaffUi({ role: 'member' }), false)
  assert.equal(canSeeStaffUi({ role: 'member', isSuperadmin: true }), true)
})
t('one shop → land on its owner screen; many shops → chooser; keep client if URL already names one', () => {
  const a = { id: '11111111-1111-4111-8111-111111111111', name: 'A' }
  const b = { id: '22222222-2222-4222-8222-222222222222', name: 'B' }
  assert.equal(shopOwnerHomePath([a]), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerHomePath([a, b]), '/')
  assert.equal(shopOwnerHomePath([]), '/')
  assert.equal(shopOwnerRedirect('/', [a]), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/', [a, b]), null) // ở lại trang chọn
  assert.equal(shopOwnerRedirect('/', []), null)
  assert.equal(shopOwnerRedirect('/clients', [a]), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/clients', [a, b]), '/')
  assert.equal(shopOwnerRedirect(`/clients/${b.id}`, [a, b]), `/clients/${b.id}/owner`)
  assert.equal(shopOwnerRedirect(`/clients/${b.id}/audit`, [a, b]), `/clients/${b.id}/owner`)
  assert.equal(shopOwnerRedirect('/tasks', [a, b]), '/')
  assert.equal(shopOwnerRedirect(`/clients/${a.id}/owner`, [a]), null)
  assert.equal(shopOwnerRedirect(`/clients/${a.id}/photos`, [a]), null)
  // Báo cáo tháng: thành viên được ở lại, không bị đẩy về màn hình chủ quán
  assert.equal(isShopOwnerAllowedPath(`/clients/${a.id}/monthly-report`), true)
  assert.equal(shopOwnerRedirect(`/clients/${a.id}/monthly-report`, [a]), null)
  assert.equal(shopOwnerRedirect(`/clients/${b.id}/monthly-report`, [a, b]), null)
  assert.equal(isShopOwnerAllowedPath(`/clients/${a.id}/monthly-report/x`), false)
  assert.equal(shopOwnerRedirect('/settings', [a]), null)
  assert.equal(shopOwnerRedirect('/workspaces', [a, b]), null)
  assert.equal(isShopOwnerAllowedPath('/clients/new'), false)
  assert.equal(clientIdInPath('/clients/new'), null)
  assert.equal(shopOwnerRedirect('/clients/new', [a, b]), '/')
  assert.equal(shopOwnerRedirect('/billing', [a]), `/clients/${a.id}/owner`)
  assert.equal(isShopOwnerAllowedPath('/agency'), false)
})

t('customerRoleOf: superadmin/admin keep the staff UI; member and self-serve owner are customers', () => {
  assert.equal(customerRoleOf({ role: 'member' }), 'member')
  assert.equal(customerRoleOf({ role: 'owner' }), 'owner')
  assert.equal(customerRoleOf({ role: 'owner', isSuperadmin: true }), null)
  assert.equal(customerRoleOf({ role: 'member', isSuperadmin: true }), null)
  assert.equal(customerRoleOf({ role: 'admin' }), null)
  assert.equal(customerRoleOf({ role: null }), null)
  assert.equal(customerRoleOf({}), null)
})
t('self-serve owner: 0 shops → /clients/new, 1 shop → owner screen, many → chooser', () => {
  const a = { id: '11111111-1111-4111-8111-111111111111', name: 'A' }
  const b = { id: '22222222-2222-4222-8222-222222222222', name: 'B' }
  assert.equal(shopOwnerHomePath([], 'owner'), '/clients/new')
  assert.equal(shopOwnerHomePath([], 'member'), '/') // thành viên được mời không tự thêm quán
  assert.equal(shopOwnerHomePath([a], 'owner'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerHomePath([a, b], 'owner'), '/')
  assert.equal(shopOwnerRedirect('/', [], 'owner'), '/clients/new')
  assert.equal(shopOwnerRedirect('/', [], 'member'), null)
  assert.equal(shopOwnerRedirect('/', [a], 'owner'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/', [a, b], 'owner'), null)
  // Không vòng lặp: /clients/new là trang được ở lại, kể cả khi chưa có quán
  assert.equal(shopOwnerRedirect('/clients/new', [], 'owner'), null)
  assert.equal(shopOwnerRedirect('/clients/new', [a], 'owner'), null)
  // Chưa có quán mà mở trang nhân viên → đưa tới thêm quán
  assert.equal(shopOwnerRedirect('/clients', [], 'owner'), '/clients/new')
  assert.equal(shopOwnerRedirect('/agency', [], 'owner'), '/clients/new')
})
t('self-serve owner reaches the core screens; staff-only screens still redirect', () => {
  const a = { id: '11111111-1111-4111-8111-111111111111', name: 'A' }
  for (const path of [
    `/clients/${a.id}/owner`, `/clients/${a.id}/audit`, `/clients/${a.id}/reviews`, `/clients/${a.id}/rank`,
    `/clients/${a.id}/monthly-report`, `/clients/${a.id}/photos`, `/clients/${a.id}/plan`,
    '/clients/new', '/contents/abc', '/billing', '/settings', '/tasks', '/contents', '/workspaces',
  ]) {
    assert.equal(isShopOwnerAllowedPath(path, 'owner'), true, `owner should reach ${path}`)
    assert.equal(shopOwnerRedirect(path, [a], 'owner'), null, `owner should stay on ${path}`)
  }
  // Màn hình nhân viên vẫn bị chặn
  for (const path of ['/agency', '/billing/admin', '/clients', `/clients/${a.id}`, `/clients/${a.id}/report`, '/workspaces-x']) {
    assert.equal(isShopOwnerAllowedPath(path, 'owner'), false, `owner should not stay on ${path}`)
  }
  assert.equal(shopOwnerRedirect('/agency', [a], 'owner'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect(`/clients/${a.id}`, [a], 'owner'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/billing/admin', [a], 'owner'), `/clients/${a.id}/owner`)
  assert.equal(isShopOwnerAllowedPath(`/clients/${a.id}/audit/x`, 'owner'), false)
})
t('invited member stays tight: no self-serve screens', () => {
  const a = { id: '11111111-1111-4111-8111-111111111111', name: 'A' }
  for (const path of ['/clients/new', '/billing', '/tasks', '/contents', `/clients/${a.id}/audit`, `/clients/${a.id}/reviews`, `/clients/${a.id}/rank`, `/clients/${a.id}/plan`]) {
    assert.equal(isShopOwnerAllowedPath(path), false, `member should not stay on ${path}`)
    assert.equal(isShopOwnerAllowedPath(path, 'member'), false)
  }
  assert.equal(shopOwnerRedirect(`/clients/${a.id}/audit`, [a], 'member'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/billing', [a], 'member'), `/clients/${a.id}/owner`)
  assert.equal(shopOwnerRedirect('/clients/new', [], 'member'), '/')
})

console.log(`test-owner-view: ${n} nhóm kiểm tra đạt`)
