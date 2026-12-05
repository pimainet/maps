// Dữ liệu màn hình chủ quán. Quyền: thành viên bất kỳ của workspace (owner/admin/member) — kiểm tra qua
// getClientById (JWT người dùng + RLS) trước khi đọc bằng service role, và mọi truy vấn đều lọc client_id + workspace_id.
import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { isUuid } from '@/lib/autopost/secret'
import { getClientById } from '@/lib/db'
import { OWNER_VIEW_ENABLED } from '@/lib/features'
import { loadOwnerView } from '@/lib/owner/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET(req: Request) {
  if (!OWNER_VIEW_ENABLED) return NextResponse.json({ error: 'Tính năng này chưa mở.' }, { status: 404 })
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const clientId = new URL(req.url).searchParams.get('client_id')
    if (!isUuid(clientId)) return NextResponse.json({ error: 'Thiếu doanh nghiệp.' }, { status: 400 })
    const client = await getClientById(clientId as string, workspaceId)
    if (!client) return NextResponse.json({ error: 'Không tìm thấy doanh nghiệp này.' }, { status: 404 })
    const { supabaseAdmin } = await import('@/lib/supabase/admin')
    const data = await loadOwnerView(supabaseAdmin, client, workspaceId)
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error: any) {
    const m = typeof error?.message === 'string' ? error.message : ''
    if (m.includes('Unauthorized')) return NextResponse.json({ error: publicError(error) }, { status: 401 })
    if (m.includes('NoWorkspace')) return NextResponse.json({ error: publicError(error) }, { status: 409 })
    console.error('[owner] load failed:', m)
    return NextResponse.json({ error: publicError(error) }, { status: 500 })
  }
}
