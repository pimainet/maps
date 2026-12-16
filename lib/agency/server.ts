// Gói Làm hộ — phía server (service role): kiểm quyền nhân viên, nạp hàng đợi công việc, báo cáo tháng, nhật ký.
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { getCurrentUser, requireSuperAdmin } from '@/lib/auth'
import { effectivePlansFor } from '@/lib/billing/server'
import { ENTITLEMENTS, isStaffManaged } from '@/lib/billing/plans'
import { AUTO_POST_ENABLED, DONE_FOR_YOU_ENABLED, RANK_GRID_ENABLED, REVIEW_INBOX_ENABLED } from '@/lib/features'
import { appUrl, sendEmail } from '@/lib/notifications'
import { periodMonthDate, addMonths, upcomingReportPeriod, vnPeriodOf } from './report'
import { buildValueReportEmail } from './emails'
import { nextRunSummary, ownerApprovalRows, SKIP_REASON } from '@/lib/autopost/approval-schedule'
import { buildValueReportForClient, ensureShareLink, loadClient } from '@/lib/report/server'
import { isValueReport, reportHasContent, type ValueReport } from '@/lib/report/value-report'

// ── Cổng vào của các API nhân viên ─────────────────────────────────────────
export type Staff = { id: string | null; email?: string }

/** Tắt cờ -> 404. Không phải Super Admin -> 403. Trả Staff khi hợp lệ. */
export async function staffGuard(): Promise<{ staff: Staff } | { res: NextResponse }> {
  if (!DONE_FOR_YOU_ENABLED) return { res: NextResponse.json({ error: 'Gói Làm hộ đang tắt (NEXT_PUBLIC_DONE_FOR_YOU_ENABLED).' }, { status: 404 }) }
  try {
    await requireSuperAdmin()
  } catch (e: any) {
    return { res: NextResponse.json({ error: publicError(e) }, { status: 403 }) }
  }
  const u = await getCurrentUser()
  return { staff: { id: u?.id ?? null, email: u?.email } }
}

export function agencyError(error: any): NextResponse {
  const m = typeof error?.message === 'string' ? error.message : ''
  // Bảng chưa có = chưa chạy migration 032
  if (error?.code === '42P01' || (/consultation_requests|agency_monthly_reports|agency_actions/.test(m) && /does not exist|schema cache/.test(m))) {
    return NextResponse.json({ error: 'Chưa chạy migration 032_done_for_you.sql.', code: 'migration_missing' }, { status: 503 })
  }
  if (m.includes('Unauthorized') || m.includes('Forbidden')) return NextResponse.json({ error: publicError(error) }, { status: 403 })
  return NextResponse.json({ error: publicError(error) }, { status: 500 })
}

export async function logAgencyAction(
  admin: SupabaseClient,
  a: { actor: string | null; workspaceId?: string | null; clientId?: string | null; kind: string; refId?: string | null; data?: unknown },
): Promise<void> {
  const { error } = await admin.from('agency_actions').insert({
    actor: a.actor,
    workspace_id: a.workspaceId ?? null,
    client_id: a.clientId ?? null,
    kind: a.kind,
    ref_id: a.refId ?? null,
    data: a.data ?? null,
  })
  if (error) console.error('agency_actions insert failed:', error.message) // nhật ký lỗi không được chặn thao tác chính
}

/** Workspace nào đang ở gói do nhân viên làm hộ (Làm Hộ hoặc Toàn Diện) (theo gói HIỆU LỰC: hết hạn quá ân hạn thì không còn). */
export async function doneForYouWorkspaces(admin: SupabaseClient): Promise<{ id: string; name: string; periodEnd: string | null }[]> {
  const { data: ws, error } = await admin.from('workspaces').select('id, name').in('plan', ['done_for_you', 'full']).limit(500)
  if (error) throw error
  const ids = (ws || []).map((w: any) => w.id as string)
  if (!ids.length) return []
  const plans = await effectivePlansFor(ids)
  const { data: subs } = await admin.from('subscriptions').select('workspace_id, current_period_end').eq('status', 'active').in('workspace_id', ids)
  const end = new Map<string, string>((subs || []).map((s: any) => [s.workspace_id, s.current_period_end]))
  return (ws || [])
    .filter((w: any) => isStaffManaged(plans.get(w.id)))
    .map((w: any) => ({ id: w.id, name: w.name, periodEnd: end.get(w.id) ?? null }))
}

