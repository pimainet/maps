'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowUpRight, BarChart3, ClipboardCheck, FileText, ImagePlus, MapPinned, MessageSquareReply, Sparkles, Target } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { TASK_TYPE_LABEL, PRIORITY_LABEL } from '@/lib/ui-constants'
import { EmptyState, SectionTitle } from '@/components/ui/info-tip'
import { useToast } from '@/components/dashboard/toast-context'
import { ClientInfoCard } from '@/components/dashboard/client-info-card'
import { AUTO_POST_ENABLED, OWNER_VIEW_ENABLED, PHOTO_GALLERY_ENABLED, RANK_GRID_ENABLED, REVIEW_INBOX_ENABLED, photosLibraryOn } from '@/lib/features'

export default function ClientDetailPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const params = useParams<{ id: string }>()
  const clientId = params.id

  const [client, setClient] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pendingTasks, setPendingTasks] = useState<any[]>([])
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [hasReport, setHasReport] = useState(false)

  useEffect(() => {
    // Báo cáo hằng tháng có ở cả 3 gói trả phí (SML-23), không phụ thuộc cờ Làm hộ.
    fetch('/api/billing/plan').then((r) => (r.ok ? r.json() : null)).then((d) => setHasReport(d?.entitlements?.monthlyReport === true)).catch(() => {})
  }, [])

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/clients')
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Không tải được dữ liệu')

        const found = (Array.isArray(data) ? data : []).find((c: any) => c.id === clientId)
        if (!found) throw new Error('Không tìm thấy doanh nghiệp này')

        setClient(found)

        try {
          const taskRes = await fetch(`/api/tasks?client_id=${clientId}`)
          const taskData = await taskRes.json()
          if (taskRes.ok) {
            setPendingTasks((Array.isArray(taskData) ? taskData : []).filter((t: any) => (t.status || 'pending') === 'pending'))
          }
        } catch {
          // Không chặn trang chi tiết nếu tải việc lỗi
        }
      } catch (err: any) {
        setError(err.message || 'Có lỗi xảy ra')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [clientId])

  async function markDone(taskId: string) {
    setUpdatingId(taskId)
    try {
      const res = await fetch(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'done' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Cập nhật thất bại')
      setPendingTasks((prev) => prev.filter((t) => t.id !== taskId))
      showToast('Đã hoàn thành công việc')
    } catch (err: any) {
      showToast(err.message || 'Có lỗi xảy ra')
    } finally {
      setUpdatingId(null)
    }
  }

  if (loading) {
    return (
      <Card>
        <div className="empty-note">Đang tải thông tin doanh nghiệp…</div>
      </Card>
    )
  }

  if (error || !client) {
    return (
      <Card>
        <div className="empty-note error">{error || 'Không tìm thấy doanh nghiệp này'}</div>
      </Card>
    )
  }

  const initials = (client.name || '?').substring(0, 2).toUpperCase()

  return (
    <>
      <Card className="client-action-hero">
        <div className="client-hero-row">
          <div className="client-hero-title">
            <div className="client-avatar hero bg-primary">{initials}</div>
            <div>
              <div className="title-line">
                <h1 className="client-hero-name">{client.name}</h1>
              </div>
              <p>{[client.industry, client.area].filter(Boolean).join(', ') || 'Chưa có ngành nghề và khu vực'}</p>
            </div>
          </div>
          <button className="primary-button" onClick={() => router.push(`/clients/${client.id}/plan`)}>
            <Target size={18} /> Kế hoạch 30 ngày
          </button>
        </div>
        <nav className="module-grid" aria-label="Công cụ cho doanh nghiệp này">
          <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/audit`)}>
            <ClipboardCheck size={18} /> <span>Kiểm tra hồ sơ</span>
          </button>
          {REVIEW_INBOX_ENABLED && (
            <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/reviews`)}>
              <MessageSquareReply size={18} /> <span>Đánh giá</span>
            </button>
          )}
          {RANK_GRID_ENABLED && (
            <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/rank`)}>
              <MapPinned size={18} /> <span>Thứ hạng</span>
            </button>
          )}
          {hasReport && (
            <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/monthly-report`)}>
              <BarChart3 size={18} /> <span>Báo cáo tháng</span>
            </button>
          )}
        </nav>
        <details className="module-more" style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--muted-foreground)', fontSize: 13.5 }}>Thêm</summary>
          <nav className="module-grid" aria-label="Công cụ khác" style={{ marginTop: 10 }}>
            {OWNER_VIEW_ENABLED && (
              <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/owner`)}>
                <Sparkles size={18} /> <span>Báo cáo chủ quán</span>
              </button>
            )}
            <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/report`)}>
              <BarChart3 size={18} /> <span>Kết quả</span>
            </button>
            {photosLibraryOn() && (
              <button className="module-tile" onClick={() => router.push(`/clients/${client.id}/photos`)}>
                <ImagePlus size={18} /> <span>Kho ảnh</span>
              </button>
            )}
            <button className="module-tile" onClick={() => router.push('/contents')}>
              <FileText size={18} /> <span>Bài viết</span>
            </button>
          </nav>
        </details>
      </Card>

      <Card className="next-action-card">
        <SectionTitle
          title={
            <>
              Việc đang chờ <span className="count-chip">{pendingTasks.length}</span>
            </>
          }
          action={
            pendingTasks.length > 0 ? (
              <button className="text-button" onClick={() => router.push('/tasks')}>
                Tất cả việc <ArrowUpRight size={15} />
              </button>
            ) : undefined
          }
        />
        {pendingTasks.length === 0 ? (
          <EmptyState
            text="Không còn việc chờ."
            action={
              <button className="secondary-button" onClick={() => router.push(`/clients/${client.id}/plan`)}>
                Mở kế hoạch
              </button>
            }
          />
        ) : (
          <div className="task-checklist">
            {pendingTasks.slice(0, 5).map((task) => (
              <div className="check-task" key={task.id}>
                <button
                  className="check-box"
                  disabled={updatingId === task.id}
                  onClick={() => markDone(task.id)}
                  aria-label={`Đánh dấu đã xong: ${task.title}`}
                  title="Đánh dấu đã xong"
                />
                <button className="task-open" onClick={() => router.push('/tasks')}>
                  <span className="task-text">
                    <strong className="line-1">{task.title}</strong>
                    <small title={`Ưu tiên ${(PRIORITY_LABEL[task.priority] || task.priority || '').toLowerCase()}`}>
                      {task.priority === 'high' && <span className="queue-dot high inline" aria-label="Ưu tiên cao" />}
                      {TASK_TYPE_LABEL[task.task_type] || task.task_type}
                      {task.due_date ? ` · Hạn ${new Date(`${String(task.due_date).slice(0, 10)}T00:00:00`).toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric' })}` : ''}
                    </small>
                  </span>
                  <ArrowUpRight size={16} style={{ color: 'var(--faint)' }} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ClientInfoCard client={client} onSaved={setClient} />
    </>
  )
}
