// Chọn ảnh trong kho của cơ sở hợp với một bài đăng Google. Thuần logic (không DB / mạng) để test được bằng tsx.
// Điểm = từ khoá trùng giữa bài (chủ đề, mục tiêu, nội dung) và ảnh (nhãn AI, mô tả AI, nhóm ảnh Google).
// Hoà điểm thì ưu tiên ảnh đẹp hơn rồi ảnh ít dùng hơn. Ảnh bìa / đại diện / logo để cuối nếu còn ảnh khác.
import { GBP_CATEGORY_LABEL, normalizeGbpCategory, SPECIAL_GBP_CATEGORIES, type GbpMediaCategory } from './categories'

export type MatchablePhoto = {
  id: string
  ai_tags?: string[] | null
  ai_description?: string | null
  gbp_category?: string | null
  quality_score?: number | string | null
  used_count?: number | null
  created_at?: string | null
}

export type PostForMatch = {
  topic?: string | null
  goal?: string | null
  text?: string | null
}

export type RankedPhoto<P extends MatchablePhoto = MatchablePhoto> = {
  photo: P
  score: number
  /** Lý do ngắn, tiếng Việt, để hiển thị nếu cần (vd "liệu trình", "nhóm Phòng"). */
  reasons: string[]
}

/** Bỏ dấu tiếng Việt, về chữ thường, gom khoảng trắng. "Đội ngũ" -> "doi ngu". */
export function normalizeVi(input: string | null | undefined): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// Từ quá chung, không giúp phân biệt ảnh.
const STOP = new Set(
  (
    'va voi cua cho cac nhung mot hai ba la co khong duoc da dang se thi ma nay kia do de khi neu tai tu toi trong ngoai ' +
    'ban anh chi em minh chung toi khach hang nhieu hon rat cung nhu theo ve ra vao len xuong nen hay moi ngay lan ' +
    'spa tiem quan co so thuong hieu dich vu google maps bai dang uu dai'
  ).split(' '),
)

function tokens(norm: string): string[] {
  return norm.split(' ').filter((t) => t.length >= 2 && !STOP.has(t))
}

function bigrams(norm: string): Set<string> {
  const ws = norm.split(' ').filter(Boolean)
  const out = new Set<string>()
  for (let i = 0; i + 1 < ws.length; i++) {
    if (STOP.has(ws[i]) && STOP.has(ws[i + 1])) continue
    out.add(`${ws[i]} ${ws[i + 1]}`)
  }
  return out
}

/** Cụm từ trong bài gợi ý nhóm ảnh Google tương ứng. */
const CATEGORY_HINTS: { cats: GbpMediaCategory[]; phrases: string[] }[] = [
  { cats: ['FOOD_AND_DRINK', 'MENU'], phrases: ['mon an', 'do uong', 'thuc uong', 'mon moi', 'hai san', 'ca phe', 'tra sua', 'bua sang', 'an sang'] },
  { cats: ['MENU'], phrases: ['thuc don', 'menu', 'bang gia'] },
  { cats: ['INTERIOR', 'ROOMS', 'COMMON_AREA'], phrases: ['khong gian', 'phong', 'sanh', 'noi that', 'view', 'ho boi'] },
  { cats: ['EXTERIOR'], phrases: ['mat tien', 'dia chi', 'chi duong', 'bai do xe', 'loi vao', 'bien hieu'] },
  { cats: ['TEAMS', 'AT_WORK'], phrases: ['doi ngu', 'nhan vien', 'ky thuat vien', 'bac si', 'chuyen gia', 'tay nghe'] },
  { cats: ['AT_WORK'], phrases: ['lieu trinh', 'quy trinh', 'tri lieu', 'cham soc', 'massage', 'goi dau'] },
  { cats: ['PRODUCT'], phrases: ['san pham', 'my pham', 'tinh dau', 'qua tang', 'combo'] },
]

function hasPhrase(hay: string, phrase: string): boolean {
  return ` ${hay} `.includes(` ${phrase} `)
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : fallback
}

