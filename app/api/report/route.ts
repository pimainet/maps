// Báo cáo giá trị hằng tháng cho CHỦ QUÁN (thành viên workspace). Quyền: getClientById (JWT người dùng + RLS) trước khi đọc bằng service role.
//  GET  ?client_id=<uuid>[&period=YYYY-MM]  -> báo cáo đã gửi (hoặc bản xem ngay đến hôm nay nếu gói không do nhân viên duyệt)
//  POST { client_id, action: 'metrics'|'settings'|'refresh'|'share'|'share_rotate', period, ... }
import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { getCurrentUser, requireActiveWorkspaceId } from '@/lib/auth'
import { isUuid } from '@/lib/autopost/secret'
import { getClientById } from '@/lib/db'
import { loadReportPayload, handleReportAction } from '@/lib/report/payload'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const OWNER_ACTIONS = new Set(['metrics', 'settings', 'refresh', 'share', 'share_rotate'])

async function resolve(clientId: unknown) {
  const workspaceId = await requireActiveWorkspaceId()
  if (!isUuid(clientId)) return { error: NextResponse.json({ error: 'Thiếu doanh nghiệp.' }, { status: 400 }) }
  const c = await getClientById(clientId as string, workspaceId)
  if (!c) return { error: NextResponse.json({ error: 'Không tìm thấy doanh nghiệp này.' }, { status: 404 }) }
  const { supabaseAdmin } = await import('@/lib/supabase/admin')
  return { admin: supabaseAdmin, client: { id: c.id as string, name: c.name as string, industry: (c.industry ?? null) as string | null, workspace_id: workspaceId } }
}

function fail(error: any) {
  const m = typeof error?.message === 'string' ? error.message : ''
  if (m.includes('Unauthorized')) return NextResponse.json({ error: publicError(error) }, { status: 401 })
  if (m.includes('NoWorkspace')) return NextResponse.json({ error: publicError(error) }, { status: 409 })
  console.error('[report] failed:', m)
  return NextResponse.json({ error: publicError(error) }, { status: 500 })
}

export async function GET(req: Request) {
  try {
    const u = new URL(req.url)
    const r = await resolve(u.searchParams.get('client_id'))
    if ('error' in r) return r.error
    const data = await loadReportPayload({ admin: r.admin, client: r.client, staff: false }, u.searchParams.get('period'))
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    return fail(e)
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null)
    if (!OWNER_ACTIONS.has(body?.action)) return NextResponse.json({ error: 'Hành động không hợp lệ.' }, { status: 400 })
    const r = await resolve(body?.client_id)
    if ('error' in r) return r.error
    const u = await getCurrentUser()
    const out = await handleReportAction({ admin: r.admin, client: r.client, staff: false, actor: u?.id ?? null }, body)
    return NextResponse.json(out.body, { status: out.status })
  } catch (e) {
    return fail(e)
  }
}
