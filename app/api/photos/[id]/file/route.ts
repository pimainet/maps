import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { isUuid } from '@/lib/autopost/secret'
import { photosLibraryOn } from '@/lib/features'
import { signedPhotoUrl } from '@/lib/photos/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** GET /api/photos/:id/file — đường dẫn tải có hạn (đăng tay). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!photosLibraryOn()) {
    return NextResponse.json({ error: 'Tính năng kho ảnh đang tắt.' }, { status: 404 })
  }
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const { id } = await ctx.params
    if (!isUuid(id)) return NextResponse.json({ error: 'Ảnh không hợp lệ.' }, { status: 400 })
    const { supabaseAdmin } = await import('@/lib/supabase/admin')
    const { data, error } = await supabaseAdmin
      .from('client_photos')
      .select('id, storage_bucket, storage_path, original_filename, workspace_id')
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Không tìm thấy ảnh.' }, { status: 404 })
    const url = await signedPhotoUrl(supabaseAdmin, data, 600)
    if (!url) return NextResponse.json({ error: 'Không tạo được đường dẫn tải.' }, { status: 500 })
    return NextResponse.json({ url, filename: data.original_filename || 'anh-maps.jpg' })
  } catch (error: any) {
    const m = typeof error?.message === 'string' ? error.message : ''
    if (m.includes('Unauthorized')) return NextResponse.json({ error: publicError(error) }, { status: 401 })
    if (m.includes('NoWorkspace')) return NextResponse.json({ error: publicError(error) }, { status: 409 })
    return NextResponse.json({ error: publicError(error) }, { status: 500 })
  }
}
