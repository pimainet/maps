'use client'

// Báo cáo giá trị hằng tháng của chủ quán (mọi gói trả phí). Khách chỉ thấy bản nhân viên ĐÃ gửi (gói Làm Hộ/Toàn Diện) hoặc bản tự động (Tự Động).
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ReportPanel } from '@/components/report/report-panel'

export default function MonthlyReportPage() {
  const { id } = useParams<{ id: string }>()
  const initial = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('period') || undefined : undefined
  return (
    <>
      <div style={{ maxWidth: 640, margin: '0 auto 12px' }}>
        <Link href={`/clients/${id}`} className="secondary-button">← Doanh nghiệp</Link>
      </div>
      <ReportPanel clientId={id} mode="owner" initialPeriod={initial} />
    </>
  )
}
