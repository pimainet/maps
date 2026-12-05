'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Loader2, Sparkles } from 'lucide-react'
import { Badge, Card } from '@/components/dashboard/shared'
import { combineContentsAndIdeaTasks } from '@/lib/contents-list'
import { useToast } from '@/components/dashboard/toast-context'
import Link from 'next/link'
import { EmptyState } from '@/components/ui/info-tip'

export default function ContentsPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const [contentItems, setContentItems] = useState<any[]>([])
  const [contentTasks, setContentTasks] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('waiting_approval')
  const [writingId, setWritingId] = useState<string | null>(null)

  async function loadAll() {
    try {
      const [contentRes, taskRes, clientRes] = await Promise.all([fetch('/api/content'), fetch('/api/tasks'), fetch('/api/clients')])
      const contentData = await contentRes.json()
      const taskData = await taskRes.json()
      const clientData = await clientRes.json()

      if (!contentRes.ok) throw new Error(contentData.error || 'Không tải được nội dung')

      setContentItems(Array.isArray(contentData) ? contentData : [])
      setContentTasks(
        taskRes.ok
          ? (Array.isArray(taskData) ? taskData : []).filter(
              (t: any) => t.task_type === 'content' || t.task_type === 'description_update'
            )
          : []
      )
      if (clientRes.ok) setClients(Array.isArray(clientData) ? clientData : [])
    } catch (err: any) {
      setError(err.message || 'Có lỗi xảy ra')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const clientMap = useMemo(() => {
    const map: Record<string, any> = {}
    clients.forEach((c) => {
      map[c.id] = c
    })
    return map
  }, [clients])

  // Bài viết lấy từ /api/content (cùng nguồn với số trên trang chủ và menu).
  // Việc chưa có bài chỉ hiện ở tab Ý tưởng, và chỉ những việc /api/tasks còn mở (gói miễn phí).
  const combined = useMemo(
    () => combineContentsAndIdeaTasks(contentItems, contentTasks),
    [contentItems, contentTasks],
  )

  const pending = combined.filter((c) => filter === 'all' || c.status === filter)

  async function handleWriteContent(item: any) {
    const client = item.client_id ? clientMap[item.client_id] : undefined
    if (!client) {
      showToast('Không tìm thấy doanh nghiệp của ý tưởng này')
      return
    }
    setWritingId(item.id)
    try {
      const res = await fetch('/api/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_id: item.task_id,
          business_name: client.name,
          industry: client.industry || '',
          area: client.area || '',
          brand_voice: client.brand_voice || 'chuyên nghiệp, gần gũi',
          phone: client.phone || '',
          extra_info: client.notes || '',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Viết bài thất bại')

      showToast('Đã viết xong, bạn có thể xem và duyệt')
      await loadAll()
      router.push(`/contents/${data.content.id}`)
    } catch (err: any) {
      showToast(err.message || 'Có lỗi xảy ra')
    } finally {
      setWritingId(null)
    }
  }

  return (
    <>
      <Card>
        <div className="approval-tabs">
          <button className={filter === 'idea' ? 'active' : ''} onClick={() => setFilter('idea')}>
            Ý tưởng
            {filter === 'idea' && !loading ? <span className="count-chip">{pending.length}</span> : null}
          </button>
          <button className={filter === 'waiting_approval' ? 'active' : ''} onClick={() => setFilter('waiting_approval')}>
            Chờ duyệt
            {filter === 'waiting_approval' && !loading ? <span className="count-chip">{pending.length}</span> : null}
          </button>
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            Tất cả
            {filter === 'all' && !loading ? <span className="count-chip">{pending.length}</span> : null}
          </button>
          <button className={filter === 'approved' ? 'active' : ''} onClick={() => setFilter('approved')}>
            Đã duyệt
            {filter === 'approved' && !loading ? <span className="count-chip">{pending.length}</span> : null}
          </button>
        </div>

        {loading && <div className="empty-note">Đang tải bài viết…</div>}

        {error && <div style={{ padding: 20, color: 'var(--danger)' }}>{error}</div>}

        {!loading && !error && pending.length === 0 && (
          <EmptyState
            text={filter === 'idea' ? 'Chưa có ý tưởng. Tạo kế hoạch 30 ngày để có ý tưởng bài.' : 'Không có bài nào ở đây.'}
            action={
              filter === 'idea' ? (
                <Link href="/clients" className="secondary-button">
                  Chọn doanh nghiệp
                </Link>
              ) : undefined
            }
          />
        )}

        {!loading && pending.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Chủ đề</th>
                  <th>Doanh nghiệp</th>
                  <th>Trạng thái</th>
                  <th>Ngày tạo</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pending.map((c) => (
                  <tr key={c.id} onClick={() => !c.isTaskOnly && router.push(`/contents/${c.id}`)}>
                    <td>
                      <strong>{c.topic || 'Không có tiêu đề'}</strong>
                      {c.isDescription && <span className="type-label" style={{ marginLeft: 8 }}>Mô tả hồ sơ</span>}
                      {c.goal && <small>{c.goal}</small>}
                    </td>
                    <td className="muted-cell">{(c.client_id && clientMap[c.client_id]?.name) || '—'}</td>
                    <td>
                      <Badge status={c.status || 'drafted'} />
                    </td>
                    <td className="muted-cell">{c.created_at ? new Date(c.created_at).toLocaleDateString('vi-VN') : '—'}</td>
                    <td>
                      {c.isTaskOnly ? (
                        <button
                          className="secondary-button"
                          disabled={writingId === c.id}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleWriteContent(c)
                          }}
                        >
                          {writingId === c.id ? (
                            <>
                              <Loader2 size={14} className="animate-spin" />
                              Đang viết…
                            </>
                          ) : (
                            <>
                              <Sparkles size={14} />
                              {c.isDescription ? 'Viết mô tả bằng AI' : 'Viết bài bằng AI'}
                            </>
                          )}
                        </button>
                      ) : (
                        <button className="icon-button">
                          <ArrowUpRight size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
