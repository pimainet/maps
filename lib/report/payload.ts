// Gói dữ liệu + hành động dùng chung cho API của chủ quán (/api/report) và của nhân viên (/api/admin/agency/report).
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPlanState } from '@/lib/billing/server'
import { PLAN_LABEL, isStaffManaged, type PlanKey } from '@/lib/billing/plans'
import { DONE_FOR_YOU_ENABLED } from '@/lib/features'
import { appUrl } from '@/lib/notifications'
import { roiDefaultsFor } from '@/lib/owner/price-list'
import { addMonths, isPeriod, periodMonthDate, vnPeriodOf } from '@/lib/agency/report'
import { buildReportForClient, logAgencyAction, refreshReport, sendReport } from '@/lib/agency/server'
import { currentShare, ensureShareLink, getMetrics, getSettings, saveMetrics, saveSettings, type LoadedClient, type MetricsRow, type SettingsRow, type ShareInfo } from './server'
import { parseMetricsBody, parseSettingsBody } from './input'
import { isValueReport, type ValueReport } from './value-report'

export type ReportPayload = {
  client: { id: string; name: string }
  plan: { key: PlanKey; label: string; enabled: boolean }
  period: string
  periods: { period: string; status: 'draft' | 'sent'; sent_at: string | null }[]
  saved: { id: string; status: 'draft' | 'sent'; sent_at: string | null; generated_at: string } | null
  report: ValueReport | null
  source: 'saved' | 'live' | null
  /** Lý do chưa có báo cáo để hiện cho người xem (chỉ khi report = null). */
  note: string | null
  metrics: { cur: MetricsRow | null; prev: MetricsRow | null }
  settings: SettingsRow | null
  roiDefault: { conversionPct: number }
  share: ShareInfo | null
}

type Ctx = { admin: SupabaseClient; client: LoadedClient; staff: boolean }

/** Nhân viên được xem bản nháp; chủ quán chỉ thấy bản đã gửi (+ bản xem ngay khi gói không do nhân viên duyệt). */
export async function loadReportPayload(ctx: Ctx, periodIn: string | null, now = new Date()): Promise<ReportPayload> {
  const { admin, client, staff } = ctx
  const ws = client.workspace_id
  const state = await getPlanState(ws)
  const enabled = state.entitlements.monthlyReport
  const staffReviews = DONE_FOR_YOU_ENABLED && isStaffManaged(state.plan)
  const cur = vnPeriodOf(now)

  const { data: all } = await admin.from('agency_monthly_reports').select('id, period_month, status, sent_at, generated_at').eq('client_id', client.id).eq('workspace_id', ws).order('period_month', { ascending: false }).limit(24)
  const list = ((all || []) as any[]).filter((r) => staff || r.status === 'sent').map((r) => ({ period: String(r.period_month).slice(0, 7), status: r.status as 'draft' | 'sent', sent_at: r.sent_at as string | null, id: r.id as string, generated_at: r.generated_at as string }))

  // Kỳ mặc định: báo cáo đã gửi mới nhất; chưa có thì tháng hiện tại (xem ngay)
  const period = periodIn && isPeriod(periodIn) ? periodIn : list.find((r) => r.status === 'sent')?.period ?? list[0]?.period ?? cur
  const saved = list.find((r) => r.period === period) ?? null

  let report: ValueReport | null = null
  let source: ReportPayload['source'] = null
  let note: string | null = null
  const savedSummary = enabled && saved ? (await admin.from('agency_monthly_reports').select('summary').eq('id', saved.id).maybeSingle()).data?.summary : null
  if (!enabled) note = 'Báo cáo hằng tháng có trong các gói Tự Động, Làm Hộ và Toàn Diện.'
  else if (isValueReport(savedSummary)) {
    report = savedSummary
    source = 'saved'
  } else if (staff || (!staffReviews && (period === cur || period === addMonths(cur, -1)))) {
    report = (await buildReportForClient(admin, client.id, period, now))?.report ?? null
    source = report ? 'live' : null
  } else {
    note = staffReviews ? 'Đội ngũ đang chuẩn bị báo cáo. Báo cáo đầu tiên sẽ được gửi đầu tháng sau.' : 'Chưa có báo cáo cho tháng này.'
  }

  const [m0, m1, settings, share] = await Promise.all([
    getMetrics(admin, client.id, ws, period),
    getMetrics(admin, client.id, ws, addMonths(period, -1)),
    getSettings(admin, client.id, ws),
    saved && saved.status === 'sent' ? currentShare(admin, saved.id, appUrl(), now) : Promise.resolve(null),
  ])
  return {
    client: { id: client.id, name: client.name },
    plan: { key: state.plan, label: PLAN_LABEL[state.plan], enabled },
    period,
    periods: list.map(({ period: p, status, sent_at }) => ({ period: p, status, sent_at })),
    saved: saved ? { id: saved.id, status: saved.status, sent_at: saved.sent_at, generated_at: saved.generated_at } : null,
    report,
    source,
    note,
    metrics: { cur: m0, prev: m1 },
    settings,
    roiDefault: { conversionPct: Math.round(roiDefaultsFor(client.industry).conversionRate * 100) },
    share,
  }
}

