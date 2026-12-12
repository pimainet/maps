'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalendarCheck, Globe, MapPinned, MessagesSquare, Waypoints } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { InfoTip, SectionTitle } from '@/components/ui/info-tip'
import {
  INVEST_REASONS,
  PLAN_COPY,
  PLAN_LABEL,
  POPULAR_BADGE,
  POPULAR_PLAN,
  PROMO_ACCESS_MONTHS,
  PROMO_BANNER,
  PROMO_PAID_MONTHS,
  dailyEquivalentDisplay,
  isPaidPlan,
  roiLine,
  type InvestReason,
  type PaidPlan,
} from '@/lib/billing/plans'

type Catalog = { plan: PaidPlan; label: string; monthly: number; effective_monthly: number; entitlements: any; prices: { months: number; paid_months: number; amount: number }[] }
type PlanInfo = { plan: string; label: string; period_end: string | null; scheduled: { plan: string; start: string } | null; catalog: Catalog[] }
type Transfer = { bank_id: string; account_no: string; account_name: string; amount: number; content: string; qr_url: string }
type Order = { order_code: number; plan: string; period_months: number; amount_vnd: number; paid_amount_vnd?: number | null; status: string; created_at: string; paid_at: string | null; expires_at?: string; receipt_no?: string | null; transfer?: Transfer }

const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ'
const PLAN_NAME: Record<string, string> = PLAN_LABEL
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '')

const WHY_ICON: Record<InvestReason['id'], typeof MapPinned> = {
  map: MapPinned,
  fanpage: MessagesSquare,
  website: Globe,
  together: Waypoints,
  habit: CalendarCheck,
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Chờ chuyển khoản',
  partial: 'Đã nhận một phần',
  paid: 'Đã thanh toán',
  amount_mismatch: 'Lệch số tiền',
  expired: 'Hết hạn',
  cancelled: 'Đã huỷ',
  refunded: 'Đã hoàn tiền',
}

