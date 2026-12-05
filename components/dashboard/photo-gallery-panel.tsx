'use client'

import { useCallback, useEffect, useState } from 'react'
import { Copy, Download, Link2, RefreshCw } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { GBP_CATEGORY_LABEL, GBP_MEDIA_CATEGORIES, type GbpMediaCategory } from '@/lib/photos/categories'
import { InfoTip } from '@/components/ui/info-tip'

type Item = {
  id: string
  photo_id: string
  status: string
  status_label: string
  gbp_category: string
  category_label: string
  ai_description: string | null
  original_filename: string | null
  thumb_url: string | null
  download_url: string | null
  last_error: string | null
}

type GalleryPayload = {
  per_week: number
  week_start: string
  used_this_week: number
  remaining: number
  ready_count: number
  library_low: boolean
  auto_publish: boolean
  google_connected: boolean
  batch: { id: string; status: string; status_label: string; token_expires_at: string | null } | null
  zalo: { url: string; message: string; expires_at: string; photo_count: number } | null
  items: Item[]
}

export function PhotoGalleryPanel({ clientId }: { clientId: string }) {
  const { showToast } = useToast()
  const [data, setData] = useState<GalleryPayload | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [perWeek, setPerWeek] = useState(3)

  const load = useCallback(async () => {
    const res = await fetch(`/api/photos/gallery?client_id=${clientId}`)
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Không tải được lô ảnh Maps')
    setData(json)
    setPerWeek(json.per_week)
  }, [clientId])

  useEffect(() => {
    load().catch((e) => setError(e.message))
  }, [load])

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    try {
      const res = await fetch('/api/photos/gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, ...body }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Không thực hiện được')
      await load()
      return json
    } finally {
      setBusy(false)
    }
  }

  async function copyZalo() {
    setBusy(true)
    try {
      const res = await fetch('/api/photos/gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, action: 'zalo' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Không tạo được tin nhắn')
      await navigator.clipboard.writeText(json.message)
      showToast('Đã sao chép tin nhắn Zalo')
      await load()
    } catch (e: any) {
      showToast(e.message || 'Không sao chép được')
    } finally {
      setBusy(false)
    }
  }

  async function downloadPhoto(item: Item) {
    try {
      const res = await fetch(item.download_url || `/api/photos/${item.photo_id}/file`)
      const json = await res.json()
      if (!res.ok || !json.url) throw new Error(json.error || 'Không tải được')
      const a = document.createElement('a')
      a.href = json.url
      a.download = json.filename || 'anh-maps.jpg'
      a.target = '_blank'
      a.rel = 'noopener'
      a.click()
    } catch (e: any) {
      showToast(e.message || 'Không tải được ảnh')
    }
  }

  if (error) {
    return (
      <Card>
        <div className="empty-note error">{error}</div>
      </Card>
    )
  }
  if (!data) {
    return (
      <Card>
        <div className="empty-note">Đang tải lô ảnh Maps…</div>
      </Card>
    )
  }

  const pending = data.items.filter((i) => i.status === 'proposed')
  const toPublish = data.items.filter((i) => i.status === 'approved' || i.status === 'failed')

  return (
    <Card>
      <div className="section-head">
        <div>
          <h2>
            Đăng lên Google Maps
            <InfoTip>
              Mỗi tuần đề xuất {data.per_week} ảnh từ kho. Chủ quán duyệt qua link dán vào Zalo (không cần Zalo OA).
              {data.auto_publish
                ? ' Ảnh đã duyệt sẽ được đăng thẳng lên thư viện Google Maps.'
                : ' Chưa kết nối Google — sau khi duyệt, tải ảnh về và đăng tay trên Maps, rồi bấm “Đã đăng”.'}
            </InfoTip>
          </h2>
          <div className="home-stats" style={{ marginTop: 10 }}>
            <span className="home-stat">
              Tuần này còn <b>{data.remaining}/{data.per_week}</b>
            </span>
            <span className="home-stat">
              <b>{data.ready_count}</b> ảnh sẵn sàng
            </span>
          </div>
        </div>
      </div>

      {data.library_low ? (
        <p className="empty-note" style={{ marginTop: 12 }}>
          Kho ảnh sắp hết.
        </p>
      ) : null}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 16 }}>
        <label style={{ fontSize: 14 }}>
          Số ảnh/tuần{' '}
          <input
            type="number"
            min={1}
            max={14}
            value={perWeek}
            disabled={busy}
            onChange={(e) => setPerWeek(Number(e.target.value))}
            onBlur={() => {
              if (perWeek !== data.per_week) post({ action: 'set_per_week', per_week: perWeek }).catch((e) => showToast(e.message))
            }}
            style={{ width: 64 }}
          />
        </label>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => post({ action: 'propose' }).then((j) => showToast(j.created ? 'Đã tạo lô ảnh mới' : 'Chưa có lô mới (có thể đang chờ duyệt hoặc hết suất tuần)')).catch((e) => showToast(e.message))}>
          Đề xuất lô tuần này
        </button>
        <button type="button" className="primary-button" disabled={busy || (!data.batch && data.ready_count === 0)} onClick={copyZalo}>
          <Copy size={16} /> Copy tin nhắn Zalo
        </button>
        {data.zalo?.url ? (
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() =>
              post({ action: 'zalo', rotate: true })
                .then(async (j) => {
                  await navigator.clipboard.writeText(j.message)
                  showToast('Đã tạo link mới và sao chép tin nhắn (link cũ hết hiệu lực)')
                })
                .catch((e) => showToast(e.message))
            }
          >
            <RefreshCw size={16} /> <Link2 size={16} /> Đổi link duyệt
          </button>
        ) : null}
        {!data.google_connected ? (
          <a
            className="secondary-button"
            href={`/api/google-connect/start?client_id=${clientId}`}
            title="Để app đăng ảnh lên Maps giúp quán, khỏi phải đăng tay"
          >
            Kết nối Google
          </a>
        ) : null}
      </div>

      {data.zalo?.url ? (
        <p className="empty-note" style={{ marginTop: 12, wordBreak: 'break-all' }}>
          Link duyệt (ngắn, gửi Zalo): {data.zalo.url}
        </p>
      ) : null}

      {data.batch ? (
        <p style={{ marginTop: 16, fontWeight: 600 }}>
          Lô hiện tại: {data.batch.status_label}
        </p>
      ) : (
        <p className="empty-note" style={{ marginTop: 16 }}>
          Chưa có lô chờ duyệt.
        </p>
      )}

      {pending.length > 1 ? (
        <p style={{ marginTop: 8 }}>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => post({ action: 'approve_all' }).then(() => showToast('Đã duyệt tất cả')).catch((e) => showToast(e.message))}>
            Duyệt tất cả ({pending.length})
          </button>
        </p>
      ) : null}

      {!data.auto_publish && toPublish.length > 0 ? (
        <div style={{ marginTop: 12, background: 'var(--warning-soft)', padding: 12, borderRadius: 8 }}>
          <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Đăng tay trên Google Maps</p>
          <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
            <li>Tải từng ảnh bên dưới.</li>
            <li>Mở hồ sơ Google Maps của quán, thêm ảnh, chọn đúng loại (mặt tiền, món, thực đơn…).</li>
            <li>Khi ảnh đã lên Maps, bấm “Đã đăng”.</li>
          </ol>
        </div>
      ) : null}

      <ul className="photo-grid" style={{ marginTop: 16 }}>
        {data.items.map((item) => (
          <li key={item.id} className="photo-card">
            {item.thumb_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.thumb_url} alt="" style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 8 }} />
            ) : null}
            <div className={`photo-status status-${item.status}`}>{item.status_label}</div>
            <div className="photo-name">{item.original_filename || 'Ảnh'}</div>
            {item.ai_description ? <p className="photo-desc">{item.ai_description}</p> : null}
            <label style={{ display: 'block', marginTop: 8, fontSize: 13 }}>
              Danh mục{' '}
              <select
                value={item.gbp_category}
                disabled={busy || !['proposed', 'approved', 'failed'].includes(item.status)}
                onChange={(e) =>
                  post({ action: 'set_item_category', item_id: item.id, category: e.target.value as GbpMediaCategory }).catch((err) =>
                    showToast(err.message),
                  )
                }
                style={{ width: '100%', marginTop: 4, padding: 6, borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--background)', color: 'inherit' }}
              >
                {GBP_MEDIA_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {GBP_CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            {item.last_error ? <p className="photo-desc error">{item.last_error}</p> : null}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {item.status === 'proposed' ? (
                <>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => post({ action: 'approve', item_ids: [item.id] }).catch((e) => showToast(e.message))}>
                    Duyệt
                  </button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => post({ action: 'reject', item_ids: [item.id] }).catch((e) => showToast(e.message))}>
                    Từ chối
                  </button>
                </>
              ) : null}
              {(item.status === 'approved' || item.status === 'failed') && !data.auto_publish ? (
                <button type="button" className="secondary-button" disabled={busy} onClick={() => post({ action: 'mark_manual', item_ids: [item.id] }).then(() => showToast('Đã ghi nhận đăng tay')).catch((e) => showToast(e.message))}>
                  Đã đăng
                </button>
              ) : null}
              {item.download_url ? (
                <button type="button" className="secondary-button" onClick={() => downloadPhoto(item)}>
                  <Download size={14} /> Tải về để đăng tay
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
