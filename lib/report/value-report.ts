// Báo cáo giá trị hằng tháng (SML-23). THUẦN: không DB, không mạng, test được.
// Mục tiêu: một màn hình điện thoại, đọc trong ~20 giây, so với tháng trước (▲/▼), tiêu chí duy nhất là "khách thấy đáng đầu tư tiếp".
// Quy tắc cứng: thiếu dữ liệu thì ẨN khối đó (không bịa số, không số 0 giả); ước tính tiền luôn gắn nhãn "Ước tính" và ẩn khi thiếu đầu vào;
// dữ liệu minh hoạ luôn có demo=true và giao diện gắn nhãn "Dữ liệu minh hoạ".
import { stripPhoneNumbers } from '@/lib/content-phone'
import { formatCount, formatVnd, pctChange } from '@/lib/owner/math'
import { addMonths, periodLabel, SOLV_FLAT_BAND, type RankPoint } from '@/lib/agency/report'
import type { PlanKey } from '@/lib/billing/plans'
import type { ReportDetails } from './report-details'

export type Dir = 'up' | 'down' | 'flat'
export type Delta = { dir: Dir; text: string } | null

export type HeatGrid = {
  keyword: string
  size: number
  /** Hạng tại từng điểm (row-major, size*size). null = không nằm trong top 20. */
  after: (number | null)[]
  /** null = không có lần quét trước để so. */
  before: (number | null)[] | null
}

export type TileId = 'actions' | 'reviews' | 'rank' | 'work'
export type Tile = { id: TileId; title: string; big: string; unit?: string; delta: Delta; lines: string[]; heat?: HeatGrid }

export type Estimate = {
  extraActions: number
  extraCustomers: number
  amountVnd: number
  /** Câu công thức hiển thị cho khách, vd "12 lượt gọi/hỏi đường thêm × 25% thành khách × 70.000đ". */
  formula: string
  conversionRate: number
  avgOrderValue: number
}

export type ReportCta = { kind: 'renew' | 'upgrade'; text: string; button: string; href: string }

export type ValueReport = {
  version: 2
  demo: boolean
  period: string
  periodLabel: string
  /** true = tháng chưa kết thúc (bản xem ngay "đến hôm nay"). */
  partial: boolean
  clientName: string
  generatedAt: string
  headline: { text: string; tone: 'up' | 'down' | 'neutral' }
  tiles: Tile[]
  estimate: Estimate | null
  wins: string[]
  focus: string[]
  cta: ReportCta | null
  /** Việc 4: danh sách bài đã đăng, đánh giá đã trả lời, thay đổi thứ hạng. Báo cáo cũ đã lưu không có trường này. */
  details?: ReportDetails | null
  /** Khối nào chưa có dữ liệu (chỉ để nhân viên/chủ quán biết nhập thêm, KHÔNG hiện trên link chia sẻ). */
  missing: Array<'actions' | 'reviews' | 'rank'>
  /** Số gốc để báo cáo tháng sau so lại (không phải dữ liệu Google thô). */
  raw: { rating: number | null; reviewTotal: number | null; actionsTotal: number | null; workTotal: number | null }
}

export type Actions = { calls: number | null; directions: number | null; website: number | null; views: number | null }
export type RankInput = { keyword: string; current: RankPoint | null; previous: RankPoint | null }

export type ValueReportInput = {
  period: string
  clientName: string
  now?: Date
  demo?: boolean
  partial?: boolean
  plan: PlanKey
  actions: { cur: Actions | null; prev: Actions | null }
  reviews: {
    rating: number | null
    total: number | null
    prevRating: number | null
    prevTotal: number | null
    newCount: number
    prevNewCount: number | null
    replied: number
    open: number
  }
  rank: RankInput[] | null
  heat: HeatGrid | null
  work: { posts: number; replies: number; photos: number; profileUpdates: number; prevTotal: number | null }
  roi: { avgOrderValue: number | null; conversionRate: number }
  details?: ReportDetails | null
}

