// Phép tính thuần (không DB, không mạng) cho màn hình chủ quán. Có test: scripts/test-owner-view.ts.
import { LEDGER_ORDER, OWNER_PRICE_LIST, type LedgerKey, type LedgerPrice, type RoiAssumptions } from './price-list'

const DAY_MS = 86_400_000
const ICT_MS = 7 * 3_600_000

// ── Kỳ so sánh ────────────────────────────────────────────────────────────────

/** Số liệu Google (Performance API) thường trễ 2–3 ngày, nên kỳ kết thúc ở "hôm nay − 3" (giờ VN). */
export const PERF_LAG_DAYS = 3
export const PERF_WINDOW_DAYS = 28 // 4 tuần trọn: so sánh công bằng giữa các ngày trong tuần
export const WORK_WINDOW_DAYS = 30 // "30 ngày qua" cho việc đã làm, sổ giá trị, review

export type YMD = { year: number; month: number; day: number }

export function ictYmd(d: Date): YMD {
  const x = new Date(d.getTime() + ICT_MS)
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
}
export const ymdKey = (v: YMD) => `${v.year}-${String(v.month).padStart(2, '0')}-${String(v.day).padStart(2, '0')}`
const ymdToUtc = (v: YMD) => Date.UTC(v.year, v.month - 1, v.day)
const addDays = (v: YMD, n: number): YMD => {
  const x = new Date(ymdToUtc(v) + n * DAY_MS)
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
}

export type PerfPeriods = { current: { start: YMD; end: YMD }; previous: { start: YMD; end: YMD } }

/** Kỳ hiện tại = 28 ngày kết thúc ở (hôm nay − 3) giờ VN; kỳ trước = 28 ngày liền trước. */
export function perfPeriods(now: Date, windowDays = PERF_WINDOW_DAYS, lagDays = PERF_LAG_DAYS): PerfPeriods {
  const end = addDays(ictYmd(now), -lagDays)
  const start = addDays(end, -(windowDays - 1))
  const prevEnd = addDays(start, -1)
  const prevStart = addDays(prevEnd, -(windowDays - 1))
  return { current: { start, end }, previous: { start: prevStart, end: prevEnd } }
}

export function vnDateLabel(v: YMD): string {
  return `${String(v.day).padStart(2, '0')}/${String(v.month).padStart(2, '0')}`
}

// ── Kết quả từ Google ─────────────────────────────────────────────────────────

export type ResultMetric = 'views' | 'calls' | 'directions' | 'website'
export type MetricTotals = Record<ResultMetric, number>

/** Metric của Performance API → 4 con số chủ quán hiểu được. */
export const PERF_METRIC_MAP: Record<string, ResultMetric> = {
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: 'views',
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: 'views',
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: 'views',
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: 'views',
  CALL_CLICKS: 'calls',
  BUSINESS_DIRECTION_REQUESTS: 'directions',
  WEBSITE_CLICKS: 'website',
}
export const PERF_DAILY_METRICS = Object.keys(PERF_METRIC_MAP)

export const emptyTotals = (): MetricTotals => ({ views: 0, calls: 0, directions: 0, website: 0 })

/**
 * Cộng dồn phản hồi fetchMultiDailyMetricsTimeSeries theo 2 kỳ.
 * Ngày không có `value` nghĩa là 0 (theo tài liệu Google); giá trị là chuỗi số nguyên.
 */
export function totalsFromPerformance(body: any, periods: PerfPeriods): { current: MetricTotals; previous: MetricTotals; daysWithData: number } {
  const current = emptyTotals()
  const previous = emptyTotals()
  const cs = ymdKey(periods.current.start), ce = ymdKey(periods.current.end)
  const ps = ymdKey(periods.previous.start), pe = ymdKey(periods.previous.end)
  const seenDays = new Set<string>()
  const groups = Array.isArray(body?.multiDailyMetricTimeSeries) ? body.multiDailyMetricTimeSeries : []
  for (const g of groups) {
    const list = Array.isArray(g?.dailyMetricTimeSeries) ? g.dailyMetricTimeSeries : []
    for (const s of list) {
      const metric = PERF_METRIC_MAP[s?.dailyMetric]
      if (!metric) continue
      const values = Array.isArray(s?.timeSeries?.datedValues) ? s.timeSeries.datedValues : []
      for (const dv of values) {
        const d = dv?.date
        if (!d?.year || !d?.month || !d?.day) continue
        const key = ymdKey({ year: d.year, month: d.month, day: d.day })
        const n = Number(dv.value ?? 0)
        const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
        if (key >= cs && key <= ce) {
          current[metric] += v
          if (dv.value !== undefined) seenDays.add(key)
        } else if (key >= ps && key <= pe) previous[metric] += v
      }
    }
  }
  return { current, previous, daysWithData: seenDays.size }
}

/** % thay đổi, làm tròn số nguyên. null khi kỳ trước = 0 (không chia được, không bịa phần trăm). */
export function pctChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

