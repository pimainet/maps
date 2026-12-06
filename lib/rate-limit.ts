// Chặn spam các endpoint gọi Claude API (tốn tiền thật mỗi lần gọi).
//
// Cách dùng trong 1 route/hàm, quanh chỗ gọi askClaude(...):
//
//   const workspaceId = await requireActiveWorkspaceId()
//   await checkAiRateLimit(workspaceId, 'audit')   // throw nếu đã vượt giới hạn
//   const result = await askClaude(...)             // có thể lỗi (Claude quá tải...)
//   await recordAiUsage(workspaceId, 'audit')        // CHỈ ghi nhận khi đã chạy xong
//
// Vì sao tách CHECK và RECORD làm 2 bước thay vì 1 hàm gộp: nếu ghi
// nhận lượt gọi NGAY khi vừa qua được check (trước khi thật sự gọi
// Claude), thì 1 lần Claude lỗi tạm thời (quá tải, timeout — không
// phải lỗi của người dùng) vẫn bị tính vào quota vốn đã giới hạn theo
// giờ/tháng — người dùng mất 1 lượt mà không nhận được gì. Ghi nhận
// SAU KHI thành công thì công bằng hơn, đúng với thứ đang được giới
// hạn là "số lần tạo ra kết quả", không phải "số lần thử".
//
// Có 2 lớp giới hạn cộng lại, để vừa chặn 1 user spam, vừa chặn cả
// workspace (nhiều user trong cùng workspace) spam:
//   - Theo USER: chặn spam nhanh (double-click, script vòng lặp)
//   - Theo WORKSPACE: chặn tổng chi phí của 1 workspace trong 1 giờ
//
// Nếu vượt giới hạn, throw Error với message bắt đầu bằng
// "RateLimited:" — các route nên bắt message này và trả HTTP 429,
// giống cách "NoWorkspace:" đang được xử lý ở lib/auth.ts.
import { createClient as createSupabaseServerClient } from '@/lib/supabase/server'
import { getCurrentUser } from '@/lib/auth'
import { auditQuotaPlaceKey } from '@/lib/audit-quota-key'
import { AI_BURST_LIMITS, FAIR_USE, FAIR_USE_MESSAGE, UNIT_COST_VND, vnDayStartUtc } from '@/lib/billing/fair-use'
import { auditsTodayForClient, checkDailyBudget } from '@/lib/billing/fair-use-server'
import { getPlanState } from '@/lib/billing/server'

// Giới hạn tốc độ (burst) từng endpoint: cấu hình tập trung ở lib/billing/fair-use.ts (AI_BURST_LIMITS) cùng với trần ngày
// và cầu dao chi phí. Chỉnh ở đó, không cần sửa logic trong route.
const LIMITS = AI_BURST_LIMITS

// Audit không phải việc làm liên tục — nó đánh dấu điểm bắt đầu (và
// thỉnh thoảng kiểm tra lại) của 1 chu kỳ 30 ngày cho 1 doanh nghiệp cụ
// thể. Giới hạn ở trên (LIMITS.audit) chỉ chặn SPAM KỸ THUẬT trong vài
// phút/giờ — không phản ánh đúng ý nghĩa nghiệp vụ. Giới hạn dưới đây
// mới là giới hạn "thật": mỗi CLIENT chỉ được audit tối đa
// AUDIT_QUOTA_PER_CLIENT lần trong AUDIT_QUOTA_WINDOW_DAYS ngày gần
// nhất (rolling window, không cần chờ đúng ngày đầu tháng).
// Gói Miễn phí: 3 lần/30 ngày (GIỮ NGUYÊN). Gói trả phí: trần chống lạm dụng FAIR_USE.auditPerClientPer30Days (+ trần ngày), không hiện cho khách.
export const AUDIT_QUOTA_PER_CLIENT = 3
export const AUDIT_QUOTA_WINDOW_DAYS = 30

/** Số audit tối đa mỗi doanh nghiệp trong AUDIT_QUOTA_WINDOW_DAYS ngày, theo gói. */
export function auditQuotaLimitFor(plan: string): number {
  return plan === 'free' ? AUDIT_QUOTA_PER_CLIENT : FAIR_USE.auditPerClientPer30Days
}

type Endpoint = keyof typeof LIMITS

/**
 * Kiểm tra rate limit cho 1 endpoint gọi AI — CHỈ đọc, không ghi.
 * Throw nếu đã vượt giới hạn. Gọi hàm này TRƯỚC khi gọi askClaude.
 */