/** true nếu workspace đang ở gói Làm hộ hiệu lực (route nhân viên chỉ thao tác trên khách Làm hộ). */
export async function isDoneForYouWorkspace(workspaceId: string): Promise<boolean> {
  const m = await effectivePlansFor([workspaceId])
  return isStaffManaged(m.get(workspaceId))
}

// ── Báo cáo giá trị hằng tháng (SML-23) ────────────────────────────────────
// Dựng báo cáo: lib/report/server.ts (đọc DB, không tốn API trả phí). Ở đây: lưu nháp/công bố, email, link chia sẻ, cron.

/** Workspace có quyền báo cáo tháng (gói hiệu lực có `monthlyReport`: cả 3 gói trả phí). */
export async function isReportWorkspace(workspaceId: string): Promise<boolean> {
  const m = await effectivePlansFor([workspaceId])
  return ENTITLEMENTS[m.get(workspaceId) ?? 'free'].monthlyReport
}

/** Gom số liệu của 1 khách trong 1 tháng (giờ VN) rồi dựng báo cáo giá trị. */
export async function buildReportForClient(admin: SupabaseClient, clientId: string, period: string, now = new Date()): Promise<{ report: ValueReport; workspaceId: string } | null> {
  const client = await loadClient(admin, clientId)
  if (!client) return null
  return { report: await buildValueReportForClient(admin, client, period, now), workspaceId: client.workspace_id }
}

export type ReportRow = { id: string; client_id: string; workspace_id: string; period_month: string; status: 'draft' | 'sent'; summary: ValueReport; generated_at: string; sent_at: string | null }
const REPORT_COLS = 'id, client_id, workspace_id, period_month, status, summary, generated_at, sent_at'

/** Tạo/ghi đè bản NHÁP. Báo cáo đã gửi khách thì không ghi đè (trả null) — muốn cập nhật bản đã gửi dùng refreshReport. */
export async function generateReport(admin: SupabaseClient, clientId: string, period: string, actor: string | null, now = new Date()): Promise<{ row: ReportRow | null; reason?: 'already_sent' | 'no_client' }> {
  const built = await buildReportForClient(admin, clientId, period, now)
  if (!built) return { row: null, reason: 'no_client' }
  const month = periodMonthDate(period)
  const { data: existing } = await admin.from('agency_monthly_reports').select('id, status').eq('client_id', clientId).eq('period_month', month).maybeSingle()
  if (existing && (existing as any).status === 'sent') return { row: null, reason: 'already_sent' }
  const payload = { workspace_id: built.workspaceId, client_id: clientId, period_month: month, status: 'draft', summary: built.report, generated_by: actor, generated_at: now.toISOString() }
  const q = existing
    ? admin.from('agency_monthly_reports').update(payload).eq('id', (existing as any).id).eq('status', 'draft')
    : admin.from('agency_monthly_reports').insert(payload)
  const { data, error } = await q.select(REPORT_COLS).maybeSingle()
  if (error) throw error
  return { row: (data as ReportRow) ?? null, reason: data ? undefined : 'already_sent' }
}

/** Dựng lại nội dung báo cáo (kể cả bản ĐÃ GỬI) với số liệu mới nhập; giữ nguyên trạng thái và link chia sẻ. */
export async function refreshReport(admin: SupabaseClient, reportId: string, actor: string | null, now = new Date()): Promise<ReportRow | null> {
  const { data: row } = await admin.from('agency_monthly_reports').select('id, client_id, period_month').eq('id', reportId).maybeSingle()
  if (!row) return null
  const period = String((row as any).period_month).slice(0, 7)
  const built = await buildReportForClient(admin, (row as any).client_id, period, now)
  if (!built) return null
  const { data, error } = await admin.from('agency_monthly_reports').update({ summary: built.report, generated_by: actor, generated_at: now.toISOString() }).eq('id', reportId).select(REPORT_COLS).maybeSingle()
  if (error) throw error
  await logAgencyAction(admin, { actor, workspaceId: built.workspaceId, clientId: (row as any).client_id, kind: 'report_refresh', refId: reportId, data: { period } })
  return (data as ReportRow) ?? null
}

export type SendReportResult = { ok: true; emailed: number; recipients: number; emailSkipped: boolean; shareUrl: string | null } | { ok: false; error: string; status: number }

