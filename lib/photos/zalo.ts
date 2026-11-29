import { stripPhoneNumbers } from '@/lib/content-phone'
import { GBP_CATEGORY_LABEL, type GbpMediaCategory } from './categories'

export const GALLERY_TOKEN_TTL_DAYS = 14
export const LOW_LIBRARY_FACTOR = 1 // nhắc khi số ảnh sẵn sàng < per_week * factor

export function galleryPath(token: string): string {
  return `/g/${token}`
}

export function galleryAbsoluteUrl(appOrigin: string, token: string): string {
  const base = (appOrigin || '').replace(/\/$/, '')
  return `${base}${galleryPath(token)}`
}

/** Hạn dùng hiện ra trong tin nhắn (ngày ICT). */
export function formatExpiryDate(expiresAt: Date | string): string {
  const d = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Saigon',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

export type ZaloPhotoLine = { category?: string | null }

/**
 * Tin nhắn ngắn, thân thiện để dán vào Zalo cá nhân (không cần Zalo OA).
 * Không chèn số điện thoại.
 */
export function buildZaloApprovalMessage(input: {
  businessName: string
  url: string
  expiresAt: Date | string
  photoCount: number
  categories?: ZaloPhotoLine[]
}): string {
  const name = stripPhoneNumbers(input.businessName || 'doanh nghiệp').replace(/\s+/g, ' ').trim() || 'doanh nghiệp'
  const n = Math.max(1, input.photoCount)
  const expiry = formatExpiryDate(input.expiresAt)
  const cats = uniqueCategoryLabels(input.categories || [])
  const catLine = cats.length ? `Gồm: ${cats.join(', ')}.` : ''
  const body = [
    `Chào anh/chị,`,
    ``,
    `Em gửi link duyệt ${n} ảnh sắp đăng lên Google Maps của ${name}. Anh/chị xem giúp, có thể duyệt tất cả, duyệt từng ảnh, hoặc từ chối ảnh nào chưa ưng.`,
    catLine,
    ``,
    input.url,
    ``,
    `Link dùng được đến hết ngày ${expiry}, chỉ dành cho doanh nghiệp này. Cảm ơn anh/chị ạ!`,
  ].filter((line, i, arr) => line !== '' || arr[i - 1] !== '')
  return stripPhoneNumbers(body.join('\n')).replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

function uniqueCategoryLabels(rows: ZaloPhotoLine[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of rows) {
    const key = (r.category || '').toUpperCase()
    const label = GBP_CATEGORY_LABEL[key as GbpMediaCategory]
    if (!label || seen.has(label)) continue
    seen.add(label)
    out.push(label)
  }
  return out
}

export function isLibraryLow(readyCount: number, perWeek: number): boolean {
  return readyCount < Math.max(1, perWeek) * LOW_LIBRARY_FACTOR
}

export function tokenIsLive(expiresAt: string | null | undefined, now = new Date()): boolean {
  if (!expiresAt) return false
  return new Date(expiresAt).getTime() > now.getTime()
}