export async function checkAiRateLimit(workspaceId: string, endpoint: Endpoint): Promise<{ userId: string }> {
  const limit = LIMITS[endpoint]
  if (!limit) {
    throw new Error(`Config lỗi: chưa khai báo rate limit cho endpoint "${endpoint}"`)
  }

  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized: cần đăng nhập')
  }

  const supabase = await createSupabaseServerClient()

  const userSince = new Date(Date.now() - limit.perUserWindowMinutes * 60_000).toISOString()
  const workspaceSince = new Date(Date.now() - limit.perWorkspaceWindowMinutes * 60_000).toISOString()

  const [userCountRes, workspaceCountRes] = await Promise.all([
    supabase.rpc('count_ai_usage', {
      p_workspace_id: null,
      p_user_id: user.id,
      p_endpoint: endpoint,
      p_since: userSince,
    }),
    supabase.rpc('count_ai_usage', {
      p_workspace_id: workspaceId,
      p_user_id: null,
      p_endpoint: endpoint,
      p_since: workspaceSince,
    }),
  ])

  if (userCountRes.error) throw userCountRes.error
  if (workspaceCountRes.error) throw workspaceCountRes.error

  const userCount = (userCountRes.data as number) ?? 0
  const workspaceCount = (workspaceCountRes.data as number) ?? 0

  if (userCount >= limit.perUserMax) {
    throw new Error(
      `RateLimited: Bạn đã gọi tính năng này ${userCount} lần trong ${limit.perUserWindowMinutes} phút qua. ` +
        `Vui lòng đợi vài phút rồi thử lại.`
    )
  }
  if (workspaceCount >= limit.perWorkspaceMax) {
    throw new Error(
      `RateLimited: Workspace đã gọi tính năng này ${workspaceCount} lần trong ${limit.perWorkspaceWindowMinutes} phút qua. ` +
        `Vui lòng đợi rồi thử lại, hoặc liên hệ để tăng giới hạn.`
    )
  }

  // Trần ngày của workspace + cầu dao chi phí (chống lạm dụng; một quán bình thường không bao giờ chạm tới).
  const dayCap = FAIR_USE.aiPerWorkspacePerDay[endpoint]
  const dayRes = await supabase.rpc('count_ai_usage', { p_workspace_id: workspaceId, p_user_id: null, p_endpoint: endpoint, p_since: vnDayStartUtc().toISOString() })
  if (dayRes.error) throw dayRes.error
  if (((dayRes.data as number) ?? 0) >= dayCap) throw new Error(`RateLimited: ${FAIR_USE_MESSAGE}`)
  const budget = await checkDailyBudget(workspaceId, endpoint, UNIT_COST_VND[endpoint])
  if (!budget.ok) throw new Error(`RateLimited: ${FAIR_USE_MESSAGE}`)

  return { userId: user.id }
}

/**
 * Ghi nhận 1 lượt gọi AI ĐÃ THÀNH CÔNG. Gọi hàm này SAU khi askClaude
 * chạy xong — không gọi nếu askClaude ném lỗi, để không tính "lượt thử
 * thất bại" vào quota của người dùng.
 */
export async function recordAiUsage(workspaceId: string, endpoint: Endpoint, userId: string): Promise<void> {
  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.from('ai_usage_events').insert({
    workspace_id: workspaceId,
    user_id: userId,
    endpoint,
  })
  if (error) throw error
}

/**
 * Tiện ích gộp check + record, dùng khi hàm gọi askClaude đã tự lo
 * try/catch riêng và muốn 1 lệnh gọi duy nhất bao quanh toàn bộ khối AI
 * (check trước, record sau nếu không lỗi). Tương đương gọi
 * checkAiRateLimit rồi recordAiUsage thủ công.
 */
export async function withAiRateLimit<T>(workspaceId: string, endpoint: Endpoint, run: () => Promise<T>): Promise<T> {
  const { userId } = await checkAiRateLimit(workspaceId, endpoint)
  const result = await run()
  await recordAiUsage(workspaceId, endpoint, userId)
  return result
}

export type AuditQuotaReservation = {
  /** Gọi khi audit lưu thành công: lượt này được tính vào quota 30 ngày. */
  commit: () => Promise<void>
  /** Gọi khi audit thất bại/không có dữ liệu: hoàn lại lượt (an toàn khi gọi nhiều lần hoặc sau commit). */
  release: () => Promise<void>
}

