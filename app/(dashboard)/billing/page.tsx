'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { Details, InfoTip, SectionTitle } from '@/components/ui/info-tip'
import { PLAN_LABEL, PROMO_ACCESS_MONTHS, PROMO_PAID_MONTHS, isPaidPlan, type PaidPlan } from '@/lib/billing/plans'

type Catalog = { plan: PaidPlan; label: string; monthly: number; effective_monthly: number; entitlements: any; prices: { months: number; paid_months: number; amount: number }[] }
type PlanInfo = { plan: string; label: string; period_end: string | null; scheduled: { plan: string; start: string } | null; catalog: Catalog[] }
type Transfer = { bank_id: string; account_no: string; account_name: string; amount: number; content: string; qr_url: string }
type Order = { order_code: number; plan: string; period_months: number; amount_vnd: number; paid_amount_vnd?: number | null; status: string; created_at: string; paid_at: string | null; expires_at?: string; receipt_no?: string | null; transfer?: Transfer }

const vnd = (n: number) => n.toLocaleString('vi-VN') + 'đ'
const PLAN_NAME: Record<string, string> = PLAN_LABEL
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '')

const BADGE: Partial<Record<PaidPlan, string>> = { done_for_you: 'Được chọn nhiều nhất' }

// Lời giới thiệu ngắn (hiện sẵn) và chi tiết (gấp lại dưới "Gồm những gì").
const TAGLINE: Record<PaidPlan, string> = {
  basic: 'Hệ thống tự soạn, anh/chị chỉ bấm duyệt.',
  done_for_you: 'Đội ngũ làm hộ, anh/chị chỉ bấm duyệt trên Zalo.',
  full: 'Làm Hộ, thêm website và tên miền miễn phí.',
}

const FEATURES: Record<PaidPlan, string[]> = {
  basic: [
    'Hệ thống soạn sẵn bài đăng, ảnh và câu trả lời đánh giá',
    'Tự đăng lên Google sau khi anh/chị duyệt',
    'Kiểm tra hồ sơ Google, chỉ ra chỗ cần sửa',
    'Theo dõi thứ hạng so với 3 đối thủ',
    'Báo cáo hằng tháng',
  ],
  done_for_you: [
    'Gồm mọi thứ của gói Tự Động',
    'Đội ngũ làm hộ: giờ mở cửa, ngày lễ, thông tin, menu, đánh giá khó, theo dõi thứ hạng',
    'Duyệt 1 chạm qua Zalo',
    'Màn hình chủ quán: xem từng việc đã làm',
    'Tặng trợ lý AI cho fanpage: lên nội dung, đăng bài (ảnh có sẵn hoặc AI tạo), quét bình luận theo yêu cầu của chủ quán và soạn câu trả lời; anh/chị chỉ bấm duyệt',
  ],
  full: [
    'Gồm mọi thứ của gói Làm Hộ',
    'Tặng website (hosting miễn phí) và tên miền',
    'Làm SEO cho website',
    'Ngừng dùng thì website và tên miền vẫn được bàn giao cho anh/chị',
  ],
}