export default function BillingPage() {
  const { showToast } = useToast()
  const [info, setInfo] = useState<PlanInfo | null>(null)
  const [error, setError] = useState('')
  const [plan, setPlan] = useState<PaidPlan>(POPULAR_PLAN)
  const [months, setMonths] = useState<number>(PROMO_ACCESS_MONTHS)
  const [busy, setBusy] = useState(false)
  const [transfer, setTransfer] = useState<Transfer | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [activeOrder, setActiveOrder] = useState<number | null>(null)
  const [whyOpen, setWhyOpen] = useState(false)
  const preselected = useRef(false)
  const payRef = useRef<HTMLDivElement | null>(null)

  async function loadOrders(): Promise<Order[]> {
    const r = await fetch('/api/billing/orders')
    if (!r.ok) return []
    const list: Order[] = (await r.json().catch(() => ({}))).orders || []
    setOrders(list)
    return list
  }

  async function load() {
    const res = await fetch('/api/billing/plan')
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setError(data.error || 'Không tải được thông tin gói.')
    setInfo(data)
    // Link "Gia hạn" trong email: chọn sẵn gói đang dùng
    if (!preselected.current && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('renew') && isPaidPlan(data.plan)) {
      setPlan(data.plan)
      preselected.current = true
    }
    loadOrders()
    fetch('/api/admin/billing/activate').then((a) => setIsAdmin(a.ok)).catch(() => {})
  }
  useEffect(() => { load() }, [])
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)')
    const sync = () => { if (mq.matches) setWhyOpen(true) }
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Đang chờ tiền: tự kiểm tra lại mỗi 15 giây (tối đa 20 phút) để báo ngay khi webhook kích hoạt
  useEffect(() => {
    if (!activeOrder) return
    let n = 0
    const t = setInterval(async () => {
      n++
      const list = await loadOrders()
      const o = list.find((x) => x.order_code === activeOrder)
      if (o?.status === 'paid') {
        clearInterval(t)
        setTransfer(null)
        setActiveOrder(null)
        showToast('Đã nhận thanh toán. Gói đã được kích hoạt, biên nhận đã gửi qua email.')
        load()
      } else if (n >= 80) clearInterval(t)
    }, 15000)
    return () => clearInterval(t)
  }, [activeOrder])

  // Khi mở mã QR (tạo đơn mới hoặc mở lại đơn cũ): cuộn mượt tới thẻ chuyển khoản
  useEffect(() => {
    if (!transfer) return
    const t = window.setTimeout(() => payRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    return () => window.clearTimeout(t)
  }, [transfer])

  async function createOrder() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/billing/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, months }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Không tạo được đơn.')
      setTransfer(data.transfer)
      setActiveOrder(data.order?.order_code ?? null)
      loadOrders()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!info) return <Card><div className="empty-note">{error || 'Đang tải…'}</div></Card>
  const chosen = info.catalog.find((c) => c.plan === plan)!
  const price = chosen.prices.find((p) => p.months === months)!.amount

  return (
    <>
      <Card>
        <div className="plan-current">
          <div>
            <p className="eyebrow">Gói hiện tại</p>
            <strong className="plan-current-name">{info.label}</strong>
          </div>
          <span className="plan-current-meta">
            {info.period_end ? `Đến ${date(info.period_end)}` : 'Miễn phí'}
            {!info.period_end && <InfoTip align="end">Gói miễn phí: xem kết quả kiểm tra và 3 việc đầu tiên.</InfoTip>}
            {info.scheduled ? <span className="chip-due">Gói mới từ {date(info.scheduled.start)}</span> : null}
          </span>
        </div>
      </Card>

      <Card className="plan-choose">
        <SectionTitle
          title="Chọn gói"
          info="Mỗi gói dùng cho 1 doanh nghiệp. Đăng ký 2 tháng, dùng 3 tháng áp dụng cho cả 3 gói. Đổi gói sẽ áp dụng từ kỳ sau, không tính lại tiền giữa kỳ."
        />
        <p className="plan-promo-banner">{PROMO_BANNER}</p>
        <div className="plan-picks">
          {info.catalog.map((c) => {
            const copy = PLAN_COPY[c.plan]
            const popular = c.plan === POPULAR_PLAN
            return (
              <div key={c.plan} data-plan={c.plan} className={`plan-pick ${plan === c.plan ? 'active' : ''} ${popular ? 'popular' : ''}`}>
                {popular && <span className="plan-badge">{POPULAR_BADGE}</span>}
                <button type="button" className="plan-pick-main" onClick={() => setPlan(c.plan)} aria-pressed={plan === c.plan}>
                  <span className="plan-pick-name">{c.label}</span>
                  <span className="plan-pick-desc">{copy.tagline}</span>
                  <span className="plan-pick-price">
                    {vnd(c.monthly)}
                    <small> / tháng</small>
                  </span>
                  <span className="plan-pick-day">≈ {vnd(dailyEquivalentDisplay(c.plan))} / ngày</span>
                  <span className="plan-pick-promo">hoặc ~{vnd(c.effective_monthly)}/tháng (đăng ký 2 dùng 3)</span>
                  {copy.gift && (
                    <span className="plan-gift-wrap">
                      <span className="plan-gift">{copy.gift.badge}</span>
                      {copy.gift.note ? <span className="plan-gift-note">{copy.gift.note}</span> : null}
                    </span>
                  )}
                  <ul className="plan-bullets">
                    {copy.bullets.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                  <span className="plan-roi">{roiLine(c.plan)}</span>
                </button>
              </div>
            )
          })}
        </div>

        <div className="plan-cta-sticky">
          <div role="radiogroup" aria-label="Kỳ hạn" className="plan-periods">
            {chosen.prices.map((p) => (
              <button key={p.months} type="button" role="radio" aria-checked={months === p.months} onClick={() => setMonths(p.months)}
                className={months === p.months ? 'primary-button' : 'secondary-button'}>
                <span className="period-full">{p.months === PROMO_ACCESS_MONTHS ? `Đăng ký ${p.paid_months} tháng, dùng ${p.months} tháng` : `${p.months} tháng`} · {vnd(p.amount)}</span>
                <span className="period-short">
                  <span>{p.months === PROMO_ACCESS_MONTHS ? '2 tháng, dùng 3' : `${p.months} tháng`}</span>
                  <strong>{vnd(p.amount)}</strong>
                </span>
              </button>
            ))}
          </div>
          <div className="plan-pay-row">
            <button className="primary-button plan-cta" onClick={createOrder} disabled={busy}>{busy ? 'Đang tạo…' : `Lấy mã chuyển khoản ${vnd(price)}`}</button>
            <span className="plan-pay-note">
              Trả trước, không tự trừ tiền
              <InfoTip>Trả trước bằng chuyển khoản, không tự động trừ tiền. Tặng kèm khi đăng ký gói trả phí: bảng QR dẫn khách tới trang đánh giá Google của cơ sở và bộ mẫu tin nhắn xin đánh giá.</InfoTip>
            </span>
          </div>
        </div>
        {error && <div className="alert alert-error" style={{ marginTop: 12 }}>{error}</div>}
      </Card>

      {transfer && (
        <div ref={payRef} className="pay-anchor">
          <Card>
            <SectionTitle title="Chuyển khoản" info="Quét mã QR bằng app ngân hàng (đã điền sẵn số tiền và nội dung). Gói tự bật sau khi tiền vào, thường trong 1–2 phút; biên nhận gửi qua email." />
            <p className="alert alert-warn" style={{ margin: '0 0 14px' }}>Giữ nguyên nội dung chuyển khoản.</p>
            <div className="pay-body">
              <div className="pay-qr">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={transfer.qr_url} alt="Mã QR chuyển khoản" width={260} height={260} />
              </div>
              <dl className="pay-details">
                <dt>Số tiền</dt><dd className="pay-key">{vnd(transfer.amount)}</dd>
                <dt>Nội dung</dt><dd className="pay-key">{transfer.content}</dd>
                <dt>Ngân hàng</dt><dd>{transfer.bank_id}</dd>
                <dt>Số tài khoản</dt><dd>{transfer.account_no}</dd>
                <dt>Chủ tài khoản</dt><dd>{transfer.account_name}</dd>
              </dl>
            </div>
            <p className="plan-pay-note" style={{ margin: '14px 0 0' }}>
              {activeOrder ? 'Tự báo khi nhận được tiền · ' : ''}Mã có hiệu lực 7 ngày
              <InfoTip>Lỡ chuyển thiếu, dư hoặc sai nội dung: tiền không mất — chúng tôi đối chiếu và xử lý trong ngày làm việc.</InfoTip>
            </p>
          </Card>
        </div>
      )}

      <Card>
        <details className="plan-why" open={whyOpen} onToggle={(e) => setWhyOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>Vì sao nên đầu tư Maps, fanpage, website</summary>
          <div className="plan-why-grid">
            {INVEST_REASONS.map((t) => {
              const Icon = WHY_ICON[t.id]
              return (
                <div key={t.id} className="plan-why-item">
                  <Icon size={18} strokeWidth={1.8} aria-hidden />
                  <div>
                    <strong>{t.title}</strong>
                    <span>{t.text}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </details>
      </Card>

      {orders.length > 0 && (
        <Card>
          <div className="section-head">
            <div><h2>Lịch sử thanh toán<InfoTip>Đơn còn chờ có thể mở lại mã QR. Biên nhận được gửi qua email sau khi thanh toán.</InfoTip></h2></div>
            {isAdmin && <Link href="/billing/admin" className="secondary-button">Đối soát (admin)</Link>}
          </div>
          {orders.map((o) => (
            <div key={o.order_code} className="client-row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <div className="row-main">
                <strong>{PLAN_NAME[o.plan] || o.plan} · {o.period_months} tháng · {vnd(o.amount_vnd)}</strong>
                <span>
                  LGOS{o.order_code} · {STATUS_LABEL[o.status] || o.status}
                  {o.status === 'partial' && o.paid_amount_vnd ? ` (đã nhận ${vnd(o.paid_amount_vnd)}, còn thiếu ${vnd(o.amount_vnd - o.paid_amount_vnd)})` : ''}
                  {o.status === 'paid' && o.paid_at ? ` · ${date(o.paid_at)}` : ` · tạo ${date(o.created_at)}`}
                  {o.receipt_no ? ` · biên nhận ${o.receipt_no}` : ''}
                </span>
              </div>
              {o.transfer && (
                <button className="secondary-button" onClick={() => { setTransfer(o.transfer!); setActiveOrder(o.order_code) }}>
                  {o.status === 'partial' ? 'Chuyển nốt' : 'Mở mã QR'}
                </button>
              )}
            </div>
          ))}
        </Card>
      )}
      {orders.length === 0 && isAdmin && (
        <Card><Link href="/billing/admin" className="secondary-button">Đối soát thanh toán (admin)</Link></Card>
      )}
    </>
  )
}
