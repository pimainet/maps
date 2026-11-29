/** Tuần lịch theo Asia/Saigon (UTC+7, không DST). Tuần bắt đầu thứ Hai. */

export const PHOTO_GALLERY_DEFAULT_PER_WEEK = 3
export const PHOTO_GALLERY_PER_WEEK_MIN = 1
export const PHOTO_GALLERY_PER_WEEK_MAX = 14

export function clampPhotosPerWeek(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  if (!Number.isFinite(n)) return PHOTO_GALLERY_DEFAULT_PER_WEEK
  return Math.min(PHOTO_GALLERY_PER_WEEK_MAX, Math.max(PHOTO_GALLERY_PER_WEEK_MIN, Math.round(n)))
}

/** Ngày dương lịch tại ICT, dạng YYYY-MM-DD. */
export function ictDateKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Thứ Hai của tuần chứa `now` tại ICT, YYYY-MM-DD. */
export function ictWeekStart(now: Date = new Date()): string {
  const key = ictDateKey(now)
  const [y, m, d] = key.split('-').map(Number)
  const utc = Date.UTC(y, m - 1, d, 12, 0, 0)
  const dow = new Date(utc).getUTCDay() // 0 = CN
  const offset = dow === 0 ? 6 : dow - 1
  const start = new Date(utc - offset * 86_400_000)
  return start.toISOString().slice(0, 10)
}

export function weekQuotaRemaining(usedThisWeek: number, perWeek: number): number {
  return Math.max(0, clampPhotosPerWeek(perWeek) - Math.max(0, usedThisWeek))
}
