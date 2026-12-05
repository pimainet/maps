'use client'

// Trang chọn quán cho thành viên được mời khi workspace có 0 hoặc nhiều hơn 1 doanh nghiệp.
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { ClientOption } from '@/lib/owner/access'

export function ShopOwnerHome({ clients }: { clients: ClientOption[] }) {
  if (clients.length === 0) {
    return (
      <div className="owner-chooser">
        <p className="owner-eyebrow">Báo cáo dành cho chủ quán</p>
        <h1>Chưa có quán nào gắn với tài khoản này</h1>
        <p className="owner-lead">
          Anh/chị đã vào đúng chỗ — chỉ là chưa được thêm vào một doanh nghiệp. Hãy nhắn người quản lý tài khoản để họ mời anh/chị vào quán cần xem.
        </p>
      </div>
    )
  }
  return (
    <div className="owner-chooser">
      <p className="owner-eyebrow">Báo cáo dành cho chủ quán</p>
      <h1>Chọn quán để xem báo cáo</h1>
      <p className="owner-lead">
        Tài khoản này được mời vào {clients.length} quán. Chọn một quán để xem khách tìm thấy bạn ra sao và việc đã làm trong tháng.
      </p>
      <div className="owner-chooser-list">
        {clients.map((c) => (
          <Link key={c.id} href={`/clients/${c.id}/owner`} className="owner-chooser-card">
            <div>
              <strong>{c.name}</strong>
            </div>
            <ChevronRight size={18} />
          </Link>
        ))}
      </div>
    </div>
  )
}
