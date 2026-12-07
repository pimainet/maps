'use client'

// Nhân viên xem lại / nhập số liệu / tạo nháp / gửi báo cáo tháng cho 1 khách (Tự Động, Làm Hộ, Toàn Diện).
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Card } from '@/components/dashboard/shared'
import { ReportPanel } from '@/components/report/report-panel'

function Inner() {
  const sp = useSearchParams()
  const clientId = sp.get('client_id') || ''
  if (!clientId) return <Card><div className="empty-note">Thiếu doanh nghiệp.</div></Card>
  return (
    <>
      <div style={{ maxWidth: 640, margin: '0 auto 12px' }}>
        <Link href="/agency" className="secondary-button">← Hàng đợi</Link>
      </div>
      <ReportPanel clientId={clientId} mode="staff" initialPeriod={sp.get('period') || undefined} />
    </>
  )
}

export default function AgencyReportPage() {
  return <Suspense fallback={<Card><div className="empty-note">Đang tải…</div></Card>}><Inner /></Suspense>
}