// ── Sổ giá trị ────────────────────────────────────────────────────────────────

export type LedgerCounts = Partial<Record<LedgerKey, number>>
export type LedgerLine = LedgerPrice & { key: LedgerKey; count: number; subtotal: number }
export type ValueLedger = {
  lines: LedgerLine[] // chỉ các dòng có count > 0, theo LEDGER_ORDER
  total: number
  planPrice: number // giá gói / tháng (0 = gói miễn phí)
  /** Tổng giá trị ÷ giá gói, làm tròn XUỐNG 1 chữ số thập phân. null khi gói 0đ, chưa có việc, hoặc khi chưa đạt 1 lần (không nói "gấp 0,x lần"). */
  multiple: number | null
}

const safeCount = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)

export function buildValueLedger(counts: LedgerCounts, planPrice: number, prices: Record<LedgerKey, LedgerPrice> = OWNER_PRICE_LIST): ValueLedger {
  const lines: LedgerLine[] = []
  for (const key of LEDGER_ORDER) {
    const count = safeCount(counts[key])
    if (!count) continue
    const p = prices[key]
    const unitPrice = Math.max(0, Math.round(p.unitPrice))
    lines.push({ ...p, unitPrice, key, count, subtotal: count * unitPrice })
  }
  const total = lines.reduce((a, l) => a + l.subtotal, 0)
  const price = Number.isFinite(planPrice) && planPrice > 0 ? Math.round(planPrice) : 0
  const raw = price > 0 && total > 0 ? Math.floor((total / price) * 10) / 10 : null
  const multiple = raw !== null && raw >= 1 ? raw : null
  return { lines, total, planPrice: price, multiple }
}

// ── Ước tính doanh thu thêm ───────────────────────────────────────────────────

export type RoiEstimate =
  | { ok: false; reason: 'no_data' | 'no_baseline' | 'no_growth' }
  | {
      ok: true
      extraActions: number // lượt gọi + chỉ đường TĂNG THÊM so với kỳ trước
      extraCustomers: number // làm tròn xuống
      revenue: number // VND
      vsPlan: number | null // doanh thu ước tính ÷ giá gói, làm tròn xuống 1 chữ số
    }

export function clampAssumptions(a: Partial<RoiAssumptions>, fallback: RoiAssumptions): RoiAssumptions {
  const conv = Number(a.conversionRate)
  const aov = Number(a.avgOrderValue)
  return {
    conversionRate: Number.isFinite(conv) && conv > 0 ? Math.min(conv, 1) : fallback.conversionRate,
    avgOrderValue: Number.isFinite(aov) && aov > 0 ? Math.min(Math.round(aov), 1_000_000_000) : fallback.avgOrderValue,
  }
}

/**
 * Thận trọng có chủ đích:
 * - Chỉ tính phần TĂNG THÊM (kỳ này − kỳ trước) của gọi + chỉ đường, không tính tổng.
 * - Kỳ trước không có số liệu (0) → không ước tính (không có mốc để so).
 * - Số khách làm tròn xuống.
 */
export function estimateRoi(current: MetricTotals | null, previous: MetricTotals | null, a: RoiAssumptions, planPrice: number): RoiEstimate {
  if (!current || !previous) return { ok: false, reason: 'no_data' }
  const prev = previous.calls + previous.directions
  const cur = current.calls + current.directions
  if (prev <= 0) return { ok: false, reason: 'no_baseline' }
  const extraActions = cur - prev
  if (extraActions <= 0) return { ok: false, reason: 'no_growth' }
  const extraCustomers = Math.floor(extraActions * a.conversionRate)
  const revenue = extraCustomers * a.avgOrderValue
  const rawVs = planPrice > 0 && revenue > 0 ? Math.floor((revenue / planPrice) * 10) / 10 : null
  const vsPlan = rawVs !== null && rawVs >= 1 ? rawVs : null
  return { ok: true, extraActions, extraCustomers, revenue, vsPlan }
}

// ── Sức khoẻ đánh giá ─────────────────────────────────────────────────────────

export type ReviewRow = {
  rating: number
  first_seen_at: string | null
  reviewed_at: string | null
  reviewed_at_exact: boolean | null
  status: string | null
  owner_reply: string | null
  posted_at: string | null
}

const REPLIED_STATUSES = new Set(['posted', 'manual_copied', 'replied_elsewhere'])

export type ReviewHealth = {
  newCount: number
  newAvgRating: number | null
  repliedPct: number | null // trên các review mới trong kỳ (không tính review đã bỏ qua)
  avgReplyHours: number | null // chỉ từ các review có giờ đăng chính xác + phản hồi qua hệ thống
  waiting: number // review mới còn chưa phản hồi
}

