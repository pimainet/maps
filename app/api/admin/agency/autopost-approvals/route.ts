// GET /api/admin/agency/autopost-approvals — nhân viên xem bài gói chủ tự duyệt: đang chờ chủ duyệt (đã gửi link / đã nhắc)
// và bài bị bỏ lượt vì quá giờ đăng mà chưa duyệt (7 ngày qua). Chỉ Super Admin.
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { agencyError, loadOwnerApprovals, staffGuard } from '@/lib/agency/server'
import { AUTO_POST_ENABLED } from '@/lib/features'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await staffGuard()
  if ('res' in g) return g.res
  if (!AUTO_POST_ENABLED) return NextResponse.json({ available: false })
  try {
    return NextResponse.json(await loadOwnerApprovals(supabaseAdmin))
  } catch (e: any) {
    return agencyError(e)
  }
}