export type ActionResult = { status: number; body: Record<string, unknown> }
const fail = (error: string, status = 400): ActionResult => ({ status, body: { error } })

/** Các hành động ghi: nhập số liệu tháng, đặt giả định ước tính, lấy/đổi link chia sẻ, cập nhật báo cáo. */
export async function handleReportAction(ctx: Ctx & { actor: string | null }, body: any): Promise<ActionResult> {
  const { admin, client, actor } = ctx
  const ws = client.workspace_id
  const state = await getPlanState(ws)
  if (!state.entitlements.monthlyReport) return fail('Báo cáo hằng tháng có trong các gói trả phí.', 402)
  const action = body?.action
  const period = body?.period
  const needPeriod = action !== 'settings'
  if (needPeriod && !isPeriod(period)) return fail('Kỳ báo cáo không hợp lệ.')
  if (needPeriod && period > vnPeriodOf(new Date())) return fail('Chưa tới tháng này.')

  const refreshSaved = async () => {
    const { data } = await admin.from('agency_monthly_reports').select('id').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(period)).maybeSingle()
    if (data) await refreshReport(admin, (data as any).id, actor)
    // Báo cáo tháng kế tiếp lấy số tháng này làm mốc so sánh
    const { data: next } = await admin.from('agency_monthly_reports').select('id').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(addMonths(period, 1))).maybeSingle()
    if (next) await refreshReport(admin, (next as any).id, actor)
  }

  if (action === 'metrics') {
    const p = parseMetricsBody(body)
    if (!p.ok) return fail(p.error)
    await saveMetrics(admin, { clientId: client.id, workspaceId: ws, period, values: p.values, actor })
    await logAgencyAction(admin, { actor, workspaceId: ws, clientId: client.id, kind: 'report_metrics', refId: period, data: { period } })
    await refreshSaved()
    return { status: 200, body: { ok: true } }
  }
  if (action === 'settings') {
    const p = parseSettingsBody(body)
    if (!p.ok) return fail(p.error)
    await saveSettings(admin, { clientId: client.id, workspaceId: ws, values: p.values, actor })
    const per = isPeriod(period) ? period : vnPeriodOf(new Date())
    for (const pp of [per, addMonths(per, -1)]) {
      const { data } = await admin.from('agency_monthly_reports').select('id').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(pp)).maybeSingle()
      if (data) await refreshReport(admin, (data as any).id, actor)
    }
    return { status: 200, body: { ok: true } }
  }
  if (action === 'refresh') {
    const { data } = await admin.from('agency_monthly_reports').select('id').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(period)).maybeSingle()
    if (!data) return fail('Chưa có báo cáo đã lưu cho tháng này.', 404)
    const row = await refreshReport(admin, (data as any).id, actor)
    return { status: 200, body: { ok: !!row } }
  }
  if (action === 'share' || action === 'share_rotate') {
    const { data } = await admin.from('agency_monthly_reports').select('id, status').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(period)).maybeSingle()
    if (!data || (data as any).status !== 'sent') return fail('Chỉ chia sẻ được báo cáo đã gửi cho khách.', 409)
    const share = await ensureShareLink(admin, (data as any).id, appUrl(), { rotate: action === 'share_rotate' })
    if (!share) return fail('Không tạo được link.', 500)
    return { status: 200, body: { ok: true, share } }
  }
  if (action === 'send') {
    // Chỉ nhân viên (route admin) gọi tới đây
    const { data } = await admin.from('agency_monthly_reports').select('id').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(period)).maybeSingle()
    if (!data) return fail('Hãy lưu bản nháp trước.', 404)
    const r = await sendReport(admin, (data as any).id, actor, { email: body?.email !== false })
    if (!r.ok) return fail(r.error, r.status)
    return { status: 200, body: { ...r } }
  }
  return fail('Hành động không hợp lệ.')
}
