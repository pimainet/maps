import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { autoPostFeatureOn, authorizedAutopost } from '@/lib/autopost/secret'
import { evaluateAutopostHealth, loadAutopostHealth } from '@/lib/autopost/health'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Tình trạng tự đăng bài (chỉ đọc). Bảo vệ bằng AUTOPOST_SECRET như các route Make gọi.
 * Dùng cho công cụ theo dõi bên ngoài hoặc một bước kiểm tra trong Make sau lượt 9:00. Không gửi cảnh báo.
 */
export async function GET(req: Request) {
  if (!autoPostFeatureOn()) return NextResponse.json({ error: 'Tính năng tự đăng bài đang tắt.' }, { status: 404 })
  if (!process.env.AUTOPOST_SECRET) return NextResponse.json({ error: 'Chưa đặt AUTOPOST_SECRET nên route này đang tắt.' }, { status: 503 })
  if (!authorizedAutopost(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { supabaseAdmin } = await import('@/lib/supabase/admin')
    const now = new Date()
    return NextResponse.json(evaluateAutopostHealth(await loadAutopostHealth(supabaseAdmin, now), now))
  } catch (error: any) {
    return NextResponse.json({ error: publicError(error) }, { status: 500 })
  }
}
