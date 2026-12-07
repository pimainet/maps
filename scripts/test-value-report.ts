// SML-23: báo cáo giá trị hằng tháng (hàm thuần). Chạy: tsx scripts/test-value-report.ts
import assert from 'node:assert/strict'
import { demoValueReport } from '../lib/report/demo'
import { buildValueReport, buildZaloReportMessage, isValueReport, publicView, reportHasContent, pctDelta } from '../lib/report/value-report'
import { isReportToken, newReportToken, parseMetricsBody, parseSettingsBody, reportSharePath, shareExpiresAt, shareIsLive } from '../lib/report/input'
import { buildValueReportEmail } from '../lib/agency/emails'
import { ENTITLEMENTS } from '../lib/billing/plans'

const ids = (r: ReturnType<typeof demoValueReport>) => r.tiles.map((t) => t.id)
const text = (r: unknown) => JSON.stringify(r)

// 1) Bản đầy đủ: 4 khối, ước tính có nhãn, ≤3 điểm sáng, ≤2 việc tiếp theo, đánh dấu demo
const full = demoValueReport('full')
assert.equal(full.version, 2)
assert.equal(full.demo, true)
assert.deepEqual(ids(full), ['actions', 'reviews', 'rank', 'work'])
assert.ok(isValueReport(full) && reportHasContent(full))
assert.ok(full.tiles[0].delta?.dir === 'up' && full.tiles[0].delta.text.includes('▲'))
assert.ok(full.estimate && full.estimate.amountVnd > 0)
assert.ok(full.wins.length >= 1 && full.wins.length <= 3)
assert.ok(full.focus.length >= 1 && full.focus.length <= 2)
assert.ok(full.tiles.find((t) => t.id === 'rank')?.heat, 'có heatmap trước/sau khi có dữ liệu')
assert.ok(full.cta && full.cta.kind === 'renew')

// 2) Ước tính: đúng công thức, làm tròn xuống, ẩn khi thiếu đầu vào
const e = full.estimate!
assert.equal(e.amountVnd, e.extraCustomers * e.avgOrderValue)
assert.equal(e.extraCustomers, Math.floor(e.extraActions * e.conversionRate))
const noAov = buildValueReport({ ...({} as any), period: '2026-11', clientName: 'A', plan: 'full', actions: { cur: { calls: 30, directions: 30, website: 0, views: null }, prev: { calls: 10, directions: 10, website: 0, views: null } }, reviews: { rating: null, total: null, prevRating: null, prevTotal: null, newCount: 0, prevNewCount: null, replied: 0, open: 0 }, rank: null, heat: null, work: { posts: 0, replies: 0, photos: 0, profileUpdates: 0, prevTotal: null }, roi: { avgOrderValue: null, conversionRate: 0.25 } })
assert.equal(noAov.estimate, null, 'thiếu giá trị đơn trung bình thì ẩn ước tính')
const noPrev = buildValueReport({ period: '2026-11', clientName: 'A', plan: 'full', actions: { cur: { calls: 30, directions: 30, website: 0, views: null }, prev: null }, reviews: { rating: null, total: null, prevRating: null, prevTotal: null, newCount: 0, prevNewCount: null, replied: 0, open: 0 }, rank: null, heat: null, work: { posts: 0, replies: 0, photos: 0, profileUpdates: 0, prevTotal: null }, roi: { avgOrderValue: 70000, conversionRate: 0.25 } })
assert.equal(noPrev.estimate, null, 'không có tháng trước thì không ước tính')
assert.equal(noPrev.tiles[0].delta, null, 'không có tháng trước thì không có ▲/▼')

// 3) Thiếu dữ liệu: ẨN khối, không số 0 giả
const sparse = demoValueReport('sparse')
assert.ok(!ids(sparse).includes('actions') && !ids(sparse).includes('rank'))
assert.ok(sparse.missing.includes('actions') && sparse.missing.includes('rank'))
assert.equal(sparse.estimate, null)
assert.equal(sparse.demo, true)
const empty = buildValueReport({ period: '2026-11', clientName: 'A', plan: 'basic', actions: { cur: null, prev: null }, reviews: { rating: null, total: null, prevRating: null, prevTotal: null, newCount: 0, prevNewCount: null, replied: 0, open: 0 }, rank: null, heat: null, work: { posts: 0, replies: 0, photos: 0, profileUpdates: 0, prevTotal: null }, roi: { avgOrderValue: null, conversionRate: 0.25 } })
assert.equal(empty.tiles.length, 0)
assert.equal(reportHasContent(empty), false, 'báo cáo rỗng không được tự gửi')
assert.equal(empty.demo, false)

