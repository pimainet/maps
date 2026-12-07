// Trang MINH HOẠ báo cáo tháng (dữ liệu giả, luôn gắn nhãn "Dữ liệu minh hoạ"). Chỉ mở khi chạy dev hoặc NEXT_PUBLIC_OWNER_VIEW_DEMO=true.
// /report-preview?variant=full|sparse|down
import { notFound } from 'next/navigation'
import { ValueReportView } from '@/components/report/value-report-view'
import { reportPreviewOn } from '@/lib/features'
import { demoValueReport, type DemoVariant } from '@/lib/report/demo'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Minh hoạ: báo cáo tháng', robots: { index: false, follow: false } }

export default async function ReportPreviewPage({ searchParams }: { searchParams: Promise<{ variant?: string }> }) {
  if (!reportPreviewOn()) notFound()
  const { variant } = await searchParams
  const v: DemoVariant = variant === 'sparse' || variant === 'down' ? variant : 'full'
  return (
    <main className="vr-public">
      <ValueReportView report={demoValueReport(v)} ctaButton={false} footer={<p className="vr-note">Dữ liệu minh hoạ, không phải của khách thật.</p>} />
    </main>
  )
}
