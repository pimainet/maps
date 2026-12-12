'use client'

// Trang chọn quán cho thành viên được mời khi workspace có 0 hoặc nhiều hơn 1 doanh nghiệp.
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { ClientOption } from '@/lib/owner/access'

export function ShopOwnerHome({ clients }: { clients: ClientOption[] }) {
  if (clients.length === 0) {
    return (
      <div className="owner-chooser">
        <p className="owner-eyebrow">Tổng quan thương hiệu</p>
        <h1>Chưa có cơ sở nào</h1>
        <p className="owner-lead">Anh/chị nhắn người quản lý để được mời vào cơ sở cần xem.</p>
      </div>
    )
  }
  return (
    <div className="owner-chooser">
      <p className="owner-eyebrow">Tổng quan thương hiệu</p>
      <h1>Chọn cơ sở</h1>
      <div className="owner-chooser-list">
        {clients.map((c) => (
          <Link key={c.id} href={`/clients/${c.id}/owner`} className="owner-chooser-card">
            <div className="owner-chooser-name">
              <span className="client-avatar small bg-primary">{(c.name || '?').substring(0, 2).toUpperCase()}</span>
              <strong>{c.name}</strong>
            </div>
            <ChevronRight size={18} />
          </Link>
        ))}
      </div>
    </div>
  )
}
