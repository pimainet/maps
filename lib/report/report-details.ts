// Việc 4: phần chi tiết của báo cáo tháng cho chủ cơ sở gói Làm hộ. THUẦN: không DB, không mạng.
// Chỉ dùng dữ liệu đã có: bài đã đăng (autopost_log + caption trong autopost_queue, contents đã đăng),
// đánh giá đã trả lời (client_reviews), thứ hạng (rank_scans). Không bịa số liệu.
// Giọng: anh/chị, cơ sở; không dấu chấm than, không emoji, không gạch dài.
import { stripPhoneNumbers } from '@/lib/content-phone'
import { SOLV_FLAT_BAND } from '@/lib/agency/report'

export type PostDetail = {
  /** ISO, lúc đăng. */
  at: string
  /** dd/mm theo giờ Việt Nam. */
  day: string
  /** Câu đầu của bài, đã rút gọn. */
  excerpt: string
  /** Link bài trên Google, nếu có. */
  url: string | null
  source: 'autopost' | 'content'
}

export type RepliedReviewDetail = {
  at: string
  day: string
  author: string
  rating: number | null
  /** Đoạn đầu đánh giá của khách. */
  review: string
  /** Đoạn đầu câu trả lời. */
  reply: string
}

export type RankChangeDetail = {
  keyword: string
  /** % điểm quanh cơ sở thấy cơ sở trong top 3, tháng này / tháng trước (null nếu không có lần quét). */
  top3: number | null
  prevTop3: number | null
  avgRank: number | null
  prevAvgRank: number | null
  dir: 'up' | 'down' | 'flat' | null
  text: string
}

export type ReportDetails = {
  posts: PostDetail[]
  postsTotal: number
  reviews: RepliedReviewDetail[]
  reviewsTotal: number
  ranks: RankChangeDetail[]
}

export type PostRow = { at: string; text: string | null; url?: string | null; source: 'autopost' | 'content' }
export type ReviewRow = { at: string; author: string | null; rating: number | null; review: string | null; reply: string | null }
export type RankRow = { keyword: string; current: { solv: number | null; arp: number | null } | null; previous: { solv: number | null; arp: number | null } | null }

export const DETAIL_LIMIT = 12
const VN = 7 * 3_600_000

export function vnDay(iso: string): string {
  const d = new Date(new Date(iso).getTime() + VN)
  return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0')
}

/** Làm sạch chữ: bỏ số điện thoại, bỏ dấu chấm than / gạch dài / emoji, gom khoảng trắng, cắt ngắn theo từ. */
export function cleanExcerpt(text: string | null | undefined, max = 110): string {
  let s = stripPhoneNumbers(String(text || ''))
  s = s.replace(/!/g, '.').replace(/[—–]/g, ', ').replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
  s = s.replace(/\s+/g, ' ').replace(/\s+([.,])/g, '$1').replace(/\.{2,}/g, '.').trim()
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  const sp = cut.lastIndexOf(' ')
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,.\s]+$/, '') + '...'
}

const dec = (n: number) => n.toFixed(1).replace('.', ',')

export function rankChange(r: RankRow): RankChangeDetail | null {
  const cur = r.current && r.current.solv != null ? Math.round(r.current.solv) : null
  if (cur == null) return null
  const prev = r.previous && r.previous.solv != null ? Math.round(r.previous.solv) : null
  const avg = r.current?.arp != null ? Number(r.current.arp) : null
  const prevAvg = r.previous?.arp != null ? Number(r.previous.arp) : null
  let dir: RankChangeDetail['dir'] = null
  let text: string
  if (prev == null) {
    text = 'Chưa có lần quét tháng trước để so sánh.'
  } else {
    const diff = cur - prev
    if (Math.abs(diff) < SOLV_FLAT_BAND) {
      dir = 'flat'
      text = 'Giữ nguyên so với tháng trước (' + prev + '%).'
    } else if (diff > 0) {
      dir = 'up'
      text = 'Tốt lên ' + diff + ' điểm phần trăm so với tháng trước (' + prev + '%).'
    } else {
      dir = 'down'
      text = 'Giảm ' + Math.abs(diff) + ' điểm phần trăm so với tháng trước (' + prev + '%).'
    }
  }
  if (avg != null) text += ' Hạng trung bình ' + dec(avg) + (prevAvg != null ? ' (tháng trước ' + dec(prevAvg) + ')' : '') + '.'
  return { keyword: r.keyword, top3: cur, prevTop3: prev, avgRank: avg, prevAvgRank: prevAvg, dir, text }
}

export function buildReportDetails(input: { posts: PostRow[]; reviews: ReviewRow[]; ranks: RankRow[] }): ReportDetails | null {
  const posts = [...input.posts]
    .filter((p) => p.at)
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((p) => ({ at: p.at, day: vnDay(p.at), excerpt: cleanExcerpt(p.text) || 'Bài đăng trên Google Maps', url: p.url && /^https?:\/\//.test(p.url) ? p.url : null, source: p.source }))
  const reviews = [...input.reviews]
    .filter((r) => r.at)
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((r) => ({
      at: r.at,
      day: vnDay(r.at),
      author: cleanExcerpt(r.author, 40) || 'Khách',
      rating: r.rating != null && Number.isFinite(Number(r.rating)) ? Number(r.rating) : null,
      review: cleanExcerpt(r.review, 90),
      reply: cleanExcerpt(r.reply, 110),
    }))
  const ranks = input.ranks.map(rankChange).filter((x): x is RankChangeDetail => !!x).sort((a, b) => (b.top3 ?? 0) - (a.top3 ?? 0))
  if (!posts.length && !reviews.length && !ranks.length) return null
  return {
    posts: posts.slice(0, DETAIL_LIMIT),
    postsTotal: posts.length,
    reviews: reviews.slice(0, DETAIL_LIMIT),
    reviewsTotal: reviews.length,
    ranks,
  }
}