/** Công bố báo cáo cho khách (hiện ở trang báo cáo), tạo link chia sẻ và gửi email cho owner/admin của workspace. Email lỗi không chặn việc công bố. */
export async function sendReport(admin: SupabaseClient, reportId: string, actor: string | null, opts: { email: boolean } = { email: true }): Promise<SendReportResult> {
  const { data: row } = await admin.from('agency_monthly_reports').select('id, client_id, workspace_id, period_month, status, summary').eq('id', reportId).maybeSingle()
  if (!row) return { ok: false, error: 'Không tìm thấy báo cáo.', status: 404 }
  const r = row as any
  if (r.status === 'sent') return { ok: false, error: 'Báo cáo này đã gửi cho khách.', status: 409 }
  if (!(await isReportWorkspace(r.workspace_id))) return { ok: false, error: 'Khách không còn ở gói có báo cáo tháng.', status: 409 }
  if (!isValueReport(r.summary)) return { ok: false, error: 'Bản nháp cũ (định dạng trước SML-23). Hãy bấm "Tạo lại bản nháp" rồi gửi.', status: 409 }

  const { data: upd, error } = await admin
    .from('agency_monthly_reports')
    .update({ status: 'sent', sent_at: new Date().toISOString(), sent_by: actor })
    .eq('id', r.id)
    .eq('status', 'draft')
    .select('id')
  if (error) throw error
  if (!upd || upd.length === 0) return { ok: false, error: 'Báo cáo vừa được gửi ở nơi khác.', status: 409 }

  let shareUrl: string | null = null
  try {
    shareUrl = (await ensureShareLink(admin, r.id, appUrl()))?.url ?? null
  } catch (e: any) {
    console.error('report share link failed:', e?.message) // chưa chạy migration 039: vẫn công bố trong app
  }
  const appLink = `${appUrl()}/clients/${r.client_id}/monthly-report?period=${String(r.period_month).slice(0, 7)}`

  let recipients: string[] = []
  if (opts.email) {
    const { data } = await admin.rpc('billing_recipients', { p_ws: r.workspace_id })
    recipients = [...new Set(((data as any[]) || []).map((x) => x.email).filter(Boolean))]
  }
  const mail = buildValueReportEmail(r.summary as ValueReport, shareUrl ?? appLink)
  let emailed = 0
  let emailSkipped = false
  const sentTo: string[] = []
  for (const to of recipients) {
    const res = await sendEmail({ to, ...mail })
    if (res.ok) {
      emailed++
      sentTo.push(to)
    } else if (res.skipped) {
      emailSkipped = true
      break
    } else console.error('monthly report email failed:', res.error)
  }
  if (sentTo.length) await admin.from('agency_monthly_reports').update({ sent_to: sentTo }).eq('id', r.id)
  await logAgencyAction(admin, { actor, workspaceId: r.workspace_id, clientId: r.client_id, kind: 'report_send', refId: r.id, data: { emailed, recipients: recipients.length, emailSkipped } })
  return { ok: true, emailed, recipients: recipients.length, emailSkipped, shareUrl }
}

/** Workspace đang ở gói trả phí còn hiệu lực (đủ điều kiện nhận báo cáo tháng). */
export async function paidWorkspaceIds(admin: SupabaseClient): Promise<{ ids: string[]; managed: Set<string> }> {
  const { data: ws, error } = await admin.from('workspaces').select('id').in('plan', ['basic', 'done_for_you', 'full']).limit(1000)
  if (error) throw error
  const ids = (ws || []).map((w: any) => w.id as string)
  if (!ids.length) return { ids: [], managed: new Set() }
  const plans = await effectivePlansFor(ids)
  const paid = ids.filter((id) => ENTITLEMENTS[plans.get(id) ?? 'free'].monthlyReport)
  return { ids: paid, managed: new Set(paid.filter((id) => isStaffManaged(plans.get(id)))) }
}

/**
 * Cron hằng tháng (ngày 1–7 giờ VN): tạo báo cáo tháng vừa qua cho mọi khách gói trả phí chưa có.
 *  - Gói Làm Hộ / Toàn Diện (khi công cụ nhân viên bật): để BẢN NHÁP, nhân viên xem rồi gửi.
 *  - Còn lại (Tự Động, hoặc công cụ nhân viên tắt): tự công bố + gửi email, nhưng CHỈ khi có ít nhất 1 khối số liệu (không gửi báo cáo rỗng).
 * Chỉ đọc DB (không gọi API trả phí / AI) nên không tốn chi phí biên.
 */
