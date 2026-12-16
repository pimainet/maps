// GET /api/autopost/approval-link?client_id=... — nhân viên/chủ tài khoản đã đăng nhập lấy link duyệt /p/<token>
// cho các bài tự đăng đang chờ duyệt (needs_review) của một cơ sở, để gửi qua Zalo.
import { NextResponse } from 'next/server'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { getClientById } from '@/lib/db'
import { isUuid } from '@/lib/autopost/secret'
import { AUTO_POST_ENABLED } from '@/lib/features'
import { approvalLinksAvailable, approvalPath, createApprovalToken } from '@/lib/autopost/approval-token'
import { publicError } from '@/lib/api-error'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  if (!AUTO_POST_ENABLED) return NextResponse.json({ error: 'Tính năng tự đăng bài đang tắt.' }, { status: 404 })
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const clientId = new URL(req.url).searchParams.get('client_id')
    if (!isUuid(clientId)) return NextResponse.json({ error: 'Thiếu doanh nghiệp.' }, { status: 400 })
    const client = await getClientById(clientId, workspaceId)
    if (!client) return NextResponse.json({ error: 'Không tìm thấy doanh nghiệp này.' }, { status: 404 })
    if (!approvalLinksAvailable()) return NextResponse.json({ error: 'Chưa đặt AUTOPOST_SECRET nên chưa tạo được link duyệt.' }, { status: 503 })
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const { data, error } = await admin
      .from('autopost_queue')
      .select('id, caption, created_at')
      .eq('client_id', clientId)
      .eq('workspace_id', workspaceId)
      .eq('status', 'needs_review')
      .order('created_at', { ascending: true })
      .limit(20)
    if (error) throw error
    const origin = (process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, '')
    const items = (data || []).map((q: any) => {
      const token = createApprovalToken(q.id, clientId)
      const path = token ? approvalPath(token) : null
      return {
        queue_id: q.id,
        caption: q.caption,
        created_at: q.created_at,
        path,
        url: path ? `${origin}${path}` : null,
        zalo_message: path
          ? `Chào anh/chị. Bài đăng Google Maps cho ${client.name || 'cơ sở'} đã được soạn sẵn. Anh/chị mở link, xem qua và duyệt giúp nhé: ${origin}${path}`
          : null,
      }
    })
    return NextResponse.json({ items })
  } catch (error: any) {
    const m = typeof error?.message === 'string' ? error.message : ''
    if (m.includes('Unauthorized')) return NextResponse.json({ error: publicError(error) }, { status: 401 })
    return NextResponse.json({ error: publicError(error, 'Không tạo được link duyệt.') }, { status: 500 })
  }
}
