'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { EmptyState, InfoTip, SectionTitle } from '@/components/ui/info-tip'
import { Check, Copy, ExternalLink, Link2, MessageSquareReply, RefreshCw, Sparkles, Star, Undo2, X } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { DONE_FOR_YOU_ENABLED, REVIEW_INBOX_ENABLED } from '@/lib/features'
import { isStaffManaged } from '@/lib/billing/plans'

type Review = {
  id: string
  source: string
  gbp_review_name: string | null
  author_name: string | null
  rating: number
  review_text: string | null
  reviewed_at: string | null
  relative_time: string | null
  owner_reply: string | null
  sentiment: string | null
  urgency: 'high' | 'normal' | 'low'
  topics: string[]
  ai_summary: string | null
  draft_reply: string | null
  draft_warnings: string[]
  final_reply: string | null
  approved_via: string | null
  status: string
  posted_at: string | null
  gbp_reply_state: string | null
  post_error: string | null
}

type Inbox = {
  reviews: Review[]
  counts: Record<string, number>
  urgent_open: number
  state: { last_checked_at: string | null; last_source: string | null; last_error: string | null; gbp_synced_at: string | null } | null
  plan: string
  entitlement: { frequency: string; autoDraft: boolean; monthlyDrafts: number; ownerLink: boolean; postViaMake: boolean; manualChecksPerMonth: number; metered: boolean }
  drafts_used: number
  manual_checks_used: number
  make_ready: boolean
  owner_link_path: string | null
  client_name: string
  maps_link: string | null
}

const STATUS_LABEL: Record<string, string> = {
  new: 'Mới',
  drafted: 'Có bản nháp',
  approved: 'Đã duyệt',
  posting: 'Đang đăng',
  posted: 'Đã đăng lên Google',
  manual_copied: 'Đã dán tay',
  ignored: 'Bỏ qua',
  replied_elsewhere: 'Chủ đã tự phản hồi',
  failed: 'Đăng lỗi',
}
const FREQ_LABEL: Record<string, string> = { none: 'không tự kiểm tra', weekly: 'kiểm tra hàng tuần', daily: 'kiểm tra hàng ngày' }
const URGENCY: Record<string, { label: string; color: string }> = {
  high: { label: 'Khẩn', color: 'var(--danger)' },
  normal: { label: 'Bình thường', color: 'var(--warning)' },
  low: { label: 'Thấp', color: 'var(--success)' },
}

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '')

function Stars({ n }: { n: number }) {
  return (
    <span aria-label={`${n} sao`} style={{ display: 'inline-flex', gap: 1 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={14} fill={i <= n ? '#f59e0b' : 'none'} color={i <= n ? '#f59e0b' : 'rgb(154 163 194 / 0.35)'} />
      ))}
    </span>
  )
}