const TRUST: { title: string; text: string }[] = [
  { title: 'Thấy tận mắt từng việc', text: 'Màn hình chủ quán liệt kê từng việc đã làm trong tháng.' },
  { title: 'So với giá thuê lẻ', text: 'Mỗi tháng đối chiếu với giá nếu thuê người làm lẻ từng việc.' },
  { title: 'Không hứa top 1', text: 'Chúng tôi không hứa thứ hạng. Chúng tôi làm đủ việc và báo cáo rõ ràng.' },
]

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
  const [plan, setPlan] = useState<PaidPlan>('done_for_you')
  const [months, setMonths] = useState<number>(PROMO_ACCESS_MONTHS)
  const [busy, setBusy] = useState(false)
  const [transfer, setTransfer] = useState<Transfer | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [activeOrder, setActiveOrder] = useState<number | null>(null)
  const preselected = useRef(false)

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

      <Card>
        <SectionTitle
          title="Chọn gói"
          info="Mỗi gói dùng cho 1 doanh nghiệp. Trả 2 tháng, dùng 3 tháng áp dụng cho cả 3 gói. Đổi gói sẽ áp dụng từ kỳ sau, không tính lại tiền giữa kỳ."
        />
        <p className="plan-promo">Trả {PROMO_PAID_MONTHS} tháng, dùng {PROMO_ACCESS_MONTHS} tháng</p>
        <div className="plan-picks">
          {info.catalog.map((c) => (
            <div key={c.plan} className={`plan-pick ${plan === c.plan ? 'active' : ''}`}>
              {BADGE[c.plan] && <span className="plan-badge">{BADGE[c.plan]}</span>}
              <button type="button" className="plan-pick-main" onClick={() => setPlan(c.plan)} aria-pressed={plan === c.plan}>
                <span className="plan-pick-name">{c.label}</span>
                <span className="plan-pick-price">
                  {vnd(c.monthly)}
                  <small> / tháng</small>
                </span>
                <span className="plan-pick-promo">hoặc ~{vnd(c.effective_monthly)} / tháng khi trả 2 dùng 3</span>
                <span className="plan-pick-desc">{TAGLINE[c.plan]}</span>
              </button>
              <Details summary="Gồm những gì">
                <ul>{FEATURES[c.plan].map((f) => <li key={f}>{f}</li>)}</ul>
              </Details>
            </div>
          ))}
        </div>

        <div role="radiogroup" aria-label="Kỳ hạn" style={{ display: 'flex', gap: 8, margin: '16px 0', flexWrap: 'wrap' }}>
          {chosen.prices.map((p) => (
            <button key={p.months} type="button" role="radio" aria-checked={months === p.months} onClick={() => setMonths(p.months)}
              className={months === p.months ? 'primary-button' : 'secondary-button'}>
              {p.months === PROMO_ACCESS_MONTHS ? `Trả ${p.paid_months} tháng, dùng ${p.months} tháng` : `${p.months} tháng`} · {vnd(p.amount)}
            </button>
          ))}
        </div>
        <div className="plan-pay-row">
          <button className="primary-button" onClick={createOrder} disabled={busy}>{busy ? 'Đang tạo…' : `Lấy mã chuyển khoản ${vnd(price)}`}</button>
          <span className="plan-pay-note">
            Trả trước, không tự trừ tiền
            <InfoTip>Trả trước bằng chuyển khoản, không tự động trừ tiền. Tặng kèm khi đăng ký gói trả phí: bảng QR dẫn khách tới trang đánh giá Google của quán và bộ mẫu tin nhắn xin đánh giá.</InfoTip>
          </span>
        </div>
        {error && <div className="alert alert-error" style={{ marginTop: 12 }}>{error}</div>}
      </Card>

      <Card>
        <SectionTitle title="Vì sao anh/chị không lo bị hớ" />
        <div className="plan-trust">
          {TRUST.map((t) => (
            <div key={t.title} className="plan-trust-item">
              <strong>{t.title}</strong>
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      </Card>

      {transfer && (
        <Card>
          <SectionTitle title="Chuyển khoản" info="Quét mã QR bằng app ngân hàng (đã điền sẵn số tiền và nội dung). Gói tự bật sau khi tiền vào, thường trong 1–2 phút; biên nhận gửi qua email." />
          <p className="alert alert-warn" style={{ margin: '0 0 14px' }}>Giữ nguyên nội dung chuyển khoản.</p>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={transfer.qr_url} alt="Mã QR chuyển khoản" width={220} height={220} style={{ borderRadius: 12, border: '1px solid var(--border,#e4e4e7)' }} />
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: 14 }}>
              <dt>Ngân hàng</dt><dd>{transfer.bank_id}</dd>
              <dt>Số tài khoản</dt><dd>{transfer.account_no}</dd>
              <dt>Chủ tài khoản</dt><dd>{transfer.account_name}</dd>
              <dt>Số tiền</dt><dd><strong>{vnd(transfer.amount)}</strong></dd>
              <dt>Nội dung</dt><dd><strong>{transfer.content}</strong></dd>
            </dl>
          </div>
          <p className="plan-pay-note" style={{ margin: '12px 0 0' }}>
            {activeOrder ? 'Tự báo khi nhận được tiền · ' : ''}Mã có hiệu lực 7 ngày
            <InfoTip>Lỡ chuyển thiếu, dư hoặc sai nội dung: tiền không mất — chúng tôi đối chiếu và xử lý trong ngày làm việc.</InfoTip>
          </p>
        </Card>
      )}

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
