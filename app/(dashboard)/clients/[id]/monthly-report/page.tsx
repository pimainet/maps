'use client'

// Báo cáo giá trị hằng tháng của chủ quán (mọi gói trả phí). Khách chỉ thấy bản nhân viên ĐÃ gửi (gói Làm Hộ/Toàn Diện) hoặc bản tự động (Tự Động).
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ReportPanel } from '@/components/report/report-panel'
import { OWNER_VIEW_ENABLED } from '@/lib/features'
import { isShopOwnerViewer } from '@/lib/owner/access'

export default function MonthlyReportPage() {
  const { id } = useParams<{ id: string }>()
  const initial = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('period') || undefined : undefined
  // Thành viên được mời (chủ quán) quay về màn hình chủ quán; nhân viên / chủ tài khoản quay về trang doanh nghiệp.
  const [shopMember, setShopMember] = useState(false)
  useEffect(() => {
    if (!OWNER_VIEW_ENABLED) return
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setShopMember(isShopOwnerViewer({ role: d?.activeRole, isSuperadmin: !!d?.profile?.is_superadmin })))
      .catch(() => {})
  }, [])
  return (
    <>
      <div style={{ maxWidth: 640, margin: '0 auto 12px' }}>
        {shopMember ? (
          <Link href={`/clients/${id}/owner`} className="secondary-button">← Quay lại</Link>
        ) : (
          <Link href={`/clients/${id}`} className="secondary-button">← Doanh nghiệp</Link>
        )}
      </div>
      <ReportPanel clientId={id} mode="owner" initialPeriod={initial} />
    </>
  )
}