// 4) Trung thực khi số giảm
const down = demoValueReport('down')
assert.equal(down.headline.tone, 'down')
assert.ok(down.focus.length >= 1)

// 5) Link chia sẻ ẩn phần "missing", không rò thông tin nội bộ
const pub = publicView(sparse)
assert.deepEqual(pub.missing, [])
assert.ok(!text(pub).includes('workspace') && !text(pub).includes('client_id'))

// 6) Không có số điện thoại trong chữ sinh ra (tên khách có SĐT cũng bị xoá)
const withPhone = buildValueReport({ period: '2026-11', clientName: 'Quán 0912 345 678', plan: 'full', actions: { cur: { calls: 5, directions: 5, website: 1, views: null }, prev: null }, reviews: { rating: 4.5, total: 10, prevRating: null, prevTotal: null, newCount: 1, prevNewCount: null, replied: 1, open: 0 }, rank: null, heat: null, work: { posts: 1, replies: 1, photos: 0, profileUpdates: 0, prevTotal: null }, roi: { avgOrderValue: null, conversionRate: 0.25 } })
for (const r of [full, sparse, down, withPhone]) assert.ok(!/\b0\d{2}[\s.]?\d{3}[\s.]?\d{3,4}\b/.test(text(r) + buildZaloReportMessage(r, 'https://x.y/m/abc')))

// 7) Tin Zalo + email ngắn, có link
const zalo = buildZaloReportMessage(full, 'https://app.example/m/token')
assert.ok(zalo.includes('https://app.example/m/token') && zalo.length < 700)
const mail = buildValueReportEmail(full, 'https://app.example/m/token')
assert.ok(mail.subject.includes(full.headline.text.slice(0, 20)) && mail.text.includes('https://app.example/m/token') && mail.html.includes('https://app.example/m/token'))

// 8) Delta
assert.equal(pctDelta(110, 100)?.dir, 'up')
assert.equal(pctDelta(90, 100)?.dir, 'down')
assert.equal(pctDelta(102, 100)?.dir, 'flat')
assert.equal(pctDelta(5, null), null)

// 9) Nhập số liệu
assert.ok(parseMetricsBody({ calls: '12', directions: 30 }).ok)
assert.ok(!parseMetricsBody({}).ok, 'phải có ít nhất 1 số')
assert.ok(!parseMetricsBody({ calls: -1 }).ok)
assert.ok(!parseMetricsBody({ calls: 1.5 }).ok)
assert.ok(!parseMetricsBody({ calls: 2_000_000 }).ok)
assert.ok(!parseMetricsBody({ rating: 5.5 }).ok)
assert.ok(parseMetricsBody({ rating: 4.6 }).ok)
assert.ok(parseSettingsBody({ avg_order_value_vnd: 70000, conversion_pct: 25 }).ok)
assert.ok(!parseSettingsBody({ avg_order_value_vnd: 5, conversion_pct: 25 }).ok)
assert.ok(!parseSettingsBody({ avg_order_value_vnd: 70000, conversion_pct: 0 }).ok)

// 10) Token chia sẻ
const t1 = newReportToken(), t2 = newReportToken()
assert.ok(isReportToken(t1) && t1 !== t2 && t1.length >= 32)
assert.ok(!isReportToken('abc') && !isReportToken(null) && !isReportToken('../etc/passwd'))
assert.equal(reportSharePath(t1), `/m/${t1}`)
const now = new Date('2026-12-05T00:00:00Z')
assert.ok(shareIsLive(shareExpiresAt(now).toISOString(), now))
assert.ok(!shareIsLive(new Date('2026-12-04T00:00:00Z').toISOString(), now))
assert.ok(!shareIsLive(null, now))

// 11) Gói: cả 3 gói trả phí có báo cáo, gói miễn phí không
assert.equal(ENTITLEMENTS.free.monthlyReport, false)
for (const p of ['basic', 'done_for_you', 'full'] as const) assert.equal(ENTITLEMENTS[p].monthlyReport, true, p)

console.log('test-value-report: OK')
