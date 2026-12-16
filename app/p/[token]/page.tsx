'use client'

// Trang duyệt bài tự đăng cho chủ cơ sở, mở bằng link /p/<token> gửi qua Zalo, không cần đăng nhập.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { Brand } from '@/components/dashboard/brand'
import { OwlAssistant } from '@/components/owner/owl-assistant'

type Post = {
  id: string
  caption: string
  state: 'pending' | 'approved' | 'rejected' | 'closed'
  photo_url: string | null
  photo_description: string | null
  created_at: string
}

export default function OwnerAutopostApprovalPage() {
  const { token } = useParams<{ token: string }>()
  const [business, setBusiness] = useState('')
  const [post, setPost] = useState<Post | null>(null)
  const [caption, setCaption] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [acted, setActed] = useState<'approve' | 'reject' | null>(null)
  const [celebrate, setCelebrate] = useState(false)

  const apply = (json: any) => {
    setBusiness(json.business || '')
    setPost(json.post || null)
    if (json.post) setCaption(json.post.caption || '')
  }

  const load = useCallback(async () => {
    const res = await fetch(`/api/public/autopost-approval?token=${encodeURIComponent(token)}`)
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Không mở được link')
    apply(json)
  }, [token])

  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [load])

  async function act(action: 'approve' | 'reject') {
    setMsg('')
    setBusy(true)
    try {
      const res = await fetch('/api/public/autopost-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, caption: action === 'approve' ? caption : undefined }),
      })
      const json = await res.json()
      if (json.post) apply(json)
      if (!res.ok) {
        setMsg(json.error || 'Không thực hiện được')
        return
      }
      setActed(action)
      if (action === 'approve') {
        setCelebrate(true)
        window.setTimeout(() => setCelebrate(false), 1400)
      }
    } catch {
      setMsg('Không thực hiện được. Anh/chị thử lại giúp nhé.')
    } finally {
      setBusy(false)
    }
  }

  const pending = post?.state === 'pending'
  const owl = loading
    ? null
    : error
      ? { mood: 'action' as const, text: error }
      : !post
        ? { mood: 'action' as const, text: 'Không mở được bài này. Nhờ người gửi gửi lại link giúp anh/chị nhé.' }
        : pending
          ? { mood: 'attention' as const, text: 'Chào anh/chị. Bài đăng cho cơ sở đã được soạn sẵn, anh/chị xem qua ảnh và nội dung rồi duyệt giúp nhé.' }
          : post.state === 'approved'
            ? {
                mood: 'calm' as const,
                text: acted === 'approve'
                  ? 'Đã ghi nhận duyệt. Cảm ơn anh/chị, phần còn lại cứ để hệ thống lo.'
                  : 'Bài này đã được duyệt. Cảm ơn anh/chị, phần còn lại cứ để hệ thống lo.',
              }
            : post.state === 'rejected'
              ? { mood: 'calm' as const, text: 'Đã ghi nhận. Bài này sẽ không được đăng lên Google Maps của cơ sở.' }
              : { mood: 'action' as const, text: 'Bài này hiện không còn chờ duyệt. Anh/chị không cần làm gì thêm.' }

  return (
    <div className="pub-page">
      <div className="pub-wrap">
        <Brand />
        <h1 className="pub-title">Duyệt bài đăng Google Maps{business ? ` — ${business}` : ''}</h1>
        {owl ? <OwlAssistant mood={owl.mood} celebrate={celebrate && post?.state === 'approved'}>{owl.text}</OwlAssistant> : null}
        {!error && pending ? <p className="pub-lead">Xem ảnh và nội dung, sửa nhẹ nếu cần rồi bấm Duyệt. Bài đã duyệt sẽ được đăng lên hồ sơ Google Maps của cơ sở.</p> : null}
        {loading ? <p className="pub-lead">Đang tải…</p> : null}
        {msg ? <p className="pub-note" role="status">{msg}</p> : null}
        {post && !error ? (
          <div className={`pub-card ${pending ? '' : 'is-done'}`}>
            <div className="pub-meta">
              <strong>{pending ? 'Bài đăng chờ duyệt' : 'Bài đăng'}</strong>
              {post.state === 'approved' ? <span className="pub-tag ok">Đã duyệt</span> : null}
              {post.state === 'rejected' ? <span className="pub-tag">Không đăng</span> : null}
            </div>
            {post.photo_url ? (
              <img
                src={post.photo_url}
                alt={post.photo_description || 'Ảnh của bài đăng'}
                style={{ width: '100%', maxHeight: 380, objectFit: 'contain', borderRadius: 14, background: 'rgba(255,255,255,0.03)', margin: '8px 0 12px' }}
              />
            ) : null}
            {pending ? (
              <textarea
                className="pub-textarea"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={7}
                maxLength={1500}
                aria-label="Nội dung bài đăng"
              />
            ) : (
              <p className="pub-quote" style={{ whiteSpace: 'pre-wrap' }}>{post.caption}</p>
            )}
            {pending ? (
              <div className="pub-actions">
                <button className="primary-button" disabled={busy || caption.trim().length < 40} onClick={() => act('approve')}>
                  <Check size={16} /> Duyệt
                </button>
                <button className="secondary-button" disabled={busy} onClick={() => act('reject')}>
                  <X size={16} /> Không đăng
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