export const MIN_ACTION_PCT = 10 // chênh dưới 10% coi là đi ngang
export const WEAK_TOP3 = 30 // dưới 30% điểm trong top 3 là còn yếu

const nn = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
const dec = (n: number, d = 1) => n.toFixed(d).replace('.', ',')

/** Tổng hành động của khách: gọi + chỉ đường + vào website. null nếu chưa nhập mục nào. */
export function actionsTotal(a: Actions | null | undefined): number | null {
  if (!a) return null
  const parts = [a.calls, a.directions, a.website].filter(nn)
  return parts.length ? parts.reduce((s, x) => s + x, 0) : null
}

/** Gọi + chỉ đường (hai hành động gần với việc ghé quán nhất, dùng cho ước tính tiền). null nếu thiếu cả hai. */
export function visitIntents(a: Actions | null | undefined): number | null {
  if (!a) return null
  const parts = [a.calls, a.directions].filter(nn)
  return parts.length ? parts.reduce((s, x) => s + x, 0) : null
}

export function dirOf(pct: number | null, band = MIN_ACTION_PCT): Dir {
  if (pct == null) return 'flat'
  return pct >= band ? 'up' : pct <= -band ? 'down' : 'flat'
}

export function pctDelta(cur: number, prev: number | null): Delta {
  if (!nn(prev)) return null
  if (prev <= 0) return cur > 0 ? { dir: 'up', text: '▲ mới có số liệu' } : null
  const p = pctChange(cur, prev)
  if (p == null) return null
  const d = dirOf(p)
  if (d === 'flat') return { dir: 'flat', text: '● giữ nguyên so với tháng trước' }
  return { dir: d, text: `${d === 'up' ? '▲ +' : '▼ −'}${Math.abs(p)}% so với tháng trước` }
}

/** Chọn từ khoá chính: ưu tiên có cả 2 mốc, rồi mốc hiện tại cao nhất. */
export function mainKeyword(rank: RankInput[] | null): RankInput | null {
  const cands = (rank || []).filter((r) => r.current && nn(r.current.solv))
  if (!cands.length) return null
  const score = (r: RankInput) => (r.previous && nn(r.previous.solv) ? 1000 : 0) + (r.current!.solv as number)
  return [...cands].sort((a, b) => score(b) - score(a))[0]
}

function rankTile(rank: RankInput[] | null, heat: HeatGrid | null): { tile: Tile | null; solv: number | null; solvDelta: number | null; keyword: string | null } {
  const m = mainKeyword(rank)
  if (!m) return { tile: null, solv: null, solvDelta: null, keyword: null }
  const solv = Math.round(m.current!.solv as number)
  const prev = m.previous && nn(m.previous.solv) ? Math.round(m.previous.solv as number) : null
  const diff = prev == null ? null : solv - prev
  let delta: Delta = null
  if (diff != null) {
    if (Math.abs(diff) < SOLV_FLAT_BAND) delta = { dir: 'flat', text: '● giữ nguyên so với tháng trước' }
    else delta = { dir: diff > 0 ? 'up' : 'down', text: `${diff > 0 ? '▲ +' : '▼ −'}${Math.abs(diff)}% so với tháng trước` }
  }
  const lines = [`khu vực quanh cơ sở thấy cơ sở trong top 3 khi khách tìm “${m.keyword}”`]
  const arp = m.current!.arp
  if (nn(arp)) lines.push(`Hạng trung bình ${dec(arp)}${m.previous && nn(m.previous.arp) ? ` (tháng trước ${dec(m.previous.arp)})` : ''}`)
  const h = heat && heat.keyword === m.keyword && heat.after.length === heat.size * heat.size ? heat : null
  return {
    tile: { id: 'rank', title: 'Vị trí trên Google Maps', big: `${solv}%`, delta, lines, heat: h ?? undefined },
    solv,
    solvDelta: diff,
    keyword: m.keyword,
  }
}

