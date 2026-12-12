// Chống đăng ký trùng cơ sở. Thuần logic (không DB) để test được bằng tsx; phần truy vấn nằm ở dedupe-server.ts.
// Khoá nhận diện, mạnh → yếu:
//   1) place_id (Google Place ID, so khớp chính xác)
//   2) cid trong link Google Maps (…?cid=123…)
//   3) link Google Maps đã chuẩn hoá (bỏ tham số theo dõi, dấu / cuối)
//   4) cùng tên + cùng khu vực: CHỈ trong cùng tài khoản và chỉ khi cơ sở mới không có định danh Google nào
import { canonicalizePlaceId, extractPlaceIdFromUrl, normalizeGbpLink } from '../place-identity'

export type DedupeInput = {
  name?: string | null
  area?: string | null
  place_id?: string | null
  gbp_link?: string | null
  gbp_link_normalized?: string | null
}

export type DedupeKeys = {
  placeId: string | null
  cid: string | null
  linkNormalized: string | null
  nameKey: string
  areaKey: string
}

export type CandidateRow = {
  id: string
  workspace_id: string
  name?: string | null
  area?: string | null
  place_id?: string | null
  gbp_cid?: string | null
  gbp_link?: string | null
  gbp_link_normalized?: string | null
}

export type MatchBy = 'place_id' | 'cid' | 'gbp_link' | 'name_area'

export type DedupeConflict =
  | { conflict: 'same_workspace'; match_by: MatchBy; row: CandidateRow }
  | { conflict: 'other_workspace'; match_by: Exclude<MatchBy, 'name_area'> }

export const DUPLICATE_SAME_WORKSPACE_MESSAGE = 'Cơ sở này đã có trong tài khoản của anh/chị.'
export const DUPLICATE_OTHER_WORKSPACE_MESSAGE =
  'Cơ sở này đã được đăng ký bằng một tài khoản khác trên hệ thống. Anh/chị vui lòng đăng nhập đúng tài khoản Google đã tạo trước đó, hoặc liên hệ hỗ trợ nếu cần chuyển quyền quản lý.'

/** Bỏ dấu tiếng Việt, chữ thường, chỉ giữ chữ-số. "Hoàng  Xuân, Spa" → "hoang xuan spa". */
export function nameKeyOf(input: string | null | undefined): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Lấy cid (số) từ link Google Maps dạng …?cid=1234567890 (kể cả link đã chuẩn hoá). */
export function extractCid(input: string | null | undefined): string | null {
  if (!input) return null
  const m = String(input).match(/[?&]cid=(\d{6,25})(?:&|$|#)/i)
  return m ? m[1] : null
}

export function buildDedupeKeys(input: DedupeInput): DedupeKeys {
  const link = typeof input.gbp_link === 'string' && input.gbp_link.trim() ? input.gbp_link.trim() : null
  const placeId = canonicalizePlaceId(input.place_id) || extractPlaceIdFromUrl(link)
  const linkNormalized = (input.gbp_link_normalized && input.gbp_link_normalized.trim()) || normalizeGbpLink(link)
  return {
    placeId: placeId || null,
    cid: extractCid(link) || extractCid(linkNormalized),
    linkNormalized: linkNormalized || null,
    nameKey: nameKeyOf(input.name),
    areaKey: nameKeyOf(input.area),
  }
}

/** Link Maps chung chung (không trỏ tới một cơ sở cụ thể) không được dùng để so trùng. */
function linkIsSpecific(norm: string | null): boolean {
  if (!norm) return false
  try {
    const u = new URL(norm)
    const path = u.pathname.replace(/\/+$/, '')
    if (!path && !u.search) return false
    if (/^\/maps$/i.test(path) && !u.search) return false
    return true
  } catch {
    return false
  }
}

/** So một dòng trong DB với khoá của cơ sở đang đăng ký. Trả cách khớp mạnh nhất, hoặc null. */
export function matchRow(keys: DedupeKeys, row: CandidateRow, sameWorkspace: boolean): MatchBy | null {
  const rowPid = canonicalizePlaceId(row.place_id)
  if (keys.placeId && rowPid && keys.placeId === rowPid) return 'place_id'

  const rowCid = (row.gbp_cid || '').trim() || extractCid(row.gbp_link_normalized) || extractCid(row.gbp_link)
  if (keys.cid && rowCid && keys.cid === rowCid) return 'cid'

  const rowNorm = (row.gbp_link_normalized || '').trim() || normalizeGbpLink(row.gbp_link)
  if (keys.linkNormalized && rowNorm && linkIsSpecific(keys.linkNormalized) && keys.linkNormalized === rowNorm) return 'gbp_link'

  // Dự phòng theo tên + khu vực: chỉ trong cùng tài khoản, và chỉ khi cơ sở mới chưa có định danh Google nào.
  if (sameWorkspace && !keys.placeId && !keys.cid && !linkIsSpecific(keys.linkNormalized)) {
    if (keys.nameKey && keys.areaKey && keys.nameKey === nameKeyOf(row.name) && keys.areaKey === nameKeyOf(row.area)) return 'name_area'
  }
  return null
}

const STRENGTH: Record<MatchBy, number> = { place_id: 4, cid: 3, gbp_link: 2, name_area: 1 }

/**
 * Quyết định xung đột. Ưu tiên "cùng tài khoản" (để mở lại hồ sơ có sẵn), sau đó mới tới "tài khoản khác".
 * `excludeClientId`: bỏ chính cơ sở đang sửa.
 */
export function classifyConflict(
  workspaceId: string,
  input: DedupeInput,
  rows: CandidateRow[],
  excludeClientId?: string,
): DedupeConflict | null {
  const keys = buildDedupeKeys(input)
  let bestSame: { by: MatchBy; row: CandidateRow } | null = null
  let bestOther: MatchBy | null = null
  for (const row of rows) {
    if (!row || (excludeClientId && row.id === excludeClientId)) continue
    const same = row.workspace_id === workspaceId
    const by = matchRow(keys, row, same)
    if (!by) continue
    if (same) {
      if (!bestSame || STRENGTH[by] > STRENGTH[bestSame.by]) bestSame = { by, row }
    } else if (by !== 'name_area') {
      if (!bestOther || STRENGTH[by] > STRENGTH[bestOther]) bestOther = by
    }
  }
  if (bestSame) return { conflict: 'same_workspace', match_by: bestSame.by, row: bestSame.row }
  if (bestOther) return { conflict: 'other_workspace', match_by: bestOther as Exclude<MatchBy, 'name_area'> }
  return null
}

/** Thân phản hồi 409. Không bao giờ chứa tên, email hay id của tài khoản khác. */
export function conflictResponseBody(c: DedupeConflict) {
  if (c.conflict === 'same_workspace') {
    return {
      error: DUPLICATE_SAME_WORKSPACE_MESSAGE,
      code: 'DUPLICATE_CLIENT_SAME_WORKSPACE' as const,
      existing_client_id: c.row.id,
      existing_client: { id: c.row.id, name: c.row.name ?? null },
      match_by: c.match_by,
    }
  }
  return { error: DUPLICATE_OTHER_WORKSPACE_MESSAGE, code: 'DUPLICATE_CLIENT_OTHER_WORKSPACE' as const }
}