export function computeReviewHealth(rows: ReviewRow[], now: Date, windowDays = WORK_WINDOW_DAYS): ReviewHealth {
  const since = now.getTime() - windowDays * DAY_MS
  const inWindow = rows.filter((r) => {
    // Ngày khách viết (ước lượng từ "2 tháng trước" nếu không chính xác) để lần đồng bộ đầu không coi review cũ là mới.
    const t = Date.parse(r.reviewed_at || r.first_seen_at || '')
    return Number.isFinite(t) && t >= since
  })
  const counted = inWindow.filter((r) => r.status !== 'ignored')
  const replied = counted.filter((r) => REPLIED_STATUSES.has(r.status || '') || Boolean(r.owner_reply && r.owner_reply.trim()))
  const hours: number[] = []
  for (const r of inWindow) {
    if (!r.reviewed_at_exact || !r.reviewed_at || !r.posted_at) continue
    const h = (Date.parse(r.posted_at) - Date.parse(r.reviewed_at)) / 3_600_000
    if (Number.isFinite(h) && h >= 0) hours.push(h)
  }
  const ratings = inWindow.map((r) => r.rating).filter((n) => n >= 1 && n <= 5)
  return {
    newCount: inWindow.length,
    newAvgRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
    repliedPct: counted.length ? Math.round((replied.length / counted.length) * 100) : null,
    avgReplyHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    waiting: counted.length - replied.length,
  }
}

/** "trong khoảng 5 giờ" / "khoảng 2 ngày" — ngôn ngữ đời thường. */
export function replyTimeText(hours: number | null): string | null {
  if (hours === null || !Number.isFinite(hours)) return null
  if (hours < 1) return 'chưa tới 1 giờ'
  if (hours < 24) return `khoảng ${Math.round(hours)} giờ`
  return `khoảng ${Math.round(hours / 24)} ngày`
}

// ── Vị trí trên bản đồ, nói bằng lời ─────────────────────────────────────────

export function standingSentence(keyword: string, rank: number | null): string {
  const kw = `“${keyword}”`
  if (rank === null || rank > 20) return `Khách tìm ${kw} ngay gần quán chưa thấy bạn trong 20 kết quả đầu.`
  if (rank === 1) return `Khách tìm ${kw} ngay gần quán thấy bạn ĐẦU TIÊN.`
  if (rank <= 3) return `Khách tìm ${kw} ngay gần quán thấy bạn ở vị trí số ${rank} — nằm trong nhóm được bấm nhiều nhất.`
  if (rank <= 10) return `Khách tìm ${kw} ngay gần quán thấy bạn ở vị trí số ${rank}. Lên top 3 là việc tiếp theo.`
  return `Khách tìm ${kw} ngay gần quán thấy bạn ở vị trí số ${rank}, phải cuộn khá xa mới tới.`
}

/** "ở 7/10 khu vực quanh quán, bạn nằm trong 3 quán đầu" — từ % điểm trong top 3. */
export function coverageSentence(top3Pct: number | null): string | null {
  if (top3Pct === null || !Number.isFinite(top3Pct)) return null
  const tenths = Math.round(top3Pct / 10)
  if (tenths <= 0) return 'Ở các con phố xung quanh, bạn chưa lọt vào 3 quán đầu tiên.'
  if (tenths >= 10) return 'Ở gần như mọi con phố xung quanh, bạn đều nằm trong 3 quán đầu tiên.'
  return `Cứ 10 con phố quanh quán thì ở khoảng ${tenths} phố, bạn nằm trong 3 quán đầu tiên.`
}

// ── Định dạng ────────────────────────────────────────────────────────────────

export function formatVnd(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0)
  return `${v.toLocaleString('vi-VN').replace(/,/g, '.')}đ`
}

/** 1.250.000đ → "1,25 triệu"; dưới 1 triệu giữ nguyên. */
export function formatVndShort(n: number): string {
  if (!Number.isFinite(n)) return '0đ'
  if (Math.abs(n) >= 1_000_000) {
    const m = Math.floor((n / 1_000_000) * 100) / 100
    return `${m.toString().replace('.', ',')} triệu`
  }
  return formatVnd(n)
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('vi-VN').replace(/,/g, '.')
}

export function formatMultiple(x: number): string {
  return Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ',')
}

/**
 * Câu so sánh thuê lẻ vs gói — dùng trên màn hình chủ quán.
 * Cố ý không dùng chữ "đơn giá" / "tính tiền từng mục".
 */
export function hireOutComparison(total: number, planPrice: number, planLabel: string, multiple: number | null): string | null {
  if (!Number.isFinite(total) || total <= 0) return null
  const x = formatVnd(total)
  if (planPrice > 0) {
    const y = formatVnd(planPrice)
    const g = planLabel ? ` cho gói ${planLabel}` : ' cho gói'
    const z = multiple !== null ? ` (gấp ${formatMultiple(multiple)} lần)` : ''
    return `Nếu thuê lẻ, tháng này tốn ${x} — anh/chị chỉ trả ${y}${g}${z}.`
  }
  return `Nếu thuê lẻ, tháng này tốn ${x} — anh/chị đang dùng gói miễn phí, không phải trả từng việc.`
}