export function buildValueReport(input: ValueReportInput): ValueReport {
  const now = input.now ?? new Date()
  const name = stripPhoneNumbers(input.clientName || '').replace(/\s+/g, ' ').trim() || 'cơ sở của anh/chị'
  const tiles: Tile[] = []
  const missing: ValueReport['missing'] = []

  // 1) Khách liên hệ (số nhập tay từ Google)
  const curTotal = actionsTotal(input.actions.cur)
  const prevTotal = actionsTotal(input.actions.prev)
  let actionsPct: number | null = null
  if (curTotal != null) {
    const a = input.actions.cur!
    const lines: string[] = []
    if (nn(a.calls)) lines.push(`${formatCount(a.calls)} cuộc gọi`)
    if (nn(a.directions)) lines.push(`${formatCount(a.directions)} lượt chỉ đường`)
    if (nn(a.website)) lines.push(`${formatCount(a.website)} lượt vào website`)
    lines.push('Số liệu do anh/chị hoặc nhân viên nhập từ Google, không phải hệ thống tự lấy.')
    actionsPct = prevTotal != null && prevTotal > 0 ? pctChange(curTotal, prevTotal) : null
    tiles.push({ id: 'actions', title: 'Khách liên hệ cơ sở', big: formatCount(curTotal), unit: 'lượt', delta: pctDelta(curTotal, prevTotal), lines })
  } else missing.push('actions')

  // 2) Đánh giá
  const r = input.reviews
  const hasReviews = nn(r.rating) || r.newCount > 0
  let ratingDiff: number | null = null
  if (hasReviews) {
    const lines: string[] = []
    if (nn(r.total)) lines.push(`${formatCount(r.total)} đánh giá`)
    if (r.newCount > 0) lines.push(`+${formatCount(r.newCount)} đánh giá mới${input.partial ? ' tháng này' : ''}`)
    if (r.replied > 0) lines.push(`Đã trả lời ${formatCount(r.replied)}`)
    let delta: Delta = null
    if (nn(r.rating) && nn(r.prevRating)) {
      ratingDiff = Math.round((r.rating - r.prevRating) * 10) / 10
      delta = Math.abs(ratingDiff) < 0.1 ? { dir: 'flat', text: '● điểm sao giữ nguyên' } : { dir: ratingDiff > 0 ? 'up' : 'down', text: `${ratingDiff > 0 ? '▲ +' : '▼ −'}${dec(Math.abs(ratingDiff))} sao so với tháng trước` }
    } else if (nn(r.total) && nn(r.prevTotal) && r.total !== r.prevTotal) {
      const d = r.total - r.prevTotal
      delta = { dir: d > 0 ? 'up' : 'down', text: `${d > 0 ? '▲ +' : '▼ −'}${formatCount(Math.abs(d))} đánh giá so với tháng trước` }
    }
    tiles.push({
      id: 'reviews',
      title: 'Khách nói gì về cơ sở',
      big: nn(r.rating) ? dec(r.rating) : `+${formatCount(r.newCount)}`,
      unit: nn(r.rating) ? '★' : 'đánh giá mới',
      delta,
      lines,
    })
  } else missing.push('reviews')

  // 3) Vị trí
  const rk = rankTile(input.rank, input.heat)
  if (rk.tile) tiles.push(rk.tile)
  else missing.push('rank')

  // 4) Việc đã làm
  const w = input.work
  const workTotal = w.posts + w.replies + w.photos + w.profileUpdates
  if (workTotal > 0) {
    const lines: string[] = []
    if (w.posts) lines.push(`${formatCount(w.posts)} bài đăng`)
    if (w.replies) lines.push(`${formatCount(w.replies)} phản hồi đánh giá`)
    if (w.photos) lines.push(`${formatCount(w.photos)} ảnh mới`)
    if (w.profileUpdates) lines.push(`${formatCount(w.profileUpdates)} lần cập nhật hồ sơ`)
    tiles.push({ id: 'work', title: 'Việc đã làm cho anh/chị', big: formatCount(workTotal), unit: 'việc', delta: pctDelta(workTotal, w.prevTotal), lines })
  }

  // Ước tính tiền: chỉ khi có đủ số 2 tháng + chi tiêu TB do chủ quán/nhân viên đặt + có tăng thật
  let estimate: Estimate | null = null
  const curIntent = visitIntents(input.actions.cur)
  const prevIntent = visitIntents(input.actions.prev)
  const aov = input.roi.avgOrderValue
  if (curIntent != null && prevIntent != null && nn(aov) && aov > 0) {
    const extra = curIntent - prevIntent
    const rate = Math.min(1, Math.max(0, input.roi.conversionRate))
    const customers = Math.floor(extra * rate)
    if (extra > 0 && customers > 0) {
      estimate = {
        extraActions: extra,
        extraCustomers: customers,
        amountVnd: customers * Math.round(aov),
        conversionRate: rate,
        avgOrderValue: Math.round(aov),
        formula: `${formatCount(extra)} lượt gọi/chỉ đường thêm × ${Math.round(rate * 100)}% thành khách × ${formatVnd(aov)}`,
      }
    }
  }

  // Tiêu đề kết quả: trung thực, không che số giảm
  const used = new Set<string>()
  let headline: ValueReport['headline'] = { text: `Báo cáo ${periodLabel(input.period).toLowerCase()} của ${name}`, tone: 'neutral' }
  if (actionsPct != null && actionsPct <= -MIN_ACTION_PCT) {
    headline = { text: `Lượt khách liên hệ giảm ${Math.abs(actionsPct)}% so với tháng trước. Tháng tới ưu tiên kéo lại đà.`, tone: 'down' }
    used.add('actions')
  } else if (actionsPct != null && actionsPct >= MIN_ACTION_PCT) {
    headline = { text: `Khách liên hệ cơ sở tăng ${actionsPct}% so với tháng trước.`, tone: 'up' }
    used.add('actions')
  } else if (rk.solv != null && rk.solvDelta != null && rk.solvDelta >= SOLV_FLAT_BAND) {
    headline = { text: `Cơ sở xuất hiện top 3 ở ${rk.solv}% khu vực khi khách tìm “${rk.keyword}”, tăng ${rk.solvDelta}%.`, tone: 'up' }
    used.add('rank')
  } else if (r.newCount >= 3 || (ratingDiff != null && ratingDiff >= 0.1)) {
    headline = { text: r.newCount > 0 ? `Có thêm ${formatCount(r.newCount)} đánh giá mới${nn(r.rating) ? `, điểm sao ${dec(r.rating)}` : ''}.` : `Điểm sao tăng lên ${dec(r.rating as number)}.`, tone: 'up' }
    used.add('reviews')
  } else if (workTotal > 0) {
    headline = { text: `Tháng này đã làm ${formatCount(workTotal)} việc để cơ sở dễ được tìm thấy hơn.`, tone: 'up' }
    used.add('work')
  }

  // 3 điều đáng kể (không lặp ý tiêu đề)
  const wins: string[] = []
  const add = (id: string, text: string) => { if (wins.length < 3 && !used.has(id)) { wins.push(text); used.add(id) } }
  if (actionsPct != null && actionsPct >= MIN_ACTION_PCT) add('actions', `Khách liên hệ cơ sở tăng ${actionsPct}%.`)
  if (rk.solv != null && rk.solvDelta != null && rk.solvDelta >= SOLV_FLAT_BAND) add('rank', `Vị trí tốt lên: top 3 ở ${rk.solv}% khu vực (“${rk.keyword}”).`)
  else if (rk.solv != null && rk.solv >= 50) add('rank', `Cơ sở đang ở top 3 trong ${rk.solv}% khu vực khi khách tìm “${rk.keyword}”.`)
  if (nn(r.rating) && r.rating >= 4.5) add('rating', `Điểm sao ${dec(r.rating)}, khách đánh giá rất tốt.`)
  if (r.replied > 0 && r.open === 0) add('replied', `Đã trả lời hết đánh giá, thể hiện sự chu đáo với khách.`)
  else if (r.replied > 0) add('replied', `Đã trả lời ${formatCount(r.replied)} đánh giá.`)
  if (w.photos > 0) add('photos', `${formatCount(w.photos)} ảnh mới lên Google Maps.`)
  if (w.posts > 0) add('posts', `${formatCount(w.posts)} bài đăng mới trên hồ sơ.`)
  if (w.profileUpdates > 0) add('profile', `Thông tin cơ sở được cập nhật ${formatCount(w.profileUpdates)} lần để luôn đúng.`)
  if (r.newCount > 0) add('reviews', `${formatCount(r.newCount)} đánh giá mới từ khách.`)

  // 1–2 việc tập trung tháng tới
  const focus: string[] = []
  const addF = (t: string) => { if (focus.length < 2) focus.push(t) }
  if (actionsPct != null && actionsPct <= -MIN_ACTION_PCT) addF('Rà lại giờ mở cửa, ảnh và nút liên hệ trên hồ sơ, nơi khách quyết định bấm gọi hay chỉ đường.')
  if (rk.keyword && rk.solv != null && rk.solv < WEAK_TOP3) addF(`Đẩy từ khoá “${rk.keyword}”: thêm ảnh và bài đăng đúng chủ đề để lên top 3 nhiều hơn.`)
  if (r.open > 0) addF(`Trả lời nốt ${formatCount(r.open)} đánh giá còn chờ.`)
  if (w.posts === 0) addF('Đăng bài đều hơn để hồ sơ luôn trông đang hoạt động.')
  if (focus.length === 0) addF('Giữ nhịp ảnh, bài đăng và trả lời đánh giá để giữ đà tháng này.')

  // CTA mềm
  const cta: ReportCta | null =
    input.plan === 'basic'
      ? { kind: 'upgrade', text: 'Muốn có người làm hộ và duyệt thay anh/chị mỗi tuần?', button: 'Xem gói Làm Hộ', href: '/billing' }
      : input.plan === 'done_for_you' || input.plan === 'full'
        ? { kind: 'renew', text: 'Gia hạn để giữ đà này sang tháng sau.', button: 'Gia hạn gói', href: '/billing' }
        : null

  return {
    version: 2,
    demo: !!input.demo,
    period: input.period,
    periodLabel: periodLabel(input.period),
    partial: !!input.partial,
    clientName: name,
    generatedAt: now.toISOString(),
    headline,
    tiles,
    estimate,
    wins,
    focus,
    cta,
    details: input.details ?? null,
    missing,
    raw: { rating: nn(r.rating) ? r.rating : null, reviewTotal: nn(r.total) ? r.total : null, actionsTotal: curTotal, workTotal: workTotal || null },
  }
}

