// Link xem báo cáo tháng không cần đăng nhập (/m/<token>), nhân viên gửi qua Zalo. Chỉ đọc; token ngẫu nhiên 32 ký tự, có hạn dùng, đổi được.
import { NextResponse } from 'next/server'
import { isReportToken, shareIsLive } from '@/lib/report/input'
import { isValueReport, publicView } from '@/lib/report/value-report'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token')
  if (!isReportToken(token)) return NextResponse.json({ error: 'Link không hợp lệ.' }, { status: 400, headers: noStore })
  try {
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const { data, error } = await admin.from('agency_monthly_reports').select('summary, status, share_expires_at').eq('share_token', token).maybeSingle()
    if (error || !data || (data as any).status !== 'sent' || !isValueReport((data as any).summary)) return NextResponse.json({ error: 'Link không còn dùng được.' }, { status: 404, headers: noStore })
    if (!shareIsLive((data as any).share_expires_at)) return NextResponse.json({ error: 'Link đã hết hạn. Nhờ người gửi tạo link mới giúp anh/chị nhé.' }, { status: 410, headers: noStore })
    return NextResponse.json({ report: publicView((data as any).summary) }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'Không mở được link.' }, { status: 500, headers: noStore })
  }
}
