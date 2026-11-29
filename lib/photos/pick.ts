import { normalizeGbpCategory, SPECIAL_GBP_CATEGORIES, type GbpMediaCategory } from './categories'

export type PickablePhoto = {
  id: string
  gbp_category?: string | null
  quality_score?: number | null
  used_count?: number | null
  last_posted_at?: string | null
  created_at?: string | null
}

export type PickOpts = {
  limit: number
  /** Ảnh đã có trong lô đang mở hoặc đã đăng / đánh dấu đăng tay — bỏ qua. */
  excludeIds?: Iterable<string>
}

/**
 * Chọn lô ảnh sẵn sàng để đề xuất lên Maps.
 * Ưu tiên chất lượng cao, ít dùng, cũ hơn; tránh dồn một danh mục;
 * để ảnh bìa/đại diện/logo xuống cuối (dễ ghi đè ảnh hiện có trên Maps).
 */
export function pickGalleryBatch(photos: PickablePhoto[], opts: PickOpts): PickablePhoto[] {
  const limit = Math.max(0, Math.floor(opts.limit))
  if (limit === 0) return []
  const excluded = new Set(opts.excludeIds || [])
  const candidates = photos.filter((p) => p.id && !excluded.has(p.id))
  candidates.sort(comparePickable)

  const picked: PickablePhoto[] = []
  const categoryCount = new Map<string, number>()
  const usedSpecial = new Set<string>()

  // Ưu tiên vòng 1: không phải COVER/PROFILE/LOGO, không trùng danh mục nếu còn lựa chọn khác
  for (const pass of [1, 2, 3]) {
    for (const p of candidates) {
      if (picked.length >= limit) break
      if (picked.some((x) => x.id === p.id)) continue
      const cat = normalizeGbpCategory(p.gbp_category)
      if (pass === 1 || pass === 2) {
        if (SPECIAL_GBP_CATEGORIES.has(cat)) continue
      }
      if (pass === 1 && (categoryCount.get(cat) || 0) > 0) continue
      if (SPECIAL_GBP_CATEGORIES.has(cat)) {
        if (usedSpecial.has(cat)) continue
        usedSpecial.add(cat)
      }
      picked.push(p)
      categoryCount.set(cat, (categoryCount.get(cat) || 0) + 1)
    }
  }
  return picked
}

function comparePickable(a: PickablePhoto, b: PickablePhoto): number {
  const qa = a.quality_score ?? 0
  const qb = b.quality_score ?? 0
  if (qb !== qa) return qb - qa
  const ua = a.used_count ?? 0
  const ub = b.used_count ?? 0
  if (ua !== ub) return ua - ub
  const ta = a.last_posted_at || a.created_at || ''
  const tb = b.last_posted_at || b.created_at || ''
  return ta.localeCompare(tb)
}

export function categoryForItem(photo: PickablePhoto): GbpMediaCategory {
  return normalizeGbpCategory(photo.gbp_category)
}
