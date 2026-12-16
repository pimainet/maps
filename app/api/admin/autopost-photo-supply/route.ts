// GET /api/admin/autopost-photo-supply — nhân viên (Super Admin) xem kho ảnh tự đăng của mọi cơ sở đang bật tự đăng:
// số ảnh dùng được, đủ cho bao nhiêu bài / bao nhiêu ngày, cơ sở nào sắp hết ảnh. Chỉ đọc, không gửi nhắc cho ai.
import { NextResponse } from 'next/server'
import { getCurrentUser, requireSuperAdmin } from '@/lib/auth'
import { publicError } from '@/lib/api-error'
import { AUTO_POST_ENABLED } from '@/lib/features'
import { PLAN_DAYS, PLAN_MIN_USABLE, supplyRows, type SupplyPhoto } from '@/lib/autopost/photo-supply'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!AUTO_POST_ENABLED) return NextResponse.json({ available: false })
  try {
    await requireSuperAdmin()
  } catch (e: any) {
    return NextResponse.json({ error: publicError(e) }, { status: 403 })
  }
  try {
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const { data: clients, error } = await admin
      .from('clients')
      .select('id, name, workspace_id, autopost_every_days')
      .eq('autopost_enabled', true)
      .order('name', { ascending: true })
      .limit(1000)
    if (error) throw error
    const ids = ((clients as any[]) || []).map((c) => c.id)
    const photos: SupplyPhoto[] = []
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50)
      for (let from = 0; ; from += 1000) {
        const { data, error: pErr } = await admin
          .from('client_photos')
          .select('id, client_id, status, storage_path, quality_score, last_posted_at, phash')
          .in('client_id', chunk)
          // Mọi trạng thái: ảnh đã đăng nhưng nay bị ẩn / lỗi vẫn chặn ảnh gần trùng trong 90 ngày, giống pick_next_post.
          .order('id', { ascending: true })
          .range(from, from + 999)
        if (pErr) throw pErr
        photos.push(...((data as SupplyPhoto[]) || []))
        if (!data || data.length < 1000) break
      }
    }
    // Ảnh đã đăng nhưng không còn 'ready' (ví dụ đã ẩn) vẫn chặn ảnh gần trùng trong 90 ngày, giống pick_next_post.
    const rows = supplyRows((clients as any[]) || [], photos, new Date())
    return NextResponse.json({
      available: true,
      thresholds: { min_usable: PLAN_MIN_USABLE, days: PLAN_DAYS, note: 'Mốc lập kế hoạch, không phải giới hạn của hệ thống.' },
      rows,
      totals: { shops: rows.length, empty: rows.filter((r) => r.level === 'empty').length, low: rows.filter((r) => r.level === 'low').length },
    })
  } catch (e: any) {
    return NextResponse.json({ error: publicError(e) }, { status: 500 })
  }
}
