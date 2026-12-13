'use client'

// Trang duyệt ảnh đăng lên thư viện Google Maps — mở bằng link /g/<token>, không cần đăng nhập.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { Brand } from '@/components/dashboard/brand'
import { OwlAssistant } from '@/components/owner/owl-assistant'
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
  const [acted, setActed] = useState<'approve' | 'reject' | null>(null)
  const [celebrate, setCelebrate] = useState(false)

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
      setActed(action === 'reject' ? 'reject' : 'approve')
      if (action !== 'reject') {
        setCelebrate(true)
        window.setTimeout(() => setCelebrate(false), 1400)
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
  const owl = loading
    ? null
    : error
      ? { mood: 'action' as const, text: error }
      : pending.length > 0
        ? {
            mood: 'attention' as const,
            text:
              pending.length === 1
                ? 'Chào anh/chị. Ảnh này đã sẵn sàng cho cơ sở, anh/chị xem qua và duyệt giúp nhé.'
                : `Chào anh/chị. ${pending.length} ảnh đã sẵn sàng cho cơ sở, anh/chị xem qua và duyệt giúp nhé.`,
          }
        : acted
          ? { mood: 'calm' as const, text: 'Đã ghi nhận lựa chọn của anh/chị. Cảm ơn anh/chị, phần còn lại cứ để hệ thống lo.' }
          : photos.length > 0
            ? { mood: 'calm' as const, text: 'Các ảnh trong lô này đã được xử lý. Cảm ơn anh/chị, phần còn lại cứ để hệ thống lo.' }
            : { mood: 'calm' as const, text: 'Lô này chưa có ảnh nào cần duyệt. Cơ sở đang được theo dõi liên tục.' }
  const expiryLabel = expires
    ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Saigon', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(expires))
    : ''

  return (
    <div className="pub-page">
      <div className="pub-wrap">
        <Brand />
        <h1 className="pub-title">Duyệt ảnh đăng Google Maps{business ? ` — ${business}` : ''}</h1>
        {owl ? <OwlAssistant mood={owl.mood} celebrate={celebrate}>{owl.text}</OwlAssistant> : null}
        {!error && (loading || pending.length > 0) ? <p className="pub-lead">
          Xem ảnh và danh mục, rồi bấm Duyệt hoặc Từ chối. Ảnh được duyệt sẽ đăng lên thư viện Google Maps
          {expiryLabel ? ` (link dùng đến hết ngày ${expiryLabel})` : ''}.
        </p> : null}
        {loading ? <p className="pub-lead">Đang tải…</p> : null}
        {msg && !(owl?.mood === 'calm' && acted) ? <p className="pub-note" role="status">{msg}</p> : null}
        {!loading && !error && pending.length > 1 ? (
          <div className="pub-bulk">
            <button type="button" className="primary-button" disabled={busy} onClick={() => act('approve_all')}>
              <Check size={16} /> Duyệt tất cả ({pending.length} ảnh)
            </button>
          </div>
        ) : null}
        <div className="pub-list">
          {photos.map((p) => (
            <article key={p.id} className="pub-card pub-photo-card">
              <div className="pub-photo-frame">
                {p.thumb_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumb_url} alt={p.description || p.category_label} />
                ) : (
                  <div className="pub-photo-blank" />
                )}
              </div>
              <div className="pub-photo-body">
                <div className="pub-sub">
                  {p.category_label} · {p.status_label}
                </div>
                {p.description ? <p>{p.description}</p> : null}
                {p.status === 'proposed' ? (
                  <div className="pub-actions">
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
    </div>
  )
}