export default function ClientReviewsPage() {
  const { showToast } = useToast()
  const params = useParams<{ id: string }>()
  const clientId = params.id
  const [view, setView] = useState<'open' | 'done' | 'all'>('open')
  const [data, setData] = useState<Inbox | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [onlyUrgent, setOnlyUrgent] = useState(false)
  const [ownerLink, setOwnerLink] = useState('')
  // Link duyệt cho chủ quán là công cụ của nhân viên; chủ quán tự dùng app không cần thấy.
  const [isStaff, setIsStaff] = useState(false)
  useEffect(() => {
    fetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setIsStaff(!!d?.profile?.is_superadmin))
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    const res = await fetch(`/api/reviews?client_id=${clientId}&view=${view}`)
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Không tải được hộp thư review')
    setData(json)
    if (json.owner_link_path) setOwnerLink(`${window.location.origin}${json.owner_link_path}`)
  }, [clientId, view])

  useEffect(() => {
    if (!REVIEW_INBOX_ENABLED) {
      setLoading(false)
      return
    }
    setLoading(true)
    load()
      .then(() => setError(''))
      .catch((e) => setError(e.message || 'Có lỗi xảy ra'))
      .finally(() => setLoading(false))
  }, [load])

  const list = useMemo(() => (data?.reviews || []).filter((r) => !onlyUrgent || r.urgency === 'high'), [data, onlyUrgent])

  async function refresh(fetchNow: boolean) {
    setBusy(fetchNow ? 'fetch' : 'import')
    try {
      const res = await fetch('/api/reviews/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, fetch: fetchNow }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Không cập nhật được')
      const n = (json.new_reviews ?? 0) + (json.imported ?? 0)
      showToast(n ? `Có ${n} review mới` : 'Không có review mới')
      await load()
    } catch (e: any) {
      showToast(e.message || 'Có lỗi xảy ra')
    } finally {
      setBusy(null)
    }
  }

  async function getOwnerLink(rotate: boolean) {
    setBusy('link')
    try {
      const res = await fetch('/api/reviews/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, rotate }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Không tạo được link')
      const url = `${window.location.origin}${json.path}`
      setOwnerLink(url)
      await navigator.clipboard.writeText(url).catch(() => {})
      showToast(rotate ? 'Đã tạo link mới (link cũ hết hiệu lực) và sao chép' : 'Đã sao chép link duyệt')
    } catch (e: any) {
      showToast(e.message || 'Có lỗi xảy ra')
    } finally {
      setBusy(null)
    }
  }

  async function act(review: Review, action: string, extra: { text?: string; instruction?: string } = {}) {
    setBusy(review.id + action)
    try {
      const res = await fetch('/api/reviews/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ review_id: review.id, action, ...extra }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Không thực hiện được')
      if (json.warnings?.length) showToast(json.warnings[0])
      else showToast('Đã cập nhật')
      setData((d) => (d ? { ...d, reviews: d.reviews.map((r) => (r.id === review.id && json.review ? json.review : r)) } : d))
      return true
    } catch (e: any) {
      showToast(e.message || 'Có lỗi xảy ra')
      return false
    } finally {
      setBusy(null)
    }
  }

  if (!REVIEW_INBOX_ENABLED) {
    return (
      <Card>
        <div className="empty-note">Hộp thư review đang tắt.</div>
      </Card>
    )
  }
  if (loading && !data) {
    return (
      <Card>
        <div className="empty-note">Đang tải hộp thư review…</div>
      </Card>
    )
  }
  if (error) {
    return (
      <Card>
        <div className="empty-note error">{error}</div>
      </Card>
    )
  }
  if (!data) return null

  const ent = data.entitlement
  const openCount = ['new', 'drafted', 'approved', 'posting', 'failed'].reduce((s, k) => s + (data.counts[k] || 0), 0)
  const autoPost = ent.postViaMake && data.make_ready

  return (
    <>
      <Card>
        <div className="section-head">
          <div>
            <h2>
              Hộp thư
              <InfoTip>
                Gói hiện tại: {FREQ_LABEL[ent.frequency] || ent.frequency}
                {ent.autoDraft ? ', tự soạn nháp' : ''}.{ent.metered ? ` Đã dùng ${data.drafts_used}/${ent.monthlyDrafts} lượt soạn nháp AI tháng này.` : ''}
                {data.state?.last_checked_at
                  ? ` Lần kiểm tra gần nhất: ${fmt(data.state.last_checked_at)} (${data.state.last_source || 'không rõ nguồn'})${data.state.gbp_synced_at ? ` · đồng bộ Google: ${fmt(data.state.gbp_synced_at)}` : ''}.`
                  : ''}{' '}
                {autoPost
                  ? 'Phản hồi đã duyệt sẽ được đăng lên Google tự động (thường trong ngày); Google có thể kiểm duyệt vài phút đến vài giờ.'
                  : 'Phản hồi đã duyệt: bấm "Sao chép" rồi dán vào ô trả lời trên Google Maps, sau đó bấm "Đã dán".'}
              </InfoTip>
            </h2>
            <div className="home-stats" style={{ marginTop: 10 }}>
              <span className="home-stat">
                <b>{openCount}</b> cần xử lý
              </span>
              {data.urgent_open ? (
                <span className="home-stat warn">
                  <b>{data.urgent_open}</b> khẩn
                </span>
              ) : null}
              {ent.metered ? (
                <span className="home-stat">
                  AI <b>{data.drafts_used}/{ent.monthlyDrafts}</b>
                </span>
              ) : null}
            </div>
            {data.state?.last_error ? <p className="empty-note error">Lỗi lần trước: {data.state.last_error}</p> : null}
          </div>
          <Link href={`/clients/${clientId}`} className="text-button">
            Về doanh nghiệp
          </Link>
        </div>

        <div className="hero-actions" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <button className="secondary-button" disabled={!!busy} onClick={() => refresh(false)}>
            <RefreshCw size={16} /> {busy === 'import' ? 'Đang cập nhật…' : 'Cập nhật đánh giá từ lần kiểm tra'}
          </button>
          {ent.manualChecksPerMonth > 0 ? (
            <button className="primary-button" disabled={!!busy || (ent.metered && data.manual_checks_used >= ent.manualChecksPerMonth)} onClick={() => refresh(true)}>
              <RefreshCw size={16} /> {busy === 'fetch' ? 'Đang kiểm tra…' : (ent.metered ? `Kiểm tra ngay · còn ${Math.max(0, ent.manualChecksPerMonth - data.manual_checks_used)}` : 'Kiểm tra ngay')}
            </button>
          ) : null}
          {data.maps_link ? (
            <a className="secondary-button" href={data.maps_link} target="_blank" rel="noreferrer">
              <ExternalLink size={16} /> Mở Google Maps
            </a>
          ) : null}
        </div>


        {ent.ownerLink && isStaff ? (
          <div style={{ marginTop: 12 }}>
            <SectionTitle as="h3" title="Link duyệt cho chủ quán" info="Chủ quán mở link để duyệt câu trả lời, không cần đăng nhập." />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input readOnly value={ownerLink} placeholder="Chưa tạo link" style={{ flex: 1, minWidth: 200 }} />
              <button className="secondary-button" disabled={!!busy} onClick={() => getOwnerLink(false)}>
                <Copy size={16} /> {ownerLink ? 'Sao chép' : 'Tạo link'}
              </button>
              {ownerLink ? (
                <button className="secondary-button" disabled={!!busy} onClick={() => getOwnerLink(true)}>
                  <Link2 size={16} /> Đổi link
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Card>

      <Card>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <div className="seg" role="tablist" aria-label="Lọc đánh giá">
            {(['open', 'done', 'all'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
                {v === 'open' ? 'Cần xử lý' : v === 'done' ? 'Đã xong' : 'Tất cả'}
              </button>
            ))}
          </div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto', fontSize: 14 }}>
            <input type="checkbox" checked={onlyUrgent} onChange={(e) => setOnlyUrgent(e.target.checked)} /> Chỉ review khẩn
          </label>
        </div>
        {list.length === 0 ? (
          <EmptyState text={view === 'open' ? 'Không có đánh giá cần xử lý.' : 'Chưa có đánh giá.'} />
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {list.map((r) => (
              <ReviewCard key={r.id} r={r} busy={busy} autoPost={autoPost} canDraft={!ent.metered || data.drafts_used < ent.monthlyDrafts} managed={DONE_FOR_YOU_ENABLED && isStaffManaged(data.plan)} onAct={act} />
            ))}
          </div>
        )}
      </Card>
    </>
  )
}

function ReviewCard({
  r,
  busy,
  autoPost,
  canDraft,
  managed,
  onAct,
}: {
  r: Review
  busy: string | null
  autoPost: boolean
  canDraft: boolean
  managed: boolean
  onAct: (r: Review, action: string, extra?: { text?: string; instruction?: string }) => Promise<boolean>
}) {
  const { showToast } = useToast()
  const initial = r.final_reply ?? r.draft_reply ?? ''
  const [text, setText] = useState(initial)
  const [instruction, setInstruction] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => setText(r.final_reply ?? r.draft_reply ?? ''), [r.final_reply, r.draft_reply])
  const open = ['new', 'drafted', 'approved', 'failed'].includes(r.status)
  const dirty = text !== initial
  const u = URGENCY[r.urgency] || URGENCY.normal
  const isBusy = (a: string) => busy === r.id + a

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      showToast('Đã sao chép. Dán vào ô trả lời review trên Google rồi bấm "Đã dán".')
    } catch {
      showToast('Không sao chép được, hãy chọn và copy bằng tay')
    }
  }

  return (
    <div style={{ border: '1px solid var(--border)', background: 'var(--surface-2)', borderLeft: `4px solid ${u.color}`, borderRadius: 10, padding: 14 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Stars n={r.rating} />
        <strong>{r.author_name || 'Khách'}</strong>
        <span style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>{r.relative_time || (r.reviewed_at ? fmt(r.reviewed_at) : '')}</span>
        <span style={{ fontSize: 12, color: u.color, border: `1px solid ${u.color}`, borderRadius: 999, padding: '1px 8px' }}>{u.label}</span>
        <span style={{ fontSize: 12, background: 'rgb(255 255 255 / 0.06)', borderRadius: 999, padding: '1px 8px' }}>{STATUS_LABEL[r.status] || r.status}</span>
        {r.topics?.length ? <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{r.topics.join(' · ')}</span> : null}
      </div>
      <p style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{r.review_text || <em style={{ color: 'var(--muted-foreground)' }}>Khách chỉ chấm sao, không viết nội dung.</em>}</p>
      {r.ai_summary ? <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: '0 0 8px' }}>Tóm tắt: {r.ai_summary}</p> : null}

      {r.owner_reply ? (
        <div style={{ background: 'var(--success-soft)', borderRadius: 8, padding: 10, fontSize: 14, marginBottom: 8 }}>
          <strong>Phản hồi đang hiện trên Google:</strong> {r.owner_reply}
          {r.gbp_reply_state && r.gbp_reply_state !== 'APPROVED' ? ` (Google: ${r.gbp_reply_state})` : ''}
        </div>
      ) : null}
      {r.status === 'posted' && !r.owner_reply ? (
        <p style={{ fontSize: 13, color: 'var(--success)' }}>Đã đăng {r.posted_at ? fmt(r.posted_at) : ''}{r.gbp_reply_state ? ` — Google: ${r.gbp_reply_state}` : ''}</p>
      ) : null}
      {r.post_error ? <p className="empty-note error">Lỗi đăng: {r.post_error}</p> : null}
      {r.draft_warnings?.length ? (
        <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 13, color: 'var(--warning)' }}>
          {r.draft_warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}

      {open || r.status === 'manual_copied' || r.status === 'posted' ? (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          readOnly={!open || managed}
          rows={Math.min(8, Math.max(3, Math.ceil(text.length / 90)))}
          placeholder={open ? 'Chưa có bản nháp. Bấm "Soạn bằng AI" hoặc tự viết phản hồi…' : ''}
          style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--background)', color: 'inherit', fontSize: 14, fontFamily: 'inherit' }}
        />
      ) : null}
      {managed ? (
        <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginTop: 8 }}>Gói Làm hộ: đội ngũ của chúng tôi soạn, duyệt và đăng phản hồi này thay bạn, bạn không cần làm gì.</p>
      ) : null}
      <div style={{ display: managed ? 'none' : 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
        {open ? (
          <>
            {!text.trim() ? (
              <button
                className="primary-button"
                disabled={!!busy || !canDraft}
                title={canDraft ? '' : 'Đã hết lượt soạn nháp AI tháng này'}
                onClick={() => onAct(r, 'redraft', { instruction: instruction || undefined })}
              >
                <Sparkles size={16} /> {isBusy('redraft') ? 'Đang soạn…' : 'Soạn bằng AI'}
              </button>
            ) : r.status !== 'approved' ? (
              <button className="primary-button" disabled={!!busy} onClick={() => onAct(r, 'approve', { text })}>
                <Check size={16} /> Duyệt
              </button>
            ) : dirty ? (
              <button className="primary-button" disabled={!!busy} onClick={() => onAct(r, 'approve', { text })}>
                <Check size={16} /> Duyệt bản đã sửa
              </button>
            ) : !autoPost ? (
              copied ? (
                <button className="primary-button" disabled={!!busy} onClick={() => onAct(r, 'copied', { text })}>
                  <MessageSquareReply size={16} /> Đã dán lên Google
                </button>
              ) : (
                <button className="primary-button" onClick={copy}>
                  <Copy size={16} /> Sao chép
                </button>
              )
            ) : null}
            <button className="secondary-button" disabled={!!busy} onClick={() => onAct(r, 'ignore')}>
              <X size={16} /> Bỏ qua
            </button>
            <details className="review-more" style={{ flexBasis: '100%' }}>
              <summary style={{ cursor: 'pointer', color: 'var(--muted-foreground)', fontSize: 13.5 }}>Thêm</summary>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {text.trim() ? (
                  <button
                    className="secondary-button"
                    disabled={!!busy || !canDraft}
                    title={canDraft ? '' : 'Đã hết lượt soạn nháp AI tháng này'}
                    onClick={() => onAct(r, 'redraft', { instruction: instruction || undefined })}
                  >
                    <Sparkles size={16} /> {isBusy('redraft') ? 'Đang soạn…' : 'Soạn lại'}
                  </button>
                ) : null}
                {dirty ? (
                  <button className="secondary-button" disabled={!!busy} onClick={() => onAct(r, 'save', { text })}>
                    Lưu nháp
                  </button>
                ) : null}
                {r.status === 'approved' ? (
                  <button className="secondary-button" disabled={!!busy} onClick={() => onAct(r, 'unapprove')}>
                    <Undo2 size={16} /> Bỏ duyệt
                  </button>
                ) : null}
                {text.trim() && (autoPost || copied || dirty || r.status !== 'approved') ? (
                  <button className="secondary-button" onClick={copy}>
                    <Copy size={16} /> Sao chép
                  </button>
                ) : null}
                {(copied || (r.status === 'approved' && !autoPost)) && !(r.status === 'approved' && !dirty && !autoPost && copied) ? (
                  <button className="secondary-button" disabled={!!busy || !text.trim()} onClick={() => onAct(r, 'copied', { text })}>
                    <MessageSquareReply size={16} /> Đã dán lên Google
                  </button>
                ) : null}
              </div>
              <input
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                maxLength={300}
                placeholder="Ghi chú cho AI khi soạn lại (không bắt buộc), vd: nhắc đã thay nhân viên ca tối"
                style={{ width: '100%', marginTop: 8, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--background)', color: 'inherit', fontSize: 13 }}
              />
            </details>
          </>
        ) : r.status !== 'posting' ? (
          <button className="secondary-button" disabled={!!busy} onClick={() => onAct(r, 'reopen')}>
            <Undo2 size={16} /> Mở lại
          </button>
        ) : null}
      </div>
      {r.status === 'approved' && autoPost && !r.gbp_review_name ? (
        <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 6 }}>Đang chờ hệ thống đồng bộ với Google Maps. Nếu quá 1 ngày chưa đăng, hãy sao chép và dán tay.</p>
      ) : null}
    </div>
  )
}
