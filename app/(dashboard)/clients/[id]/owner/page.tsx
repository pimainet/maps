'use client'

// Màn hình chủ quán (SML-18): kết quả, việc chờ duyệt, giá trị nhận được, việc đã làm. Cờ NEXT_PUBLIC_OWNER_VIEW_ENABLED.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { Card } from '@/components/dashboard/shared'
import { OwnerView, type OwnerTool } from '@/components/owner/owner-view'
import { OWNER_VIEW_ENABLED, RANK_GRID_ENABLED, REVIEW_INBOX_ENABLED } from '@/lib/features'
import { canSeeStaffUi, customerRoleOf } from '@/lib/owner/access'
import type { OwnerApproval, OwnerViewData } from '@/lib/owner/types'

export default function OwnerPage() {
  const { id } = useParams<{ id: string }>()
  const [data, setData] = useState<OwnerViewData | null>(null)
  const [error, setError] = useState('')
  const [staffBack, setStaffBack] = useState(false)
  const [selfServe, setSelfServe] = useState(false)

  const load = useCallback(async () => {
    setError('')
    const r = await fetch(`/api/owner?client_id=${id}`, { cache: 'no-store' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Không tải được báo cáo.')
    setData(d)
  }, [id])

  useEffect(() => {
    if (!OWNER_VIEW_ENABLED) return
    load().catch((e) => setError(e.message))
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const who = { role: d?.activeRole, isSuperadmin: !!d?.profile?.is_superadmin }
        setStaffBack(canSeeStaffUi(who))
        setSelfServe(customerRoleOf(who) === 'owner')
      })
      .catch(() => {})
  }, [load])

  const approve = useCallback(
    async (a: OwnerApproval) => {
      const res =
        a.kind === 'post'
          ? await fetch(`/api/content/${a.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'approved' }) })
          : await fetch('/api/photos/gallery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: id, action: 'approve_all' }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Chưa duyệt được, vui lòng thử lại.')
    },
    [id],
  )

  if (!OWNER_VIEW_ENABLED) return <Card><div className="empty-note">Tính năng này chưa mở.</div></Card>
  if (error)
    return (
      <Card>
        <div className="alert alert-error">{error}</div>
        <Link href={`/clients/${id}`} className="secondary-button" style={{ marginTop: 12 }}>← Doanh nghiệp</Link>
      </Card>
    )
  if (!data)
    return (
      <div className="owner-page">
        <div className="owner-skeleton hero" />
        <div className="owner-skeleton" />
        <div className="owner-skeleton" />
      </div>
    )
  // Chủ tài khoản tự đăng ký: lối tắt tới các màn hình họ dùng hằng ngày (thành viên được mời chỉ có báo cáo).
  const tools: OwnerTool[] | undefined = selfServe
    ? [
        { key: 'audit', href: `/clients/${id}/audit`, label: 'Kiểm tra hồ sơ' },
        ...(REVIEW_INBOX_ENABLED ? [{ key: 'reviews' as const, href: `/clients/${id}/reviews`, label: 'Đánh giá' }] : []),
        ...(RANK_GRID_ENABLED ? [{ key: 'rank' as const, href: `/clients/${id}/rank`, label: 'Thứ hạng' }] : []),
        { key: 'billing', href: '/billing', label: 'Gói dịch vụ' },
      ]
    : undefined
  return <OwnerView data={data} onApprove={approve} staffBackHref={staffBack ? `/clients/${id}` : null} tools={tools} />
}
