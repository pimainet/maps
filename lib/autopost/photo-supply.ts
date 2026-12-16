// Việc 5: kho ảnh tự đăng còn dùng được bao nhiêu, đủ cho bao nhiêu bài. THUẦN: không DB, không mạng.
// Luật "dùng được" giống pick_next_post (025/042/043):
//   status = 'ready', có storage_path, coalesce(quality_score, 0) >= 0.5,
//   chưa đăng hoặc đã đăng quá 90 ngày, và không gần trùng (khoảng cách phash <= 8) với ảnh bất kỳ đã đăng trong 90 ngày.
// Ngưỡng 4 ảnh và 1 tháng chỉ là mốc lập kế hoạch, không phải giới hạn của hệ thống.
import { hammingDistance } from './phash'

export const PICK_MIN_QUALITY = 0.5
export const PICK_COOLDOWN_DAYS = 90
export const PICK_PHASH_THRESHOLD = 8
/** Mốc lập kế hoạch: dưới 4 ảnh dùng được thì báo sắp hết. */
export const PLAN_MIN_USABLE = 4
/** Mốc lập kế hoạch: kho phải đủ cho khoảng 1 tháng đăng. */
export const PLAN_DAYS = 30
/** Khi nhận cơ sở mới: lấy sẵn ảnh đủ cho khoảng 1 tháng. */
const DAY = 86_400_000

export type SupplyPhoto = {
  id: string
  client_id: string
  status: string
  storage_path: string | null
  quality_score: number | string | null
  last_posted_at: string | null
  phash: number | string | null
}

export type SupplyLevel = 'ok' | 'low' | 'empty'
export type SupplyResult = {
  usable: number
  /** Ảnh đang giữ cho bài chờ duyệt / đã duyệt / đang đăng (status = 'reserved'). */
  reserved: number
  everyDays: number
  /** Số bài kho đủ cho, theo nhịp đăng. */
  postsCovered: number
  /** Số ngày kho đủ cho. */
  daysCovered: number
  /** Số bài trong 1 tháng theo nhịp đăng (làm tròn lên). */
  postsPerMonth: number
  level: SupplyLevel
  reasons: string[]
}

const toBig = (v: number | string | null | undefined): bigint | null => {
  if (v === null || v === undefined || v === '') return null
  try {
    return BigInt(v)
  } catch {
    return null
  }
}

/** Ảnh dùng được cho cơ sở, theo đúng luật chọn ảnh của pick_next_post. */
export function usablePhotos(photos: SupplyPhoto[], now: Date): SupplyPhoto[] {
  const since = now.getTime() - PICK_COOLDOWN_DAYS * DAY
  const recent = photos.filter((p) => p.last_posted_at && new Date(p.last_posted_at).getTime() > since)
  return photos.filter((p) => {
    if (p.status !== 'ready' || !p.storage_path) return false
    const q = p.quality_score == null ? 0 : Number(p.quality_score)
    if (!(q >= PICK_MIN_QUALITY)) return false
    if (p.last_posted_at && !(new Date(p.last_posted_at).getTime() < since)) return false
    const h = toBig(p.phash)
    if (h != null) {
      for (const u of recent) {
        if (u.id === p.id) continue
        const uh = toBig(u.phash)
        if (uh != null && hammingDistance(h, uh) <= PICK_PHASH_THRESHOLD) return false
      }
    }
    return true
  })
}

export function supplyFor(photos: SupplyPhoto[], everyDaysRaw: number | null | undefined, now: Date): SupplyResult {
  const everyDays = Math.min(30, Math.max(1, Math.floor(Number(everyDaysRaw) || 3)))
  const usable = usablePhotos(photos, now).length
  const reserved = photos.filter((p) => p.status === 'reserved').length
  const daysCovered = usable * everyDays
  const postsPerMonth = Math.ceil(PLAN_DAYS / everyDays)
  const reasons: string[] = []
  if (usable < PLAN_MIN_USABLE) reasons.push('Dưới ' + PLAN_MIN_USABLE + ' ảnh dùng được (mốc lập kế hoạch).')
  if (daysCovered < PLAN_DAYS) reasons.push('Chưa đủ ảnh cho khoảng 1 tháng đăng (mốc lập kế hoạch: ' + postsPerMonth + ' bài).')
  const level: SupplyLevel = usable === 0 ? 'empty' : reasons.length ? 'low' : 'ok'
  return { usable, reserved, everyDays, postsCovered: usable, daysCovered, postsPerMonth, level, reasons }
}

export type SupplyClient = { id: string; name: string | null; workspace_id: string; autopost_every_days: number | null }
export type SupplyRow = SupplyResult & { client_id: string; client_name: string; workspace_id: string }

/** Gom theo cơ sở, cơ sở thiếu ảnh lên đầu (hết ảnh, rồi sắp hết), rồi theo số ngày đủ dùng. */
export function supplyRows(clients: SupplyClient[], photos: SupplyPhoto[], now: Date): SupplyRow[] {
  const by = new Map<string, SupplyPhoto[]>()
  for (const p of photos) (by.get(p.client_id) || by.set(p.client_id, []).get(p.client_id)!).push(p)
  const rank: Record<SupplyLevel, number> = { empty: 0, low: 1, ok: 2 }
  return clients
    .map((c) => ({ client_id: c.id, client_name: c.name || 'Cơ sở', workspace_id: c.workspace_id, ...supplyFor(by.get(c.id) || [], c.autopost_every_days, now) }))
    .sort((a, b) => rank[a.level] - rank[b.level] || a.daysCovered - b.daysCovered || a.client_name.localeCompare(b.client_name, 'vi'))
}
