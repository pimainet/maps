// Link xem báo cáo tháng không cần đăng nhập (nhân viên gửi qua Zalo). Chỉ đọc, noindex, token có hạn dùng.
import { notFound } from 'next/navigation'
import { ValueReportView } from '@/components/report/value-report-view'
import { isReportToken, shareIsLive } from '@/lib/report/input'
import { isValueReport, publicView } from '@/lib/report/value-report'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Báo cáo hằng tháng', robots: { index: false, follow: false }, referrer: 'no-referrer' as const }

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!isReportToken(token)) notFound()
  const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
  const { data } = await admin.from('agency_monthly_reports').select('summary, status, share_expires_at').eq('share_token', token).maybeSingle()
  if (!data || (data as any).status !== 'sent' || !isValueReport((data as any).summary)) notFound()
  if (!shareIsLive((data as any).share_expires_at)) {
    return (
      <main className="vr-public">
        <div className="vr"><section className="vr-block"><h1 className="vr-h" style={{ fontSize: 16, textTransform: 'none', letterSpacing: 0 }}>Link đã hết hạn</h1><p className="vr-note" style={{ textAlign: 'left' }}>Nhờ người gửi tạo lại link mới giúp anh/chị nhé.</p></section></div>
      </main>
    )
  }
  const report = publicView((data as any).summary)
  return (
    <main className="vr-public">
      <ValueReportView report={report} ctaButton={false} footer={<p className="vr-note">Số liệu lấy từ hồ sơ Google của cơ sở và dữ liệu hệ thống ghi nhận. Link này dành riêng cho anh/chị, vui lòng không đăng công khai.</p>} />
    </main>
  )
}
