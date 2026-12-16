'use client'

// Màn hình CHỦ QUÁN (SML-18). Không thuật ngữ SEO: chỉ "khách tìm thấy bạn", "việc đã làm", "chờ bạn duyệt", "giá trị nhận được".
// Thuần hiển thị: nhận OwnerViewData (thật từ /api/owner, hoặc minh hoạ demo=true luôn có nhãn).
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  Check,
  ClipboardCheck,
  CreditCard,
  Eye,
  FileText,
  Globe,
  Link2,
  MapPin,
  MapPinned,
  MessageSquareQuote,
  MessageSquareReply,
  Navigation,
  PenLine,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react'
import {
  estimateRoi,
  clampAssumptions,
  formatCount,
  formatMultiple,
  formatVnd,
  formatVndShort,
  pctChange,
  replyTimeText,
  type ResultMetric,
} from '@/lib/owner/math'
import type { OwnerApproval, OwnerViewData, TimelineItem } from '@/lib/owner/types'
import { Details, InfoTip } from '@/components/ui/info-tip'
import { OwlAssistant, OwlInlineDone } from '@/components/owner/owl-assistant'
import { decideAssistant, greetingFor } from '@/lib/owner/assistant'
import { REVIEW_INBOX_ENABLED as REVIEWS_ON } from '@/lib/features'

type Props = {
  data: OwnerViewData
  /** Duyệt 1 chạm. Không truyền (bản minh hoạ) thì nút chỉ báo đây là minh hoạ. */
  onApprove?: (a: OwnerApproval) => Promise<void>
  /** Chỉ hiện với owner/admin/superadmin: quay lại giao diện nhân viên. */
  staffBackHref?: string | null
  /** Lối tắt 1 chạm cho chủ tài khoản tự đăng ký (Kiểm tra hồ sơ, Đánh giá, Thứ hạng, Gói dịch vụ). */
  tools?: OwnerTool[]
}

export type OwnerTool = { key: 'audit' | 'reviews' | 'rank' | 'billing'; href: string; label: string }
const TOOL_ICON = { audit: ClipboardCheck, reviews: MessageSquareReply, rank: MapPinned, billing: CreditCard } as const

const METRICS: { key: ResultMetric; label: string; hint: string; icon: any }[] = [
  { key: 'views', label: 'Lượt khách nhìn thấy cơ sở', hint: 'trên Google Maps và Google Tìm kiếm', icon: Eye },
  { key: 'calls', label: 'Cuộc gọi', hint: 'bấm gọi từ hồ sơ Google', icon: Phone },
  { key: 'directions', label: 'Lượt hỏi đường tới cơ sở', hint: 'bấm “Chỉ đường”', icon: Navigation },
  { key: 'website', label: 'Lượt vào website', hint: 'bấm từ hồ sơ Google', icon: Globe },
]

const KIND_META: Record<TimelineItem['kind'], { icon: any; tone: string }> = {
  photo: { icon: Camera, tone: 'violet' },
  review_reply: { icon: MessageSquareQuote, tone: 'gold' },
  post: { icon: FileText, tone: 'violet' },
  profile_update: { icon: PenLine, tone: 'green' },
  rank_check: { icon: MapPin, tone: 'green' },
  audit: { icon: ClipboardCheck, tone: 'gold' },
}

