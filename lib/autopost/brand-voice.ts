/**
 * Giọng thương hiệu cho caption bài đăng Google Business Profile.
 * Hậu xử lý + kiểm tra tất định sau khi AI viết, dùng chung cho caption tự đăng (lib/autopost/write-caption.ts)
 * và bài GBP viết cho công việc nội dung (lib/write-content.ts).
 *
 * Quy tắc: tiếng Việt; gọi khách là "anh/chị" (không "bạn"); gọi doanh nghiệp là "cơ sở" hoặc tên thương hiệu
 * (không "quán"); điềm tĩnh, không dấu chấm than, không emoji, không gạch ngang dài, không hashtag;
 * không số điện thoại, giá, giảm giá, hứa hẹn kết quả hay nhận định y khoa.
 */
import { hasPhoneNumber } from '@/lib/content-phone'

export const BRAND_VOICE_RULES = `QUY TẮC GIỌNG THƯƠNG HIỆU (bắt buộc):
- Viết bằng tiếng Việt, giọng điềm tĩnh, tinh tế, ngắn gọn.
- Gọi khách hàng là "anh/chị". Không gọi khách là "bạn". "Quý khách" chỉ dùng rất ít khi thật cần.
- Gọi doanh nghiệp bằng tên thương hiệu hoặc "cơ sở". Không dùng từ "quán".
- Không dùng dấu chấm than (!). Không dùng emoji hay biểu tượng trang trí. Không dùng dấu gạch ngang dài (— hoặc –). Không dùng hashtag.
- Không ghi số điện thoại, giá, khuyến mãi, giảm giá.
- Không hứa hẹn kết quả, không nhận định y khoa, không khẳng định hiệu quả trước và sau. Tránh các cụm như "trị dứt", "cam kết", "100%", "kết quả", "hiệu quả tuyệt đối". Nếu ảnh là trước và sau thì chỉ mô tả những gì nhìn thấy, không khẳng định công dụng.
- Mô tả ảnh trung thực, chỉ nói những gì thấy trong ảnh hoặc thông tin đã được cung cấp, không bịa.
- Kết bài bằng một lời mời nhẹ nhàng ghé hoặc liên hệ với cơ sở.

Ví dụ đạt yêu cầu:
"Ảnh ghi lại một buổi chăm sóc da tại cơ sở, với không gian yên tĩnh và ánh sáng dịu. Đội ngũ luôn dành thời gian lắng nghe để tư vấn các bước chăm sóc phù hợp với từng người. Nếu anh/chị muốn tìm hiểu thêm, anh/chị có thể ghé cơ sở để trao đổi trực tiếp."`

const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}\u{2194}-\u{21AA}\u{231A}\u{231B}\u{23E9}-\u{23FA}\u{25AA}-\u{25FE}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu

/** Bỏ emoji và biểu tượng trang trí. */
export function stripEmoji(text: string): string {
  return text.replace(EMOJI_RE, '')
}

/** "!" -> "." (gộp nhiều dấu liên tiếp), "!?" hoặc "?!" -> "?". */
export function replaceExclamations(text: string): string {
  return text
    .replace(/[!！]+(?=\s*[?？])|[?？]\s*[!！]+/g, (m) => (m.startsWith('?') || m.startsWith('？') ? m[0] : '?'))
    .replace(/[!！]+/g, '.')
    .replace(/\.{2,}(?!\.)/g, '.')
}

/** Gạch ngang dài dùng làm dấu ngắt câu -> dấu phẩy. Gạch nối trong từ (e-mail) giữ nguyên. */
export function replaceLongDashes(text: string): string {
  return text
    .replace(/\s*[—–―]\s*/g, ', ')
    .replace(/(\s)-(\s)/g, '$1, ')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?,])/g, '$1')
}

/** Bỏ hashtag. */
export function stripHashtags(text: string): string {
  return text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '$1')
}

function matchCase(src: string, replacement: string): string {
  return src[0] === src[0].toUpperCase() && src[0] !== src[0].toLowerCase()
    ? replacement[0].toUpperCase() + replacement.slice(1)
    : replacement
}

/**
 * Đổi "bạn" đứng riêng thành "anh/chị" khi an toàn. Không đổi trong "các bạn", "bạn bè", "bạn đọc", "người bạn",
 * "bạn hàng", "kết bạn", "bạn thân" (nghĩa khác hoặc đổi sẽ sai ngữ pháp).
 */
