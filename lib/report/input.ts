// Kiểm tra dữ liệu nhập tay cho báo cáo tháng (thuần, test được). Không bao giờ tin số từ trình duyệt.
import crypto from 'node:crypto'

export type MetricsValues = {
  calls: number | null
  directions: number | null
  website_clicks: number | null
  views: number | null
  rating: number | null
  review_total: number | null
}

const COUNT_MAX = 1_000_000
const VIEWS_MAX = 100_000_000

/** Số nguyên không âm; '' / null / undefined = chưa nhập (null). Sai kiểu hoặc ngoài khoảng = lỗi. */
function intField(v: unknown, max: number): number | null | 'bad' {
  if (v === '' || v === null || v === undefined) return null
  const n = typeof v === 'string' ? Number(v.replace(/[.\s]/g, '').replace(',', '.')) : Number(v)
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > max) return 'bad'
  return n
}

export function parseMetricsBody(body: any): { ok: true; values: MetricsValues } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Thiếu dữ liệu.' }
  const calls = intField(body.calls, COUNT_MAX)
  const directions = intField(body.directions, COUNT_MAX)
  const website = intField(body.website_clicks ?? body.website, COUNT_MAX)
  const views = intField(body.views, VIEWS_MAX)
  const total = intField(body.review_total, COUNT_MAX)
  if ([calls, directions, website, views, total].includes('bad' as any)) return { ok: false, error: 'Số liệu phải là số nguyên từ 0 trở lên, không quá lớn.' }
  let rating: number | null = null
  if (body.rating !== '' && body.rating != null) {
    const r = Number(typeof body.rating === 'string' ? body.rating.replace(',', '.') : body.rating)
    if (!Number.isFinite(r) || r < 1 || r > 5) return { ok: false, error: 'Điểm sao phải từ 1 đến 5.' }
    rating = Math.round(r * 10) / 10
  }
  const values: MetricsValues = { calls: calls as number | null, directions: directions as number | null, website_clicks: website as number | null, views: views as number | null, rating, review_total: total as number | null }
  const anyNum = Object.values(values).some((x) => x !== null)
  if (!anyNum) return { ok: false, error: 'Nhập ít nhất một số liệu.' }
  return { ok: true, values }
}

export type SettingsValues = { avg_order_value_vnd: number | null; conversion_pct: number | null }

export function parseSettingsBody(body: any): { ok: true; values: SettingsValues } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Thiếu dữ liệu.' }
  const aov = intField(body.avg_order_value_vnd, 1_000_000_000)
  if (aov === 'bad' || (aov !== null && aov < 1000)) return { ok: false, error: 'Chi tiêu trung bình mỗi khách phải từ 1.000đ trở lên.' }
  let pct: number | null = null
  if (body.conversion_pct !== '' && body.conversion_pct != null) {
    const p = Number(body.conversion_pct)
    if (!Number.isInteger(p) || p < 1 || p > 100) return { ok: false, error: 'Tỉ lệ thành khách phải từ 1 đến 100%.' }
    pct = p
  }
  return { ok: true, values: { avg_order_value_vnd: aov as number | null, conversion_pct: pct } }
}

// ── Link chia sẻ ────────────────────────────────────────────────────────────
export const REPORT_SHARE_TTL_DAYS = 60

export function newReportToken(): string {
  return crypto.randomBytes(24).toString('base64url') // 32 ký tự
}
export function isReportToken(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(v)
}
export function shareExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + REPORT_SHARE_TTL_DAYS * 86_400_000)
}
export function shareIsLive(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false
  const t = Date.parse(expiresAt)
  return Number.isFinite(t) && t > now.getTime()
}
export function reportSharePath(token: string): string {
  return `/m/${token}`
}
export function reportShareUrl(origin: string, token: string): string {
  return `${(origin || '').replace(/\/$/, '')}${reportSharePath(token)}`
}
