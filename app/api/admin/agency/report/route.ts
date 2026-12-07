// Báo cáo tháng của khách gói Làm hộ (chỉ Super Admin).
//  GET  ?client_id=<uuid>&period=YYYY-MM  -> bản đã lưu (nháp/đã gửi) hoặc bản xem trước dựng ngay (chưa lưu) + số liệu nhập tay + link chia sẻ
//  POST { client_id, period, action: 'generate' }                    -> tạo/ghi đè bản NHÁP (bản đã gửi thì không đè)
//  POST { client_id, period, action: 'send', email?: boolean }        -> công bố cho khách + link chia sẻ + gửi email owner/admin của workspace
//  POST { client_id, period, action: 'metrics'|'settings'|'refresh'|'share'|'share_rotate', ... } -> xem lib/report/payload.ts
import { NextResponse } from 'next/server'
import { supabaseAdmin as admin } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/autopost/secret'
import { agencyError, generateReport, isReportWorkspace, logAgencyAction, staffGuard } from '@/lib/agency/server'
import { isPeriod, upcomingReportPeriod } from '@/lib/agency/report'
import { loadClient } from '@/lib/report/server'
import { handleReportAction, loadReportPayload } from '@/lib/report/payload'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const err = (error: string, status: number, code?: string) => NextResponse.json({ error, code }, { status })

export async function GET(req: Request) {
  const g = await staffGuard()
  if ('res' in g) return g.res
  try {
    const u = new URL(req.url)
    const clientId = u.searchParams.get('client_id')
    if (!isUuid(clientId)) return err('Thiếu doanh nghiệp.', 400)
    const period = u.searchParams.get('period') || upcomingReportPeriod(new Date()).period
    if (!isPeriod(period)) return err('Kỳ báo cáo không hợp lệ (YYYY-MM).', 400)
    const client = await loadClient(admin, clientId as string)
    if (!client) return err('Không tìm thấy doanh nghiệp.', 404)
    if (!(await isReportWorkspace(client.workspace_id))) return err('Khách này chưa dùng gói có báo cáo tháng.', 409, 'no_report_plan')
    return NextResponse.json(await loadReportPayload({ admin, client, staff: true }, period))
  } catch (e: any) {
    return agencyError(e)
  }
}

export async function POST(req: Request) {
  const g = await staffGuard()
  if ('res' in g) return g.res
  const actor = g.staff.id
  try {
    const body = await req.json().catch(() => null)
    if (body?.action === 'generate') {
      if (!isUuid(body?.client_id) || !isPeriod(body?.period)) return err('Thiếu doanh nghiệp hoặc kỳ báo cáo.', 400)
      const client = await loadClient(admin, body.client_id)
      if (!client) return err('Không tìm thấy doanh nghiệp.', 404)
      if (!(await isReportWorkspace(client.workspace_id))) return err('Khách này chưa dùng gói có báo cáo tháng.', 409, 'no_report_plan')
      const r = await generateReport(admin, body.client_id, body.period, actor)
      if (r.reason === 'already_sent') return err('Báo cáo kỳ này đã gửi cho khách. Dùng "Cập nhật số liệu" để dựng lại nội dung.', 409, 'already_sent')
      if (!r.row) return err('Không tạo được báo cáo.', 404)
      await logAgencyAction(admin, { actor, workspaceId: r.row.workspace_id, clientId: r.row.client_id, kind: 'report_generate', refId: r.row.id, data: { period: body.period } })
      return NextResponse.json({ ok: true, report: r.row })
    }
    if (['send', 'metrics', 'settings', 'refresh', 'share', 'share_rotate'].includes(body?.action)) {
      if (!isUuid(body?.client_id)) return err('Thiếu doanh nghiệp.', 400)
      const client = await loadClient(admin, body.client_id)
      if (!client) return err('Không tìm thấy doanh nghiệp.', 404)
      const out = await handleReportAction({ admin, client, staff: true, actor }, body)
      return NextResponse.json(out.body, { status: out.status })
    }
    return err('Hành động không hợp lệ.', 400)
  } catch (e: any) {
    return agencyError(e)
  }
}