/**
 * Giữ chỗ 1 lượt audit cho 1 doanh nghiệp, ATOMIC ở DB (hàm reserve_audit_quota, migration 019): bấm song song
 * nhiều lần không vượt được giới hạn, và xóa/tạo lại client hay mở thêm workspace không reset được quota.
 *
 * Luồng dùng: reserve -> (lấy dữ liệu Maps, gọi Claude, lưu audit) -> commit; mọi nhánh lỗi -> release.
 * Lượt chỉ bị tính khi audit thành công, giống hành vi cũ.
 *
 * Nếu migration 019 chưa chạy trên DB (hàm chưa tồn tại) thì tự rơi về cách đếm cũ trên bảng audits để
 * không làm gián đoạn người dùng khi triển khai code trước migration.
 */
export async function reserveClientAuditQuota(
  client: { id: string; place_id?: string | null; gbp_link_normalized?: string | null },
  workspaceId: string,
): Promise<AuditQuotaReservation> {
  const supabase = await createSupabaseServerClient()
  const { plan } = await getPlanState(workspaceId)
  const limit = auditQuotaLimitFor(plan)
  if (plan !== 'free') {
    // Gói trả phí: không có "3 lần/chu kỳ", chỉ trần ngày chống lạm dụng (trần 30 ngày nằm ở p_limit bên dưới).
    if ((await auditsTodayForClient(client.id, workspaceId)) >= FAIR_USE.auditPerClientPerDay) throw new Error(`RateLimited: ${FAIR_USE_MESSAGE}`)
  }
  const { data, error } = await supabase.rpc('reserve_audit_quota', {
    p_workspace_id: workspaceId,
    p_place_key: auditQuotaPlaceKey(client),
    p_limit: limit,
    p_window_days: AUDIT_QUOTA_WINDOW_DAYS,
  })

  if (error) {
    const missing = error.code === '42883' || error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')
    if (!missing) throw error
    console.warn('reserve_audit_quota chưa có trên DB (chưa chạy migration 019) — dùng kiểm tra quota cũ.')
    await enforceClientAuditQuota(client.id, workspaceId, limit)
    const noop = async () => {}
    return { commit: noop, release: noop }
  }

  const id = data as string
  let settled = false
  return {
    commit: async () => {
      if (settled) return
      settled = true
      const { error: e } = await supabase.rpc('commit_audit_quota', { p_id: id })
      if (e) console.error('commit_audit_quota:', e.message) // audit đã lưu; pending tự hết hạn sau 10 phút nếu lỗi
    },
    release: async () => {
      if (settled) return
      settled = true
      const { error: e } = await supabase.rpc('release_audit_quota', { p_id: id })
      if (e) console.error('release_audit_quota:', e.message) // pending tự hết hạn sau 10 phút
    },
  }
}

/**
 * Giới hạn nghiệp vụ riêng cho audit: 1 client chỉ được audit tối đa
 * AUDIT_QUOTA_PER_CLIENT lần trong AUDIT_QUOTA_WINDOW_DAYS ngày gần
 * nhất. Khác với checkAiRateLimit/withAiRateLimit (chặn spam kỹ thuật theo user/
 * workspace trong vài phút/giờ), hàm này chặn theo đúng bản chất công
 * việc: audit mở đầu 1 chu kỳ 30 ngày, không phải việc làm liên tục.
 *
 * Đếm trực tiếp trên bảng `audits` (không cần bảng ai_usage_events)
 * vì bảng audits đã có sẵn client_id + created_at cho đúng mục đích
 * này.
 */
export async function enforceClientAuditQuota(clientId: string, workspaceId: string, limit: number = AUDIT_QUOTA_PER_CLIENT): Promise<void> {
  const supabase = await createSupabaseServerClient()

  const since = new Date(Date.now() - AUDIT_QUOTA_WINDOW_DAYS * 24 * 60 * 60_000).toISOString()

  const { count, error } = await supabase
    .from('audits')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', clientId)
    .eq('workspace_id', workspaceId)
    .gte('created_at', since)

  if (error) throw error

  if ((count ?? 0) >= limit) {
    if (limit !== AUDIT_QUOTA_PER_CLIENT) throw new Error(`RateLimited: ${FAIR_USE_MESSAGE}`) // gói trả phí: không nêu con số
    throw new Error(
      `RateLimited: Doanh nghiệp này đã được audit ${count} lần trong ${AUDIT_QUOTA_WINDOW_DAYS} ngày qua ` +
        `(giới hạn ${AUDIT_QUOTA_PER_CLIENT} lần/chu kỳ). Audit dùng để mở đầu và kiểm tra lại 1 chu kỳ 30 ngày, ` +
        `không cần chạy liên tục — hãy đợi sang chu kỳ mới hoặc liên hệ để tăng giới hạn nếu thực sự cần.`
    )
  }
}
