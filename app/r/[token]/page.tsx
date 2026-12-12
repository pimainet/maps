'use client'

// Trang duyệt phản hồi review cho chủ quán — mở bằng link /r/<token>, không cần đăng nhập.
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Check, Sparkles, Star, X } from 'lucide-react'
import { Brand } from '@/components/dashboard/brand'
import { REVIEW_INBOX_ENABLED } from '@/lib/features'

type R = {
  id: string
  author_name: string | null
  rating: number
  review_text: string | null
  relative_time: string | null
  urgency: string
  ai_summary: string | null
  draft_reply: string | null
  draft_warnings: string[]
  final_reply: string | null
  status: string
}

export default function OwnerReviewApprovalPage() {
  const { token } = useParams<{ token: string }>()
  const [business, setBusiness] = useState('')
  const [items, setItems] = useState<R[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/public/reviews?token=${encodeURIComponent(token)}`)
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Không mở được link')
    setBusiness(json.business)
    setItems(json.reviews || [])
  }, [token])

  useEffect(() => {
    if (!REVIEW_INBOX_ENABLED) {
      setLoading(false)
      return
    }
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [load])

  async function act(id: string, action: string, text?: string) {
    setMsg('')
    const res = await fetch('/api/public/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, review_id: id, action, text }),
    })
    const json = await res.json()
    if (!res.ok) {
      setMsg(json.error || 'Không thực hiện được')
      return
    }
    setMsg(json.warnings?.[0] || (action === 'approve' ? 'Đã duyệt. Cảm ơn anh/chị.' : 'Đã cập nhật'))
    if (action === 'ignore' || action === 'approve') setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...json.review } : x)))
    else if (json.review) setItems((xs) => xs.map((x) => (x.id === id ? json.review : x)))
  }

  if (!REVIEW_INBOX_ENABLED) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <Brand className="auth-brand" />
          <p className="auth-sub">Tính năng duyệt phản hồi đang tắt.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="pub-page">
      <div className="pub-wrap">
        <Brand />
        <h1 className="pub-title">Duyệt phản hồi khách hàng{business ? ` — ${business}` : ''}</h1>
        <p className="pub-lead">Đọc bản nháp, sửa nếu cần rồi bấm Duyệt. Phản hồi sẽ hiện công khai trên Google Maps.</p>
        {loading ? <p className="pub-lead">Đang tải…</p> : null}
        {error ? <p className="pub-error">{error}</p> : null}
        {msg ? <p className="pub-note" role="status">{msg}</p> : null}
        {!loading && !error && items.length === 0 ? <p className="pub-empty">Hiện không có đánh giá nào đang chờ duyệt.</p> : null}
        <div className="pub-list">
          {items.map((r) => (
            <OwnerCard key={r.id} r={r} onAct={act} />
          ))}
        </div>
      </div>
    </div>
  )
}

function OwnerCard({ r, onAct }: { r: R; onAct: (id: string, action: string, text?: string) => Promise<void> }) {
  const [text, setText] = useState(r.final_reply ?? r.draft_reply ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => setText(r.final_reply ?? r.draft_reply ?? ''), [r.final_reply, r.draft_reply])
  const done = r.status === 'approved' || r.status === 'ignored'
  const run = async (a: string, t?: string) => {
    setBusy(true)
    await onAct(r.id, a, t)
    setBusy(false)
  }
  return (
    <div className={`pub-card ${done ? 'is-done' : ''}`}>
      <div className="pub-meta">
        <span className="pub-stars" aria-label={`${r.rating} sao`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} size={15} fill={i <= r.rating ? '#f0b65a' : 'none'} color={i <= r.rating ? '#f0b65a' : '#6f7899'} />
          ))}
        </span>
        <strong>{r.author_name || 'Khách'}</strong>
        <span className="pub-sub">{r.relative_time || ''}</span>
        {r.urgency === 'high' ? <span className="pub-tag danger">Cần xử lý sớm</span> : null}
        {r.status === 'approved' ? <span className="pub-tag ok">Đã duyệt</span> : null}
      </div>
      <p className="pub-quote">{r.review_text || <em>Khách chỉ chấm sao.</em>}</p>
      {r.draft_warnings?.length ? <p className="pub-warn">{r.draft_warnings.join(' ')}</p> : null}
      <textarea
        className="pub-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder="Chưa có bản nháp. Bấm Soạn giúp hoặc tự viết."
        aria-label="Nội dung phản hồi"
      />
      <div className="pub-actions">
        <button className="primary-button" disabled={busy || !text.trim()} onClick={() => run('approve', text)}>
          <Check size={16} /> Duyệt
        </button>
        <button className="secondary-button" disabled={busy} onClick={() => run('redraft')}>
          <Sparkles size={16} /> Soạn giúp
        </button>
        {r.status !== 'ignored' ? (
          <button className="secondary-button" disabled={busy} onClick={() => run('ignore')}>
            <X size={16} /> Không phản hồi
          </button>
        ) : null}
      </div>
    </div>
  )
}
