// Truy vấn ứng viên trùng bằng service role (RLS chỉ cho thấy cơ sở của chính mình nên không đủ để phát hiện trùng
// giữa hai tài khoản). Chỉ dùng ở server, sau khi đã xác thực người gọi. Kết quả đi qua classifyConflict nên không lộ dữ liệu tài khoản khác.
import { buildDedupeKeys, classifyConflict, type CandidateRow, type DedupeConflict, type DedupeInput } from './dedupe'

const COLS = 'id, workspace_id, name, area, place_id, gbp_cid, gbp_link, gbp_link_normalized'

/** Chỉ cho ký tự an toàn vào bộ lọc PostgREST. */
const safe = (s: string) => /^[A-Za-z0-9_\-:/.?=&%~+]+$/.test(s)

export async function findClientConflict(args: {
  workspaceId: string
  input: DedupeInput
  excludeClientId?: string
}): Promise<DedupeConflict | null> {
  const { supabaseAdmin } = await import('@/lib/supabase/admin')
  const keys = buildDedupeKeys(args.input)
  const found = new Map<string, CandidateRow>()
  const add = (rows: any[] | null) => (rows || []).forEach((r) => found.set(r.id, r as CandidateRow))

  // 1) Toàn hệ thống: theo place_id / cid / link chuẩn hoá.
  const conds: string[] = []
  if (keys.placeId && safe(keys.placeId)) conds.push(`place_id.eq.${keys.placeId}`)
  if (keys.cid) {
    conds.push(`gbp_cid.eq.${keys.cid}`)
    conds.push(`gbp_link_normalized.ilike.*cid=${keys.cid}*`)
  }
  if (keys.linkNormalized && safe(keys.linkNormalized) && !keys.linkNormalized.includes(',')) conds.push(`gbp_link_normalized.eq.${keys.linkNormalized}`)
  if (conds.length) {
    const { data, error } = await supabaseAdmin.from('clients').select(COLS).or(conds.join(',')).limit(50)
    if (error) throw error
    add(data)
  }

  // 2) Cùng tài khoản: dự phòng theo tên + khu vực (số cơ sở mỗi tài khoản nhỏ).
  if (keys.nameKey && keys.areaKey) {
    const { data, error } = await supabaseAdmin.from('clients').select(COLS).eq('workspace_id', args.workspaceId).limit(500)
    if (error) throw error
    add(data)
  }

  return classifyConflict(args.workspaceId, args.input, [...found.values()], args.excludeClientId)
}
