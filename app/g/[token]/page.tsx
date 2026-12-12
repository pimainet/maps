'use client'

// Trang duyệt ảnh đăng lên thư viện Google Maps — mở bằng link /g/<token>, không cần đăng nhập.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { Brand } from '@/components/dashboard/brand'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'

type Photo = {
  id: string
  status: string
  status_label: string
  category: string
  category_label: string
  description: string | null
  thumb_url: string | null
}

export default function OwnerGalleryApprovalPage() {
  const { token } = useParams<{ token: string }>()
  const [business, setBusiness] = useState('')
  const [expires, setExpires] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/public/gallery?token=${encodeURIComponent(token)}`)
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Không mở được link')
    setBusiness(json.business || '')
    setExpires(json.expires_at || '')
    setPhotos(json.photos || [])
  }, [token])

  useEffect(() => {
    if (!PHOTO_GALLERY_ENABLED) {
      setLoading(false)
      return
    }
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [load])

  async function act(action: 'approve' | 'reject' | 'approve_all', ids?: string[]) {
    setMsg('')
    setBusy(true)
    try {
      const res = await fetch('/api/public/gallery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, item_ids: ids }),
      })
      const json = await res.json()
      if (!res.ok) {
        setMsg(json.error || 'Không thực hiện được')
        return
      }
      setMsg(
        action === 'reject'
          ? 'Đã từ chối ảnh này.'
          : action === 'approve_all'
            ? 'Đã duyệt tất cả ảnh. Cảm ơn anh/chị.'
            : 'Đã duyệt ảnh này. Cảm ơn anh/chị.',
      )
      await load().catch(() => {
        if (Array.isArray(json.photos)) {
          setPhotos((xs) => xs.map((p) => json.photos.find((u: Photo) => u.id === p.id) || p))
        }
      })
    } finally {
      setBusy(false)
    }
  }

  if (!PHOTO_GALLERY_ENABLED) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Brand className="auth-brand" />
          <p className="auth-sub">Tính năng duyệt ảnh đang tắt.</p>
        </div>
      </div>
    )
  }

  const pending = photos.filter((p) => p.status === 'proposed')
  const expiryLabel = expires
    ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(expires))
    : ''

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '24px 16px' }}>
      <Brand />
      <h1 style={{ fontSize: 22, margin: '16px 0 4px' }}>
        Duyệt ảnh đăng Google Maps{business ? ` — ${business}` : ''}
      </h1>
      <p style={{ color: '#6b7280', marginBottom: 16 }}>
        Xem ảnh và danh mục, rồi bấm Duyệt hoặc Từ chối. Ảnh được duyệt sẽ đăng lên thư viện Google Maps
        {expiryLabel ? ` (link dùng đến hết ngày ${expiryLabel})` : ''}.
      </p>
      {loading ? <p>Đang tải…</p> : null}
      {error ? <p style={{ color: '#b91c1c' }}>{error}</p> : null}
      {msg ? <p style={{ background: '#eff6ff', padding: 10, borderRadius: 8 }}>{msg}</p> : null}
      {!loading && !error && photos.length === 0 ? <p>Không có ảnh nào trong lô này.</p> : null}
      {!loading && !error && pending.length > 1 ? (
        <p style={{ marginBottom: 16 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => act('approve_all')}>
            <Check size={16} /> Duyệt tất cả ({pending.length} ảnh)
          </button>
        </p>
      ) : null}
      <div style={{ display: 'grid', gap: 16 }}>
        {photos.map((p) => (
          <article key={p.id} style={{ border: '1px solid #e5e7eb', borderRadius: 12, overflow: 'hidden' }}>
            {p.thumb_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.thumb_url} alt={p.description || p.category_label} style={{ width: '100%', maxHeight: 360, objectFit: 'cover' }} />
            ) : (
              <div style={{ height: 160, background: '#f3f4f6' }} />
            )}
            <div style={{ padding: 12 }}>
              <div style={{ fontSize: 13, color: '#6b7280' }}>
                {p.category_label} · {p.status_label}
              </div>
              {p.description ? <p style={{ margin: '6px 0 0' }}>{p.description}</p> : null}
              {p.status === 'proposed' ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                  <button type="button" className="primary-button" disabled={busy} onClick={() => act('approve', [p.id])}>
                    <Check size={16} /> Duyệt
                  </button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => act('reject', [p.id])}>
                    <X size={16} /> Từ chối
                  </button>
                </div>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
