/**
 * Cấm số điện thoại trong bài viết / caption GBP.
 * Phát hiện SĐT Việt Nam (0xxxxxxxxx, +84/84, 1800/1900, dấu cách/chấm/gạch),
 * tránh nhầm với giá, ngày, năm. Dùng chung cho pipeline AI, lưu/duyệt thủ công và lúc đăng.
 */

const SEP = String.raw`[\s.\-()]*`

// Di động: 03/05/07/08/09 + 8 số (tổng 10), cho phép cách/chấm/gạch ở giữa.
const MOBILE_0 = String.raw`(?<!\d)0${SEP}[35789](?:${SEP}\d){8}(?!\d)`
// Cố định: 02 + 8–9 số (Hà Nội 024, HCM 028, tỉnh 0234…).
const LANDLINE_0 = String.raw`(?<!\d)0${SEP}2(?:${SEP}\d){8,9}(?!\d)`
// Quốc tế: +84 hoặc 84 (bỏ số 0 đầu), rồi 9–10 số bắt đầu 2/3/5/7/8/9.
const INTL = String.raw`(?<!\d)(?:\+84|84)${SEP}[235789](?:${SEP}\d){8,9}(?!\d)`
// Tổng đài miễn phí / 1900.
const TOLL = String.raw`(?<!\d)1[89]00(?:${SEP}\d){4,7}(?!\d)`

const PHONE_RE = new RegExp(`${MOBILE_0}|${LANDLINE_0}|${INTL}|${TOLL}`, 'gi')

/** Nhãn thường đứng ngay trước số — chỉ xóa khi sát số (hoặc còn lại sau khi đã gỡ số). */
const LABEL_BEFORE_PHONE = /(?:hotline|zalo|sđt|sdt|tel|phone|(?:số|so)\s*(?:điện|dien)\s*(?:thoại|thoai)|điện thoại|dien thoai)\s*[:.\-–—]?\s*(?=\d|\+|84|1[89]00)/gi
const DANGLING_LABEL = /(?:hotline|zalo|sđt|sdt|tel|phone|(?:số|so)\s*(?:điện|dien)\s*(?:thoại|thoai)|điện thoại|dien thoai)\s*[:.\-–—]+\s*/gi

export const PHONE_REJECT_MESSAGE =
  'Không được ghi số điện thoại vào bài viết. Số điện thoại đã có sẵn trên hồ sơ Google — hãy dùng lời kêu gọi như “Nhắn tin qua Google” hoặc “Liên hệ trên Google Maps”.'

export function hasPhoneNumber(text: string | null | undefined): boolean {
  if (!text) return false
  PHONE_RE.lastIndex = 0
  return PHONE_RE.test(text)
}

/** Gỡ SĐT và nhãn đi kèm (Hotline:, Zalo:, SĐT:), dọn khoảng trắng/dấu câu thừa. Không đụng tới chữ “Zalo” khi không kèm số. */
export function stripPhoneNumbers(text: string | null | undefined): string {
  if (!text) return text ?? ''
  let out = text.replace(LABEL_BEFORE_PHONE, '').replace(PHONE_RE, '')
  out = out.replace(DANGLING_LABEL, '')
  out = out
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\( *\)/g, '')
    .replace(/\*{2,}\s*\*{2,}/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/^\s+|\s+$/g, '')
  return out
}

export function rejectIfPhone(text: string | null | undefined): string | null {
  return hasPhoneNumber(text) ? PHONE_REJECT_MESSAGE : null
}
