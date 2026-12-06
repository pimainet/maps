// Phần đọc DB của fair-use (xem fair-use.ts): chi phí ước tính trong ngày + cầu dao + nhật ký cho nhân viên.
// KHÔNG cần bảng mới: dùng ai_usage_events, review_draft_events, rank_scans, ghi nhật ký vào agency_actions (kind 'fair_use_trip').
// supabaseAdmin được nạp lười (dynamic import) để các test thuần không cần biến môi trường Supabase.
// Lỗi đọc DB thì cho qua (fail-open) và ghi console: không để sự cố hạ tầng chặn một quán bình thường.
import type { SupabaseClient } from '@supabase/supabase-js'
import { breakerTripped, dailyCostBreakerVnd, estimateDailyCostVnd, vnDayStartUtc, type AiEndpoint, type DailyUsage } from './fair-use'

async function adminDb(): Promise<SupabaseClient> {
  return (await import('@/lib/supabase/admin')).supabaseAdmin
}

export async function dailyUsage(workspaceId: string, now: Date = new Date(), db?: SupabaseClient): Promise<DailyUsage> {
  const d = db ?? (await adminDb())
  const since = vnDayStartUtc(now).toISOString()
  const [ai, drafts, scans] = await Promise.all([
    d.from('ai_usage_events').select('endpoint').eq('workspace_id', workspaceId).gte('created_at', since).limit(5000),
    d.from('review_draft_events').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).gte('created_at', since),
    d.from('rank_scans').select('cost_usd').eq('workspace_id', workspaceId).gte('created_at', since).limit(2000),
  ])
  if (ai.error) throw ai.error
  const byEndpoint: Partial<Record<AiEndpoint, number>> = {}
  for (const r of (ai.data || []) as Array<{ endpoint: string }>) byEndpoint[r.endpoint as AiEndpoint] = (byEndpoint[r.endpoint as AiEndpoint] || 0) + 1
  return {
    ai: byEndpoint,
    reviewDrafts: drafts.count ?? 0,
    rankCostUsd: ((scans.data || []) as Array<{ cost_usd: number | string | null }>).reduce((s, r) => s + Number(r.cost_usd || 0), 0),
  }
}

/** Ghi 1 dòng nhật ký cho nhân viên mỗi workspace mỗi ngày (không spam). */
async function logTrip(db: SupabaseClient, workspaceId: string, action: string, spentVnd: number, limitVnd: number, now: Date): Promise<void> {
  const day = vnDayStartUtc(now).toISOString().slice(0, 10)
  console.error(`[fair-use] cầu dao chi phí: workspace=${workspaceId} action=${action} spent≈${spentVnd}đ limit=${limitVnd}đ`)
  try {
    const { data } = await db.from('agency_actions').select('id').eq('workspace_id', workspaceId).eq('kind', 'fair_use_trip').eq('ref_id', day).limit(1)
    if (data && data.length) return
    const { error } = await db
      .from('agency_actions')
      .insert({ actor: null, workspace_id: workspaceId, kind: 'fair_use_trip', ref_id: day, data: { action, spent_vnd: spentVnd, limit_vnd: limitVnd, at: now.toISOString() } })
    if (error) console.error('[fair-use] không ghi được nhật ký:', error.message)
  } catch (e: any) {
    console.error('[fair-use] không ghi được nhật ký:', e?.message || e)
  }
}

/**
 * Cầu dao chi phí cho 1 hành động tốn tiền sắp chạy (`nextCostVnd` = đơn giá ước tính).
 * ok:false -> khoá tới 0h giờ VN và đã ghi nhật ký cho nhân viên.
 */
export async function checkDailyBudget(workspaceId: string, action: string, nextCostVnd: number, now: Date = new Date(), db?: SupabaseClient): Promise<{ ok: true } | { ok: false; spentVnd: number }> {
  try {
    const dbc = db ?? (await adminDb())
    const spentVnd = estimateDailyCostVnd(await dailyUsage(workspaceId, now, dbc))
    const limit = dailyCostBreakerVnd()
    if (breakerTripped(spentVnd, nextCostVnd, limit)) {
      await logTrip(dbc, workspaceId, action, spentVnd, limit, now)
      return { ok: false, spentVnd }
    }
  } catch (e: any) {
    console.error('[fair-use] không đọc được mức dùng trong ngày (cho qua):', e?.message || e)
  }
  return { ok: true }
}

/** Số bản nháp review đã soạn hôm nay (giờ VN) của workspace. */
export async function reviewDraftsToday(workspaceId: string, now: Date = new Date(), db?: SupabaseClient): Promise<number> {
  const { count } = await (db ?? (await adminDb()))
    .from('review_draft_events')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .gte('created_at', vnDayStartUtc(now).toISOString())
  return count ?? 0
}

/** Số lần quét tay (không tính lỗi/huỷ) hôm nay (giờ VN) của workspace. */
export async function manualScansToday(workspaceId: string, now: Date = new Date()): Promise<number> {
  const { count } = await (await adminDb())
    .from('rank_scans')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .eq('trigger', 'manual')
    .gte('created_at', vnDayStartUtc(now).toISOString())
    .not('status', 'in', '(failed,cancelled)')
  return count ?? 0
}

/** Số audit của 1 doanh nghiệp hôm nay (giờ VN). */
export async function auditsTodayForClient(clientId: string, workspaceId: string, now: Date = new Date()): Promise<number> {
  const { count } = await (await adminDb())
    .from('audits')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', clientId)
    .eq('workspace_id', workspaceId)
    .gte('created_at', vnDayStartUtc(now).toISOString())
  return count ?? 0
}