/** Điểm liên quan của một ảnh với bài (0 = không khớp gì). */
export function scorePhotoForPost(photo: MatchablePhoto, post: PostForMatch): { score: number; reasons: string[] } {
  const head = normalizeVi(`${post.topic || ''} ${post.goal || ''}`)
  const body = normalizeVi(post.text || '')
  const all = `${head} ${body}`.trim()
  if (!all) return { score: 0, reasons: [] }

  let score = 0
  const reasons: string[] = []
  const add = (pts: number, reason: string) => {
    score += pts
    if (reason && !reasons.includes(reason) && reasons.length < 3) reasons.push(reason)
  }

  // 1) Nhãn AI (vd "phong_tri_lieu") khớp nguyên cụm trong bài: tín hiệu mạnh nhất.
  for (const raw of photo.ai_tags || []) {
    const tag = normalizeVi(String(raw).replace(/_/g, ' '))
    if (!tag) continue
    if (hasPhrase(head, tag)) add(4, tag)
    else if (hasPhrase(body, tag)) add(2.5, tag)
  }

  // 2) Mô tả AI: cụm 2 chữ trùng (chính xác hơn) và từ đơn trùng.
  const desc = normalizeVi(photo.ai_description)
  if (desc) {
    const headBi = bigrams(head)
    const bodyBi = bigrams(body)
    for (const b of bigrams(desc)) {
      if (headBi.has(b)) add(2, b)
      else if (bodyBi.has(b)) add(1.2, b)
    }
    const headTok = new Set(tokens(head))
    const bodyTok = new Set(tokens(body))
    let single = 0
    for (const t of new Set(tokens(desc))) {
      if (headTok.has(t)) single += 0.5
      else if (bodyTok.has(t)) single += 0.25
    }
    if (single > 0) add(Math.min(single, 2.5), '')
  }

  // 3) Nhóm ảnh Google hợp với ý của bài.
  const cat = normalizeGbpCategory(photo.gbp_category)
  for (const h of CATEGORY_HINTS) {
    if (!h.cats.includes(cat)) continue
    const hit = h.phrases.find((p) => hasPhrase(head, p)) || h.phrases.find((p) => hasPhrase(body, p))
    if (hit) {
      add(hasPhrase(head, hit) ? 1.5 : 1, `nhóm ${GBP_CATEGORY_LABEL[cat]}`)
      break
    }
  }

  return { score: Math.round(score * 100) / 100, reasons }
}

/**
 * Xếp hạng ảnh trong kho cho một bài. Ảnh đầu danh sách là gợi ý.
 * Thứ tự: (ảnh bìa/đại diện/logo xuống cuối nếu còn ảnh thường) → điểm khớp ↓ → chất lượng ↓ → số lần dùng ↑ → mới hơn.
 */
export function rankPhotosForPost<P extends MatchablePhoto>(photos: P[], post: PostForMatch): RankedPhoto<P>[] {
  const list = (photos || []).filter((p) => p && p.id)
  const hasRegular = list.some((p) => !SPECIAL_GBP_CATEGORIES.has(normalizeGbpCategory(p.gbp_category)))
  const ranked = list.map((photo) => ({ photo, ...scorePhotoForPost(photo, post) }))
  const bucket = (p: MatchablePhoto) => (hasRegular && SPECIAL_GBP_CATEGORIES.has(normalizeGbpCategory(p.gbp_category)) ? 1 : 0)
  ranked.sort((a, b) => {
    const ba = bucket(a.photo)
    const bb = bucket(b.photo)
    if (ba !== bb) return ba - bb
    if (b.score !== a.score) return b.score - a.score
    const qa = num(a.photo.quality_score)
    const qb = num(b.photo.quality_score)
    if (qb !== qa) return qb - qa
    const ua = num(a.photo.used_count)
    const ub = num(b.photo.used_count)
    if (ua !== ub) return ua - ub
    return String(b.photo.created_at || '').localeCompare(String(a.photo.created_at || ''))
  })
  return ranked
}

/** Bài mô tả doanh nghiệp không đi kèm ảnh. */
export function channelTakesPhoto(channel: string | null | undefined): boolean {
  return channel !== 'gbp_description'
}