/** Có gì đáng gửi không (tránh gửi email báo cáo rỗng). Cần ít nhất 1 khối số liệu. */
export function reportHasContent(r: ValueReport): boolean {
  return r.tiles.length > 0
}

/** Bản dành cho link chia sẻ công khai: bỏ gợi ý nội bộ. */
export function publicView(r: ValueReport): ValueReport {
  return { ...r, missing: [] }
}

export function previousPeriod(period: string): string {
  return addMonths(period, -1)
}

export function isValueReport(v: unknown): v is ValueReport {
  return !!v && typeof v === 'object' && (v as any).version === 2 && Array.isArray((v as any).tiles)
}

// ── Tin Zalo để nhân viên dán gửi khách (không chèn số điện thoại) ────────────
export function buildZaloReportMessage(r: ValueReport, url: string): string {
  const lines = [`Chào anh/chị,`, '', `Em gửi báo cáo ${r.periodLabel.toLowerCase()} của ${r.clientName}:`, r.headline.text]
  const t = r.tiles.find((x) => x.id === 'actions')
  if (t) lines.push(`• Khách liên hệ: ${t.big} lượt${t.delta ? ` (${t.delta.text.replace(' so với tháng trước', '')})` : ''}`)
  if (r.estimate) lines.push(`• Ước tính khách thêm: khoảng ${formatVnd(r.estimate.amountVnd)} (ước tính, không phải doanh thu thực)`)
  lines.push('', `Xem đầy đủ trên điện thoại: ${url}`, '', 'Cảm ơn anh/chị đã tin tưởng ạ.')
  return stripPhoneNumbers(lines.join('\n'))
}