export async function runMonthlyReportCron(admin: SupabaseClient, now: Date, deadlineMs: number): Promise<{ period: string; clients: number; drafted: number; published: number; skippedEmpty: number; errors: string[] }> {
  const period = addMonths(vnPeriodOf(now), -1)
  const { ids, managed } = await paidWorkspaceIds(admin)
  const out = { period, clients: 0, drafted: 0, published: 0, skippedEmpty: 0, errors: [] as string[] }
  if (!ids.length) return out
  const { data: clients } = await admin.from('clients').select('id, workspace_id').in('workspace_id', ids).limit(500)
  const cl = (clients || []) as { id: string; workspace_id: string }[]
  out.clients = cl.length
  const { data: have } = cl.length ? await admin.from('agency_monthly_reports').select('client_id').in('client_id', cl.map((c) => c.id)).eq('period_month', periodMonthDate(period)) : { data: [] as any[] }
  const done = new Set((have || []).map((r: any) => r.client_id))
  for (const c of cl) {
    if (done.has(c.id)) continue
    if (Date.now() > deadlineMs) break
    try {
      const staffReviews = DONE_FOR_YOU_ENABLED && managed.has(c.workspace_id)
      const built = await buildReportForClient(admin, c.id, period, now)
      if (!built) continue
      if (!staffReviews && !reportHasContent(built.report)) { out.skippedEmpty++; continue }
      const r = await generateReport(admin, c.id, period, null, now)
      if (!r.row) continue
      if (staffReviews) out.drafted++
      else {
        const s = await sendReport(admin, r.row.id, null)
        if (s.ok) out.published++
        else if (out.errors.length < 5) out.errors.push(`${c.id}: ${s.error}`)
      }
    } catch (e: any) {
      if (out.errors.length < 5) out.errors.push(`${c.id}: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
  return out
}

// ── Hàng đợi công việc ──────────────────────────────────────────────────────
export type QueueClient = {
  client_id: string
  name: string
  autopost_enabled: boolean
  has_location: boolean
  posts: { pending: any[]; waiting: number; published_30d: number; last_posted_at: string | null }
  reviews: { pending: any[]; counts: { to_approve: number; to_draft: number; to_post: number; urgent: number }; make_ready: boolean }
  tasks: { pending: any[]; open: number; overdue: number }
  report: { period: string; due_date: string; closing: boolean; id: string | null; status: 'none' | 'draft' | 'sent'; sent_at: string | null }
}
export type QueueWorkspace = { workspace_id: string; name: string; period_end: string | null; clients: QueueClient[] }
export type NextRun = ReturnType<typeof nextRunSummary>

const PER_CLIENT_LIMIT = 15
const vnToday = (now: Date) => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)

export function emptyQueueTotals() {
  return { posts: 0, reviews: 0, urgentReviews: 0, tasks: 0, tasksOverdue: 0, reportsDue: 0 }
}

export async function loadQueue(admin: SupabaseClient, now = new Date()): Promise<{ workspaces: QueueWorkspace[]; totals: ReturnType<typeof emptyQueueTotals>; flags: Record<string, boolean>; next_run?: NextRun | null }> {
  const flags = { autopost: AUTO_POST_ENABLED, reviews: REVIEW_INBOX_ENABLED, rank: RANK_GRID_ENABLED }
  const totals = emptyQueueTotals()
  const wss = await doneForYouWorkspaces(admin)
  if (!wss.length) return { workspaces: [], totals, flags }
  const wsIds = wss.map((w) => w.id)
  const { data: clients, error } = await admin
    .from('clients')
    .select('id, name, workspace_id, autopost_enabled, gbp_location_resource')
    .in('workspace_id', wsIds)
    .order('name', { ascending: true })
    .limit(500)
  if (error) throw error
  const cl = (clients || []) as any[]
  const ids = cl.map((c) => c.id as string)
  if (!ids.length) return { workspaces: wss.map((w) => ({ workspace_id: w.id, name: w.name, period_end: w.periodEnd, clients: [] })), totals, flags }

  const today = vnToday(now)
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  const { period, dueDate, closing } = upcomingReportPeriod(now)

  const safe = async <T,>(p: PromiseLike<{ data: T | null; error: any }>, fallback: T): Promise<T> => {
    const r = await p
    if (r.error) {
      if (r.error.code === '42P01' || r.error.code === '42703') return fallback // bảng/cột chưa có (migration chưa chạy)
      throw r.error
    }
    return (r.data ?? fallback) as T
  }

  const [queueRows, waitingRows, logs, reviews, tasks, reports, slotRows] = await Promise.all([
    AUTO_POST_ENABLED
      ? safe<any[]>(admin.from('autopost_queue').select('id, client_id, photo_id, caption, topic, status, created_at').in('client_id', ids).eq('status', 'needs_review').order('created_at', { ascending: true }).limit(300), [])
      : Promise.resolve([] as any[]),
    AUTO_POST_ENABLED
      ? safe<any[]>(admin.from('autopost_queue').select('client_id').in('client_id', ids).eq('status', 'captioned').limit(500), [])
      : Promise.resolve([] as any[]),
    AUTO_POST_ENABLED
      ? safe<any[]>(admin.from('autopost_log').select('client_id, created_at').in('client_id', ids).eq('success', true).gte('created_at', since30).limit(2000), [])
      : Promise.resolve([] as any[]),
    REVIEW_INBOX_ENABLED
      ? safe<any[]>(
          admin
            .from('client_reviews')
            .select('id, client_id, author_name, rating, review_text, reviewed_at, urgency, ai_summary, draft_reply, draft_warnings, final_reply, status, post_error, gbp_review_name')
            .in('client_id', ids)
            .in('status', ['new', 'drafted', 'approved', 'failed'])
            .order('reviewed_at', { ascending: false, nullsFirst: false })
            .limit(1500),
          [],
        )
      : Promise.resolve([] as any[]),
    safe<any[]>(admin.from('tasks').select('id, client_id, title, description, task_type, priority, due_date, status').in('client_id', ids).eq('status', 'pending').order('due_date', { ascending: true, nullsFirst: false }).limit(1500), []),
    safe<any[]>(admin.from('agency_monthly_reports').select('id, client_id, status, sent_at').in('client_id', ids).eq('period_month', periodMonthDate(period)), []),
    // Việc 3 (044): bài của lượt 9:00 kế tiếp. Chưa có migration 044 thì cột slot_at chưa có -> danh sách rỗng, phần còn lại không đổi.
    AUTO_POST_ENABLED
      ? safe<any[]>(admin.from('autopost_queue').select('id, client_id, status, slot_at').in('client_id', ids).in('status', ['needs_review', 'captioned']).not('slot_at', 'is', null).limit(500), [])
      : Promise.resolve([] as any[]),
  ])

  // Ảnh xem trước cho bài chờ duyệt (link ký 1 giờ)
  const photoIds = [...new Set(queueRows.map((q) => q.photo_id).filter(Boolean))]
  const photos = new Map<string, any>()
  if (photoIds.length) {
    const rows = await safe<any[]>(admin.from('client_photos').select('id, storage_bucket, storage_path, ai_description').in('id', photoIds), [])
    for (const p of rows) photos.set(p.id, p)
  }
  const signed = new Map<string, string>()
  await Promise.all(
    [...photos.values()].map(async (p) => {
      if (!p.storage_path) return
      const { data } = await admin.storage.from(p.storage_bucket || 'client-photos').createSignedUrl(p.storage_path, 3600)
      if (data?.signedUrl) signed.set(p.id, data.signedUrl)
    }),
  )

  const by = <T extends { client_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>()
    for (const r of rows) (m.get(r.client_id) || m.set(r.client_id, []).get(r.client_id)!).push(r)
    return m
  }
  const qBy = by(queueRows), wBy = by(waitingRows), lBy = by(logs), rBy = by(reviews), tBy = by(tasks), repBy = by(reports)
  const rank = (u: string) => (u === 'high' ? 0 : u === 'normal' ? 1 : 2)

  const out: QueueWorkspace[] = wss.map((w) => ({
    workspace_id: w.id,
    name: w.name,
    period_end: w.periodEnd,
    clients: cl
      .filter((c) => c.workspace_id === w.id)
      .map((c): QueueClient => {
        const q = (qBy.get(c.id) || []).map((x) => ({ queue_id: x.id, caption: x.caption, topic: x.topic, created_at: x.created_at, photo_url: signed.get(x.photo_id) ?? null, photo_note: photos.get(x.photo_id)?.ai_description ?? null }))
        const rv = (rBy.get(c.id) || []).slice()
        const makeReady = typeof c.gbp_location_resource === 'string' && /^accounts\/[^/]+\/locations\/[^/]+$/.test(c.gbp_location_resource)
        // Việc của nhân viên: new (cần soạn), drafted (cần duyệt), failed (đăng lỗi); approved chỉ khi chưa nối Make (cần dán tay)
        const reviewTodo = rv.filter((x) => x.status !== 'approved' || !makeReady || !x.gbp_review_name).sort((a, b) => rank(a.urgency) - rank(b.urgency) || a.rating - b.rating)
        const counts = {
          to_approve: rv.filter((x) => x.status === 'drafted').length,
          to_draft: rv.filter((x) => x.status === 'new').length,
          to_post: rv.filter((x) => x.status === 'approved' || x.status === 'failed').length,
          urgent: rv.filter((x) => x.urgency === 'high').length,
        }
        const tk = (tBy.get(c.id) || [])
        const overdue = tk.filter((x) => x.due_date && x.due_date < today).length
        const rep = (repBy.get(c.id) || [])[0]
        const logsC = lBy.get(c.id) || []
        totals.posts += q.length
        totals.reviews += counts.to_approve + counts.to_draft
        totals.urgentReviews += rv.filter((x) => x.urgency === 'high' && (x.status === 'drafted' || x.status === 'new')).length
        totals.tasks += tk.length
        totals.tasksOverdue += overdue
        if (closing && (!rep || rep.status !== 'sent')) totals.reportsDue += 1
        return {
          client_id: c.id,
          name: c.name,
          autopost_enabled: !!c.autopost_enabled,
          has_location: makeReady,
          posts: { pending: q, waiting: (wBy.get(c.id) || []).length, published_30d: logsC.length, last_posted_at: logsC.map((l) => l.created_at).sort().pop() ?? null },
          reviews: { pending: reviewTodo.slice(0, PER_CLIENT_LIMIT), counts, make_ready: makeReady },
          tasks: { pending: tk.slice(0, PER_CLIENT_LIMIT), open: tk.length, overdue },
          report: { period, due_date: dueDate, closing, id: rep?.id ?? null, status: rep ? (rep.status as 'draft' | 'sent') : 'none', sent_at: rep?.sent_at ?? null },
        }
      }),
  }))
  return { workspaces: out, totals, flags, next_run: AUTO_POST_ENABLED ? nextRunSummary(slotRows, now) : null }
}

/**
 * Bài gói chủ tự duyệt (link /p/<token>) cho nhân viên theo dõi: bài đang chờ chủ duyệt (đã gửi link / đã nhắc chưa)
 * và bài bị bỏ lượt trong 7 ngày qua. Chưa có migration 044 -> available = false.
 */
export async function loadOwnerApprovals(admin: SupabaseClient, now = new Date()) {
  const since7 = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  const [pending, skipped] = await Promise.all([
    admin
      .from('autopost_queue')
      .select('id, client_id, status, slot_at, approval_link_sent_at, approval_reminded_at, skipped_at, created_at')
      .eq('approver', 'owner')
      .eq('status', 'needs_review')
      .not('slot_at', 'is', null)
      .order('slot_at', { ascending: true })
      .limit(300),
    admin
      .from('autopost_queue')
      .select('id, client_id, status, slot_at, approval_link_sent_at, approval_reminded_at, skipped_at, created_at')
      .eq('last_error', SKIP_REASON)
      .gte('skipped_at', since7)
      .order('skipped_at', { ascending: false })
      .limit(300),
  ])
  for (const r of [pending, skipped]) {
    if (r.error) {
      if (r.error.code === '42703' || r.error.code === '42P01') return { available: false as const }
      throw r.error
    }
  }
  const rows = [...((pending.data as any[]) || []), ...((skipped.data as any[]) || [])]
  const clientIds = [...new Set(rows.map((r) => r.client_id))]
  const names = new Map<string, string>()
  if (clientIds.length) {
    const { data, error } = await admin.from('clients').select('id, name').in('id', clientIds)
    if (error) throw error
    for (const c of (data as any[]) || []) names.set(c.id, c.name)
  }
  return { available: true as const, ...ownerApprovalRows((pending.data as any[]) || [], (skipped.data as any[]) || [], names, now) }
}