export function replaceBan(text: string): string {
  const skipBefore = new Set(['các', 'người', 'kết', 'tình', 'bè'])
  const skipAfter = new Set(['bè', 'đọc', 'hàng', 'thân', 'học', 'ơi'])
  const re = /(^|[^\p{L}])([\p{L}]+\s+)?(bạn)(?![\p{L}])(\s+[\p{L}]+)?/giu
  return text.replace(re, (whole, lead: string, prev: string | undefined, word: string, next: string | undefined) => {
    const p = prev ? prev.trim().toLowerCase() : ''
    const n = next ? next.trim().toLowerCase() : ''
    if (skipBefore.has(p) || skipAfter.has(n)) return whole
    return `${lead}${prev ?? ''}${matchCase(word, 'anh/chị')}${next ?? ''}`
  })
}

/** Đổi "quán" đứng riêng thành "cơ sở" (không đổi "quán quân", "quán triệt", "quán xuyến"). */
export function replaceQuan(text: string): string {
  const skipAfter = new Set(['quân', 'triệt', 'xuyến'])
  return text.replace(/(^|[^\p{L}])(quán)(?![\p{L}])(\s+[\p{L}]+)?/giu, (whole, lead: string, word: string, next: string | undefined) => {
    const n = next ? next.trim().toLowerCase() : ''
    if (skipAfter.has(n)) return whole
    return `${lead}${matchCase(word, 'cơ sở')}${next ?? ''}`
  })
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([.,;:?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim()
}

/** Hậu xử lý tất định: emoji, dấu chấm than, gạch ngang, hashtag, "bạn", "quán". */
export function polishCaption(raw: string): string {
  let t = (raw || '').replace(/\r\n?/g, '\n')
  t = stripEmoji(t)
  t = replaceExclamations(t)
  t = replaceLongDashes(t)
  t = stripHashtags(t)
  t = replaceBan(t)
  t = replaceQuan(t)
  return tidy(t)
}

const BANNED: Array<{ label: string; re: RegExp }> = [
  { label: 'kết quả', re: /(^|[^\p{L}])kết quả(?![\p{L}])/iu },
  { label: 'cam kết', re: /(^|[^\p{L}])cam kết(?![\p{L}])/iu },
  { label: 'trị dứt', re: /trị\s+dứt/iu },
  { label: 'dứt điểm', re: /dứt\s+điểm/iu },
  { label: '100%', re: /100\s*%/ },
  { label: 'hiệu quả tuyệt đối', re: /hiệu quả\s+(tuyệt đối|tối đa|vượt trội)/iu },
  { label: 'khỏi hẳn', re: /khỏi\s+hẳn/iu },
  { label: 'giảm giá', re: /giảm\s+giá/iu },
  { label: 'khuyến mãi', re: /(khuyến\s+mãi|ưu đãi|sale)/iu },
  { label: 'giá tiền', re: /\d[\d.,]*\s*(k|đ|vnđ|vnd|nghìn|ngàn|triệu)(?![\p{L}])/iu },
  { label: 'trước và sau', re: /(trước\s*(và|\/|-)\s*sau|before\s*(and|&|\/)\s*after)/iu },
  { label: 'tốt nhất', re: /(tốt nhất|số 1|số một|hàng đầu)(?![\p{L}])/iu },
]

export type CaptionCheck = { ok: boolean; issues: string[] }

/** Kiểm tra những gì hậu xử lý không tự sửa được. */
export function checkBrandVoice(text: string, opts: { minWords?: number; maxWords?: number } = {}): CaptionCheck {
  const issues: string[] = []
  const t = text || ''
  if (hasPhoneNumber(t)) issues.push('có số điện thoại')
  for (const b of BANNED) if (b.re.test(t)) issues.push(`cụm không phù hợp: ${b.label}`)
  if (/[!！]/.test(t)) issues.push('còn dấu chấm than')
  if (/[—–]/.test(t)) issues.push('còn gạch ngang dài')
  if (EMOJI_RE.test(t)) issues.push('còn emoji')
  EMOJI_RE.lastIndex = 0
  if (/(^|[^\p{L}])bạn(?![\p{L}])/iu.test(t) && !/(các|người)\s+bạn|bạn\s+(bè|đọc)/iu.test(t)) issues.push('gọi khách là "bạn"')
  if (/(^|[^\p{L}])quán(?!\s*(quân|triệt|xuyến))(?![\p{L}])/iu.test(t)) issues.push('dùng từ "quán"')
  if (opts.minWords || opts.maxWords) {
    const words = t.split(/\s+/).filter(Boolean).length
    if (opts.minWords && words < opts.minWords) issues.push(`quá ngắn (${words} từ)`)
    if (opts.maxWords && words > opts.maxWords) issues.push(`quá dài (${words} từ)`)
  }
  return { ok: issues.length === 0, issues }
}

export function wordCount(text: string): number {
  return (text || '').split(/\s+/).filter(Boolean).length
}
