// Trang MINH HOẠ màn hình chủ quán (dữ liệu giả, luôn gắn nhãn). Chỉ mở khi chạy dev hoặc NEXT_PUBLIC_OWNER_VIEW_DEMO=true.
// /owner-preview?state=connected | not_connected
import { notFound } from 'next/navigation'
import { OwnerView } from '@/components/owner/owner-view'
import { ownerPreviewOn } from '@/lib/features'
import { demoOwnerView } from '@/lib/owner/demo'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Minh hoạ: màn hình chủ quán', robots: { index: false, follow: false } }

export default async function OwnerPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!ownerPreviewOn()) notFound()
  const { state } = await searchParams
  const data = demoOwnerView(state === 'not_connected' ? 'not_connected' : 'connected')
  return (
    <main className="owner-preview-shell">
      <OwnerView data={data} />
    </main>
  )
}