const dateFmt = (iso: string) => {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const d = new Date(t + 7 * 3_600_000) // giờ VN
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const dayHeading = (iso: string) => {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : ''
}

function DemoTag() {
  return <span className="owner-demo-tag">Số liệu minh hoạ</span>
}

/** Màu thanh theo tỉ lệ đã phản hồi: xanh lá ≥ 80, xanh dương ≥ 50, còn lại san hô. */
function replyTone(pct: number): 'ok' | 'mid' | 'low' {
  return pct >= 80 ? 'ok' : pct >= 50 ? 'mid' : 'low'
}

function Delta({ cur, prev }: { cur: number; prev: number }) {
  const p = pctChange(cur, prev)
  if (p === null) return <span className="owner-delta flat">Chưa có kỳ trước</span>
  if (p === 0) return <span className="owner-delta flat">Giữ nguyên</span>
  const up = p > 0
  return (
    <span className={`owner-delta ${up ? 'up' : 'down'}`}>
      {up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {up ? '+' : ''}
      {p}%
    </span>
  )
}

function ResultsHero({ data }: { data: OwnerViewData }) {
  const r = data.results
  if (r.state === 'connected') {
    const reach = r.current.calls + r.current.directions
    return (
      <section className="owner-hero">
        <div className="owner-hero-head">
          <div>
            <p className="owner-eyebrow">
              Kết quả 4 tuần gần nhất · {r.periodLabel}
              <InfoTip label="Nguồn số liệu">
                Số liệu do Google ghi nhận cho hồ sơ của anh/chị ({r.previousLabel} so với {r.periodLabel}). Google cập nhật chậm khoảng 2–3 ngày nên kỳ này dừng trước hôm nay.
              </InfoTip>
              {data.demo && <DemoTag />}
            </p>
            <h2 className="owner-hero-title">
              {formatCount(r.current.views)} lượt khách đã nhìn thấy cơ sở, <em>{formatCount(reach)} người</em> gọi hoặc hỏi đường tới.
            </h2>
          </div>
        </div>
        <div className="owner-stats">
          {METRICS.map((m) => (
            <div key={m.key} className={`owner-stat ${m.key === 'calls' || m.key === 'directions' ? 'strong' : ''}`}>
              <div className="owner-stat-label"><m.icon size={16} /> <span>{m.label}</span></div>
              <div className="owner-stat-value">{formatCount(r.current[m.key])}</div>
              <Delta cur={r.current[m.key]} prev={r.previous[m.key]} />
              <div className="owner-stat-hint" title={m.hint}>Kỳ trước {formatCount(r.previous[m.key])}</div>
            </div>
          ))}
        </div>
        <p className="owner-stats-note">Mức thay đổi so với 4 tuần trước</p>
      </section>
    )
  }
  if (r.state === 'unavailable') {
    return (
      <section className="owner-hero owner-hero-quiet">
        <p className="owner-eyebrow">
          Kết quả từ Google
          <InfoTip>{r.reason} Chúng tôi không hiển thị số ước đoán ở đây; khi Google trả số liệu, mục này sẽ tự cập nhật.</InfoTip>
        </p>
        <h2 className="owner-hero-title small">Google chưa gửi số liệu cho hồ sơ này</h2>
      </section>
    )
  }
  return (
    <section className="owner-hero owner-hero-quiet">
      <p className="owner-eyebrow">Kết quả từ Google{data.demo && <DemoTag />}</p>
      <h2 className="owner-hero-title small">Kết nối Google để thấy khách tìm tới cơ sở</h2>
      <ul className="owner-trust-list">
        <li><ShieldCheck size={16} /> Luôn duyệt trước khi đăng</li>
        <li><ShieldCheck size={16} /> Ngắt kết nối bất cứ lúc nào</li>
        <li><ShieldCheck size={16} /> Chỉ chủ hồ sơ Google mới kết nối được</li>
      </ul>
      {data.demo ? (
        <span className="primary-button owner-cta" aria-disabled="true"><Link2 size={17} /> Kết nối Google (minh hoạ)</span>
      ) : (
        <a className="primary-button owner-cta" href={`/api/google-connect/start?client_id=${data.client.id}`}><Link2 size={17} /> Kết nối Google</a>
      )}
      <InfoTip label="Kết nối Google để làm gì">
        Để app lấy số liệu thật (lượt xem, cuộc gọi, hỏi đường, vào website) và đăng bài lên Maps giúp cơ sở. Khi chưa kết nối, chúng tôi không đưa ra con số nào.
      </InfoTip>
    </section>
  )
}

const approvalKey = (a: OwnerApproval) => (a.kind === 'photos' ? a.batchId : a.id)

function ApprovalCard({ a, onApprove, demo, clientId, onDone }: { a: OwnerApproval; onApprove?: Props['onApprove']; demo: boolean; clientId: string; onDone?: (key: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)
  const act = async () => {
    if (!onApprove) {
      setNote('Đây là bản minh hoạ. Ở trang thật, một chạm là xong — phần đăng lên Google để chúng tôi lo.')
      return
    }
    setBusy(true)
    setNote('')
    try {
      await onApprove(a)
      setDone(true)
      onDone?.(approvalKey(a))
    } catch (e: any) {
      setNote(e?.message || 'Chưa duyệt được, vui lòng thử lại.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className={`owner-approval ${done ? 'done' : ''}`}>
      {a.kind === 'autopost' ? (
        <>
          <div className="owner-approval-head">
            <span className="owner-chip gold"><FileText size={14} /> Bài đăng</span>
            <span className="owner-muted">soạn {dateFmt(a.createdAt)}</span>
          </div>
          {a.photoUrl && (
            <div className="owner-thumbs">
              <img src={a.photoUrl} alt="Ảnh của bài đăng" loading="lazy" />
            </div>
          )}
          <p className={`owner-approval-copy quote ${open ? 'open' : ''}`}>{a.caption}</p>
          {a.caption.length > 160 && (
            <button className="owner-link" onClick={() => setOpen((v) => !v)}>{open ? 'Thu gọn' : 'Đọc hết bài'}</button>
          )}
          <div className="owner-approval-actions">
            {a.approvalPath && !demo ? (
              <a className="primary-button" href={a.approvalPath}>
                <Check size={17} /> Xem và duyệt bài
              </a>
            ) : (
              <span className="owner-muted">Đây là bản minh hoạ.</span>
            )}
          </div>
        </>
      ) : a.kind === 'photos' ? (
        <>
          <div className="owner-approval-head">
            <span className="owner-chip violet"><Camera size={14} /> {a.count} ảnh mới</span>
            <span className="owner-muted">sẵn sàng lên Google Maps</span>
          </div>
          <div className="owner-thumbs">
            {a.thumbs.map((t, i) => (
              <img key={i} src={t} alt="Ảnh chờ duyệt" loading="lazy" />
            ))}
            {a.count > a.thumbs.length && <div className="owner-thumb-more">+{a.count - a.thumbs.length}</div>}
          </div>
          <p className="owner-approval-copy">Ảnh rõ, sáng, đúng mục. Duyệt một lần là lên hồ sơ.</p>
        </>
      ) : (
        <>
          <div className="owner-approval-head">
            <span className="owner-chip gold"><FileText size={14} /> Bài đăng</span>
            <span className="owner-muted">soạn {dateFmt(a.createdAt)}</span>
          </div>
          <h4 className="owner-approval-title">{a.title}</h4>
          <p className={`owner-approval-copy quote ${open ? 'open' : ''}`}>{a.preview}</p>
          {a.preview.length > 160 && (
            <button className="owner-link" onClick={() => setOpen((v) => !v)}>{open ? 'Thu gọn' : 'Đọc hết bài'}</button>
          )}
        </>
      )}
      {a.kind !== 'autopost' && <div className="owner-approval-actions">
        {done ? (
          <span className="owner-done"><Check size={16} /> {a.kind === 'photos' ? 'Đã duyệt — ảnh đang được đưa lên Google' : 'Đã duyệt — chúng tôi sẽ đăng đúng lịch'}</span>
        ) : (
          <button className="primary-button" onClick={act} disabled={busy}>
            <Check size={17} /> {busy ? 'Đang duyệt…' : a.kind === 'photos' ? 'Duyệt cả lô ảnh' : 'Duyệt bài này'}
          </button>
        )}
        {!done && !demo && <a className="owner-link" href={a.kind === 'photos' ? `/clients/${clientId}/photos` : `/contents/${a.id}`}>Xem / sửa trước</a>}
      </div>}
      {a.kind !== 'autopost' && note && <p className="owner-note">{note}</p>}
    </article>
  )
}

const ROI_KEY = (id: string) => `owner-roi:${id}`

function RoiCard({ data }: { data: OwnerViewData }) {
  const fallback = { conversionRate: data.roiDefaults.conversionRate, avgOrderValue: data.roiDefaults.avgOrderValue }
  const [conv, setConv] = useState(String(Math.round(fallback.conversionRate * 100)))
  const [aov, setAov] = useState(String(fallback.avgOrderValue))
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ROI_KEY(data.client.id)) || 'null')
      if (saved && typeof saved === 'object') {
        if (saved.conv) setConv(String(saved.conv))
        if (saved.aov) setAov(String(saved.aov))
      }
    } catch {}
  }, [data.client.id])
  useEffect(() => {
    try {
      localStorage.setItem(ROI_KEY(data.client.id), JSON.stringify({ conv, aov }))
    } catch {}
  }, [conv, aov, data.client.id])

  const a = clampAssumptions({ conversionRate: Number(conv) / 100, avgOrderValue: Number(String(aov).replace(/\D/g, '')) }, fallback)
  const r = data.results
  const est = useMemo(
    () => estimateRoi(r.state === 'connected' ? r.current : null, r.state === 'connected' ? r.previous : null, a, data.plan.monthlyPrice),
    [r, a.conversionRate, a.avgOrderValue, data.plan.monthlyPrice],
  )
  const reset = () => {
    setConv(String(Math.round(fallback.conversionRate * 100)))
    setAov(String(fallback.avgOrderValue))
  }

  return (
    <section className="owner-card owner-roi">
      <p className="owner-eyebrow">
        Ước tính tiền vào thêm · 4 tuần gần nhất
        <InfoTip align="end">
          Đây là ước tính, không phải doanh thu thật. Chúng tôi cố ý tính thấp: chỉ phần lượt gọi và hỏi đường tăng thêm so với kỳ trước, số khách làm tròn xuống, không tính lượt xem và website.
        </InfoTip>
        {data.demo && <DemoTag />}
      </p>
      {est.ok ? (
        <>
          <h3 className="owner-big">Khoảng <span className="owner-gold">{formatVndShort(est.revenue)}</span> doanh thu thêm</h3>
          <p className="owner-formula">
            <span>{formatCount(est.extraActions)} lượt gọi &amp; hỏi đường <em>tăng thêm</em></span>
            <span>× {Math.round(a.conversionRate * 100)}% thành khách</span>
            <span>= {formatCount(est.extraCustomers)} khách</span>
            <span>× {formatVnd(a.avgOrderValue)}</span>
          </p>
          {est.vsPlan !== null && est.vsPlan >= 1 && (
            <p className="owner-lead">≈ {formatMultiple(est.vsPlan)} lần chi phí gói mỗi tháng</p>
          )}
        </>
      ) : (
        <>
          <h3 className="owner-big small">
            {est.reason === 'no_growth'
              ? 'Kỳ này lượt gọi và hỏi đường chưa tăng so với kỳ trước'
              : est.reason === 'no_baseline'
                ? 'Cần thêm một kỳ số liệu để so sánh'
                : 'Sẽ có ước tính khi kết nối Google'}
          </h3>
          <p className="owner-lead">
            {est.reason === 'no_growth' ? 'Chưa tăng thì chưa ước tính.' : 'Cần số liệu Google của cả hai kỳ.'}
          </p>
        </>
      )}
      <Details summary="Giả định (sửa được)" className="owner-assumptions-fold">
      <div className="owner-assumptions">
        <p className="owner-assumptions-title">Mặc định cho ngành {data.roiDefaults.label.toLowerCase()}</p>
        <label>
          <span>Cứ 100 lượt gọi/hỏi đường thì có bao nhiêu khách tới mua?</span>
          <div className="owner-input"><input inputMode="numeric" value={conv} onChange={(e) => setConv(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} /><em>khách</em></div>
        </label>
        <label>
          <span>Mỗi khách thường chi khoảng</span>
          <div className="owner-input"><input inputMode="numeric" value={formatCount(Number(String(aov).replace(/\D/g, '')) || 0)} onChange={(e) => setAov(e.target.value.replace(/\D/g, '').slice(0, 10))} /><em>đ</em></div>
        </label>
        <button className="owner-link" onClick={reset}>Về mặc định</button>
      </div>
      </Details>
    </section>
  )
}

function Standing({ data }: { data: OwnerViewData }) {
  if (!data.standing?.length) return null
  return (
    <section className="owner-card">
      <p className="owner-eyebrow">
        Vị trí khi khách tìm gần cơ sở
        {data.standing[0]?.scannedAt && <InfoTip align="end">Khảo sát ngày {dateFmt(data.standing[0].scannedAt)}, tại các con phố quanh cơ sở.</InfoTip>}
        {data.demo && <DemoTag />}
      </p>
      <div className="owner-standing">
        {data.standing.map((s) => (
          <div key={s.keyword} className="owner-standing-item">
            <div className="owner-rank-badge" data-top={s.rank !== null && s.rank <= 3 ? 'yes' : 'no'}>
              {s.rank !== null && s.rank <= 20 ? <>#{s.rank}</> : '—'}
            </div>
            <div>
              <p className="owner-standing-sentence">{s.sentence}</p>
              {s.coverage && <p className="owner-muted">{s.coverage}</p>}
            </div>
            {s.rivals.length > 0 && (
              <div className="owner-rivals">
                {s.rivals.map((r) => (
                  <div key={r.name} className={`owner-rival ${r.isYou ? 'you' : ''}`}>
                    <span className="owner-rival-name">{r.isYou ? `${r.name} (cơ sở của anh/chị)` : r.name}</span>
                    {r.rating !== null && <span className="owner-rival-rating"><Star size={12} aria-hidden /> {r.rating.toFixed(1).replace('.', ',')}</span>}
                    <span className="owner-rival-meta">
                      {[
                        r.reviews !== null ? `${formatCount(r.reviews)} đánh giá` : null,
                        r.rank !== null ? `thường đứng thứ ${r.rank}` : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

function Reviews({ data }: { data: OwnerViewData }) {
  const rv = data.reviews
  if (!rv) return null
  const h = rv.health
  const time = replyTimeText(h.avgReplyHours)
  return (
    <section className="owner-card">
      <p className="owner-eyebrow">
        Đánh giá · 30 ngày qua
        <InfoTip>Phản hồi nhanh và đầy đủ giúp khách mới yên tâm chọn cơ sở, đồng thời thể hiện sự chăm sóc khách hàng.</InfoTip>
        {data.demo && <DemoTag />}
      </p>
      <div className="owner-reviews">
        {rv.rating !== null && (
          <div className="owner-rating">
            <div className="owner-rating-num">{rv.rating.toFixed(1).replace('.', ',')}</div>
            <div className="owner-rating-side">
              <div className="owner-stars" aria-label={`${rv.rating} sao`}>
                {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={16} className={i <= Math.round(rv.rating!) ? 'on' : ''} />)}
              </div>
              {rv.total !== null && <div className="owner-muted">{formatCount(rv.total)} đánh giá trên Google</div>}
            </div>
          </div>
        )}
        {h.repliedPct !== null && (
          <div className="owner-reply">
            <div className="owner-reply-head">
              <span>Đã phản hồi{h.waiting > 0 ? ` · còn ${h.waiting} đang soạn` : ''}</span>
              <strong className={`mb-${replyTone(h.repliedPct)}`}>{h.repliedPct}%</strong>
            </div>
            <div className={`mbar-track mb-${replyTone(h.repliedPct)}`} role="meter" aria-label="Tỉ lệ đã phản hồi" aria-valuemin={0} aria-valuemax={100} aria-valuenow={h.repliedPct}><i style={{ width: `${Math.min(100, Math.max(2, h.repliedPct))}%` }} /></div>
          </div>
        )}
        <div className="owner-review-facts">
          <div><strong>{h.newCount}</strong><span>đánh giá mới{h.newAvgRating !== null ? `, trung bình ${h.newAvgRating.toFixed(1).replace('.', ',')} sao` : ''}</span></div>
          <div><strong>{time || '—'}</strong><span>{time ? 'thời gian phản hồi TB' : 'chưa đủ dữ liệu'}</span></div>
        </div>
      </div>
    </section>
  )
}

function Timeline({ data }: { data: OwnerViewData }) {
  const [limit, setLimit] = useState(8)
  const items = data.timeline.slice(0, limit)
  const groups: { day: string; items: TimelineItem[] }[] = []
  for (const it of items) {
    const day = dayHeading(it.at)
    const g = groups[groups.length - 1]
    if (g && g.day === day) g.items.push(it)
    else groups.push({ day, items: [it] })
  }
  return (
    <section className="owner-card">
      <p className="owner-eyebrow">Việc đã làm cho anh/chị{data.demo && <DemoTag />}</p>
      {groups.length === 0 ? (
        <p className="owner-empty">Việc đầu tiên sẽ hiện ở đây.</p>
      ) : (
        <div className="owner-timeline">
          {groups.map((g) => (
            <div key={g.day} className="owner-tl-day">
              <div className="owner-tl-date">{g.day}</div>
              {g.items.map((it) => {
                const meta = KIND_META[it.kind]
                return (
                  <div key={it.id} className="owner-tl-item">
                    <div className={`owner-tl-icon ${meta.tone}`}><meta.icon size={15} /></div>
                    <div className="owner-tl-body">
                      <div className="owner-tl-title">
                        {it.title}
                        {it.rating ? <span className="owner-tl-rating"><Star size={12} /> {it.rating}</span> : null}
                      </div>
                      {it.detail && <p className="owner-tl-detail">{it.detail}</p>}
                      {it.thumb && (
                        <img className="owner-tl-thumb" src={it.thumb} alt="Ảnh đã đăng" loading="lazy" />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
          {data.timeline.length > limit && (
            <button className="secondary-button owner-more" onClick={() => setLimit((n) => n + 12)}>Xem thêm {data.timeline.length - limit} việc</button>
          )}
        </div>
      )}
    </section>
  )
}

/** Trợ lý Bản đồ: trạng thái lấy từ dữ liệu thật (xem lib/owner/assistant.ts). */
function AssistantCard({ data, doneKeys }: { data: OwnerViewData; doneKeys: ReadonlySet<string> }) {
  // Việc đã duyệt trong phiên này không còn tính là "chờ duyệt": Cú Tinh Anh chuyển sang sắc thái mới ngay tại chỗ.
  const live = useMemo(() => ({ ...data, approvals: data.approvals.filter((a) => !doneKeys.has(approvalKey(a))) }), [data, doneKeys])
  const plan = useMemo(() => decideAssistant(live, { reviewsEnabled: REVIEWS_ON && !data.demo }), [live, data.demo])
  const [greeting, setGreeting] = useState<string | undefined>(undefined)
  useEffect(() => setGreeting(greetingFor(new Date())), [])
  // Vừa hết việc chờ duyệt trong phiên: nói lời xác nhận và chạy vòng sáng một lần
  const prevMood = useRef(plan.mood)
  const [finished, setFinished] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  useEffect(() => {
    if (prevMood.current === 'attention' && plan.mood !== 'attention') {
      setFinished(true)
      setCelebrate(true)
      const t = window.setTimeout(() => setCelebrate(false), 1400)
      prevMood.current = plan.mood
      return () => window.clearTimeout(t)
    }
    if (plan.mood === 'attention') setFinished(false)
    prevMood.current = plan.mood
  }, [plan.mood])
  const lead = finished && plan.mood !== 'attention' ? <span>Đã duyệt xong. </span> : null
  const body = plan.segments.map((s, i) => (s.bold ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))
  const id = data.client.id
  if (plan.mood === 'attention') {
    const toApprovals = () => {
      const el = document.getElementById('owner-approvals')
      if (!el) return
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    }
    const onlyAuto =
      plan.target !== 'reviews' && live.approvals.length === 1 && live.approvals[0].kind === 'autopost' && live.approvals[0].approvalPath
        ? live.approvals[0].approvalPath
        : null
    const approvalsCta = onlyAuto ? { label: 'Duyệt ngay', href: onlyAuto } : { label: 'Duyệt ngay', onClick: toApprovals }
    return (
      <OwlAssistant
        mood="attention"
        greeting={greeting}
        cta={plan.target === 'reviews' ? { label: 'Duyệt ngay', href: `/clients/${id}/reviews` } : approvalsCta}
        note="Chỉ mất 15 giây"
      >
        {body}
      </OwlAssistant>
    )
  }
  if (plan.mood === 'action') {
    return (
      <OwlAssistant mood="action" celebrate={celebrate} cta={{ label: 'Mở làm ngay', href: `/tasks?task=${plan.taskId}` }}>
        {lead}
        {body}
      </OwlAssistant>
    )
  }
  return (
    <OwlAssistant mood="calm" celebrate={celebrate} chip="Đang theo dõi liên tục">
      {lead}
      {body}
    </OwlAssistant>
  )
}

export function OwnerView({ data, onApprove, staffBackHref, tools }: Props) {
  const [doneKeys, setDoneKeys] = useState<ReadonlySet<string>>(() => new Set())
  const markDone = (key: string) => setDoneKeys((prev) => new Set(prev).add(key))
  const allApproved = data.approvals.length > 0 && data.approvals.every((a) => doneKeys.has(approvalKey(a)))
  const remainingCount = data.approvals.filter((a) => !doneKeys.has(approvalKey(a))).length
  const greetingName = data.client.name
  const g = new Date(new Date(data.generatedAt).getTime() + 7 * 3_600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const updated = `${pad(g.getUTCHours())}:${pad(g.getUTCMinutes())}, ${pad(g.getUTCDate())}/${pad(g.getUTCMonth() + 1)}`
  return (
    <div className="owner-page">
      {data.demo && (
        <div className="owner-demo-banner" role="note">
          <Sparkles size={16} /> <strong>Bản minh hoạ.</strong> Số liệu mẫu, không phải của cơ sở nào.
        </div>
      )}
      <header className="owner-header">
        <div className="owner-header-row">
          <p className="owner-eyebrow">Tổng quan thương hiệu · cập nhật {updated}</p>
          {staffBackHref && (
            <Link href={staffBackHref} className="secondary-button owner-staff-back">Về trang làm việc</Link>
          )}
        </div>
        <h1 className="owner-title">{greetingName}</h1>
      </header>

      <AssistantCard data={data} doneKeys={doneKeys} />

      <ResultsHero data={data} />

      <Link href={data.demo ? '/report-preview' : `/clients/${data.client.id}/monthly-report`} className="owner-card owner-report-link" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, textDecoration: 'none', color: 'inherit', padding: '18px 22px' }}>
        <span><strong>Báo cáo tháng</strong><br /><span className="owner-muted">Khách liên hệ, đánh giá, thứ hạng, một màn hình, so với tháng trước.</span></span>
        <span className="owner-link">Xem →</span>
      </Link>

      {tools && tools.length > 0 && !data.demo && (
        <nav className="module-grid owner-tools" aria-label="Công cụ cho cơ sở" style={{ marginTop: 0 }}>
          {tools.map((t) => {
            const Icon = TOOL_ICON[t.key]
            return (
              <Link key={t.key} href={t.href} className="module-tile" style={{ textDecoration: 'none' }}>
                <Icon size={18} /> <span>{t.label}</span>
              </Link>
            )
          })}
        </nav>
      )}

      <section className="owner-card owner-approvals" id="owner-approvals">
        <p className="owner-eyebrow">
          Chờ anh/chị duyệt
          {remainingCount > 0 && <span className="count-chip">{remainingCount}</span>}
          {data.demo && <DemoTag />}
        </p>
        {data.approvals.length === 0 ? (
          <p className="owner-empty compact"><Check size={16} /> Không có gì cần duyệt.</p>
        ) : (
          <div className="owner-approval-list">
            {data.approvals.map((a) => (
              <ApprovalCard key={approvalKey(a)} a={a} onApprove={onApprove} demo={data.demo} clientId={data.client.id} onDone={markDone} />
            ))}
          </div>
        )}
        {allApproved && <OwlInlineDone>Đã duyệt xong. Anh/chị không còn bài đăng hay ảnh nào chờ duyệt.</OwlInlineDone>}
      </section>

      <RoiCard data={data} />

      <div className="owner-grid">
        <Reviews data={data} />
        <Standing data={data} />
      </div>

      <Timeline data={data} />

      <p className="owner-trust">
        <ShieldCheck size={15} /> Số thật từ Google · chỉ mục “Ước tính” là ước tính
        <InfoTip align="end">Số liệu kết quả lấy trực tiếp từ Google; việc đã làm lấy từ nhật ký công việc. Chỉ mục “Ước tính tiền vào thêm” là ước tính, và đã ghi rõ giả định.</InfoTip>
      </p>
    </div>
  )
}

