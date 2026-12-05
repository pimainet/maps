// Đọc số liệu "Kết quả" của hồ sơ từ Business Profile Performance API (fetchMultiDailyMetricsTimeSeries).
// Quyền: business.manage (đã có trong google_connections). Không lưu DB: chỉ giữ trong bộ nhớ của tiến trình
// tối đa PERF_CACHE_TTL_MS để không gọi Google mỗi lần mở trang — luôn dưới giới hạn 30 ngày cho dữ liệu Google.
import { GbpApiError, getValidAccessToken } from '@/lib/gbp-business-api'
import { PERF_DAILY_METRICS, perfPeriods, totalsFromPerformance, vnDateLabel, type MetricTotals, type PerfPeriods } from './math'

export const PERF_API_BASE = 'https://businessprofileperformance.googleapis.com/v1'
export const PERF_CACHE_TTL_MS = 6 * 3_600_000

type CacheEntry = { at: number; value: PerfResult }
const cache = new Map<string, CacheEntry>()

export type PerfResult =
  | { ok: true; current: MetricTotals; previous: MetricTotals; periods: PerfPeriods; daysWithData: number }
  | { ok: false; reason: string }

/** 'accounts/1/locations/2' | 'locations/2' → 'locations/2'. Không nhận ra → null. */
export function perfLocationName(resource: string | null | undefined): string | null {
  const m = String(resource || '').match(/locations\/([0-9]+)/)
  return m ? `locations/${m[1]}` : null
}

export function buildPerfUrl(location: string, periods: PerfPeriods): string {
  const q = new URLSearchParams()
  for (const m of PERF_DAILY_METRICS) q.append('dailyMetrics', m)
  const s = periods.previous.start
  const e = periods.current.end
  q.set('dailyRange.startDate.year', String(s.year))
  q.set('dailyRange.startDate.month', String(s.month))
  q.set('dailyRange.startDate.day', String(s.day))
  q.set('dailyRange.endDate.year', String(e.year))
  q.set('dailyRange.endDate.month', String(e.month))
  q.set('dailyRange.endDate.day', String(e.day))
  return `${PERF_API_BASE}/${location}:fetchMultiDailyMetricsTimeSeries?${q.toString()}`
}

function reasonFor(status: number): string {
  if (status === 401) return 'Kết nối Google đã hết hạn. Vui lòng kết nối lại để xem số liệu.'
  if (status === 403) return 'Google chưa cho phép đọc số liệu của hồ sơ này (cần quyền quản lý hồ sơ và hồ sơ đã xác minh).'
  if (status === 404) return 'Google không tìm thấy hồ sơ đã kết nối. Có thể hồ sơ đã đổi chủ sở hữu.'
  if (status === 429) return 'Google đang giới hạn lượt đọc. Số liệu sẽ có lại sau ít phút.'
  return 'Google tạm thời chưa trả số liệu. Chúng tôi sẽ thử lại sau.'
}

export async function fetchOwnerPerformance(conn: any, locationResource: string | null | undefined, now = new Date()): Promise<PerfResult> {
  const location = perfLocationName(locationResource)
  if (!location) return { ok: false, reason: 'Chưa chọn đúng địa điểm Google cho doanh nghiệp này.' }
  const periods = perfPeriods(now)
  const key = `${location}|${periods.current.end.year}-${periods.current.end.month}-${periods.current.end.day}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < PERF_CACHE_TTL_MS) return hit.value
  let value: PerfResult
  try {
    const token = await getValidAccessToken(conn)
    const res = await fetch(buildPerfUrl(location, periods), {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) {
      value = { ok: false, reason: reasonFor(res.status) }
      // lỗi tạm thời: không giữ lâu
      cache.set(key, { at: Date.now() - PERF_CACHE_TTL_MS + 10 * 60_000, value })
      return value
    }
    const body = await res.json()
    const t = totalsFromPerformance(body, periods)
    value = { ok: true, current: t.current, previous: t.previous, periods, daysWithData: t.daysWithData }
  } catch (err: any) {
    if (err instanceof GbpApiError && err.code === 'token_revoked') {
      return { ok: false, reason: 'Quyền truy cập Google đã bị thu hồi. Vui lòng kết nối lại để xem số liệu.' }
    }
    console.error('[owner] performance fetch failed:', err?.message)
    return { ok: false, reason: 'Chưa đọc được số liệu từ Google lúc này. Vui lòng thử lại sau.' }
  }
  cache.set(key, { at: Date.now(), value })
  if (cache.size > 1000) cache.clear()
  return value
}

export function periodLabels(p: PerfPeriods) {
  return {
    periodLabel: `${vnDateLabel(p.current.start)} – ${vnDateLabel(p.current.end)}`,
    previousLabel: `${vnDateLabel(p.previous.start)} – ${vnDateLabel(p.previous.end)}`,
  }
}
