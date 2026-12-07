'use client'

// Màn hình báo cáo tháng cho chủ quán (mode 'owner') và nhân viên (mode 'staff'). Cùng một giao diện báo cáo + khối nhập số liệu + link chia sẻ.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Link2, RefreshCw } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { InfoTip } from '@/components/ui/info-tip'
import { ValueReportView } from '@/components/report/value-report-view'
import { addMonths, periodLabel } from '@/lib/agency/report'
import { buildZaloReportMessage } from '@/lib/report/value-report'
import type { ReportPayload } from '@/lib/report/payload'

type Mode = 'owner' | 'staff'
const num = (v: number | null | undefined) => (v == null ? '' : String(v))

function copy(text: string, ok: string, toast: (m: string) => void) {
  navigator.clipboard?.writeText(text).then(() => toast(ok), () => toast('Không sao chép được, hãy chép thủ công.'))
}

export function ReportPanel({ clientId, mode, initialPeriod }: { clientId: string; mode: Mode; initialPeriod?: string }) {
  const { showToast } = useToast()
  const base = mode === 'staff' ? '/api/admin/agency/report' : '/api/report'
  const [period, setPeriod] = useState(initialPeriod || '')
  const [data, setData] = useState<ReportPayload | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    setError('')
    const r = await fetch(`${base}?client_id=${clientId}${period ? `&period=${period}` : ''}`, { cache: 'no-store' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) return setError(d.error || 'Không tải được báo cáo.')
    setData(d)
    if (!period) setPeriod(d.period)
  }, [base, clientId, period])
  useEffect(() => { load() }, [load])

  async function post(body: Record<string, unknown>, ok: string | ((d: any) => string)) {
    setBusy(true)
    try {
      const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, period, ...body }) })
      const d = await r.json().catch(() => ({}))
      showToast(r.ok ? (typeof ok === 'function' ? ok(d) : ok) : d.error || 'Có lỗi, thử lại giúp anh/chị.')
      if (r.ok) await load()
      return r.ok ? d : null
    } finally {
      setBusy(false)
    }
  }

  const zalo = useMemo(() => (data?.report && data.share ? buildZaloReportMessage(data.report, data.share.url) : ''), [data])
  if (error) return <Card><div className="alert alert-error">{error}</div></Card>
  if (!data) return <Card><div className="empty-note">Đang tải…</div></Card>

  const saved = data.saved
  const thisMonthOnly = data.periods.length === 0
  return (
    <div className="vr" style={{ maxWidth: 640 }}>
      <div className="vr-period" role="group" aria-label="Chọn tháng">
        <button className="secondary-button" onClick={() => setPeriod(addMonths(period, -1))} aria-label="Tháng trước">←</button>
        <strong style={{ alignSelf: 'center', whiteSpace: 'nowrap' }}>{periodLabel(period)}</strong>
        <button className="secondary-button" onClick={() => setPeriod(addMonths(period, 1))} aria-label="Tháng sau">→</button>
        {data.periods.filter((p) => p.period !== period).slice(0, 5).map((p) => <button key={p.period} className="secondary-button" onClick={() => setPeriod(p.period)}>{periodLabel(p.period).replace('Tháng ', 'T')}</button>)}
      </div>

      {mode === 'staff' && (
        <Card>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
              {saved ? (saved.status === 'sent' ? `Đã gửi ${new Date(saved.sent_at as string).toLocaleString('vi-VN')}` : 'Bản nháp (khách chưa thấy)') : 'Bản xem trước (chưa lưu)'}
            </span>
            {saved?.status !== 'sent' && <button className="secondary-button" disabled={busy} onClick={() => post({ action: 'generate' }, 'Đã lưu bản nháp mới nhất.')}>{saved ? 'Tạo lại bản nháp' : 'Lưu thành bản nháp'}</button>}
            {saved?.status === 'sent' && <button className="secondary-button" disabled={busy} onClick={() => post({ action: 'refresh' }, 'Đã cập nhật báo cáo.')}><RefreshCw size={14} aria-hidden /> Cập nhật số liệu</button>}
            {saved?.status === 'draft' && <button className="primary-button" disabled={busy} onClick={() => confirm('Gửi báo cáo này cho khách (hiện trong app, tạo link Zalo và email cho chủ/quản trị)?') && post({ action: 'send' }, (d) => (d.emailSkipped ? 'Đã công bố cho khách (chưa cấu hình email nên không gửi thư).' : `Đã gửi: ${d.emailed}/${d.recipients} email.`))}>Gửi cho khách</button>}
          </div>
        </Card>
      )}

      {data.report ? (
        <ValueReportView report={data.report} />
      ) : (
        <section className="vr-block"><p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted-foreground)' }}>{data.note || (thisMonthOnly ? 'Chưa có báo cáo. Báo cáo đầu tiên sẽ có vào đầu tháng sau.' : 'Chưa có báo cáo cho tháng này.')}</p></section>
      )}

      {data.report && data.report.missing.includes('actions') && (
        <section className="vr-block">
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>Báo cáo sẽ ấn tượng hơn khi có số cuộc gọi, chỉ đường và lượt vào website của {periodLabel(period).toLowerCase()}.{' '}
            <button className="owner-link" onClick={() => setOpen(true)}>Nhập số liệu</button></p>
        </section>
      )}

      {data.plan.enabled && (
        <section className="vr-share">
          <h3>Gửi cho khách qua Zalo<InfoTip>Link xem không cần đăng nhập, chỉ đọc, hết hạn sau 60 ngày. Có thể tạo link mới bất cứ lúc nào, link cũ sẽ ngừng dùng được.</InfoTip></h3>
          {saved?.status === 'sent' ? (
            data.share ? (
              <>
                <input readOnly value={data.share.url} onFocus={(e) => e.currentTarget.select()} aria-label="Link báo cáo" />
                <div className="vr-share-row">
                  <button className="primary-button" onClick={() => copy(data.share!.url, 'Đã chép link.', showToast)}><Link2 size={14} aria-hidden /> Chép link</button>
                  <button className="secondary-button" onClick={() => copy(zalo, 'Đã chép tin nhắn Zalo.', showToast)}><Copy size={14} aria-hidden /> Chép tin nhắn Zalo</button>
                  <button className="secondary-button" disabled={busy} onClick={() => confirm('Tạo link mới? Link cũ sẽ không mở được nữa.') && post({ action: 'share_rotate' }, 'Đã tạo link mới.')}>Tạo link mới</button>
                </div>
                <p>Hết hạn {new Date(data.share.expires_at).toLocaleDateString('vi-VN')}.</p>
              </>
            ) : (
              <div className="vr-share-row"><button className="primary-button" disabled={busy} onClick={() => post({ action: 'share' }, 'Đã tạo link.')}><Link2 size={14} aria-hidden /> Tạo link chia sẻ</button></div>
            )
          ) : (
            <p>{mode === 'staff' ? 'Gửi báo cáo cho khách xong sẽ có link để dán vào Zalo.' : 'Link chia sẻ có sau khi báo cáo tháng được gửi.'}</p>
          )}
        </section>
      )}

      {data.plan.enabled && (
        <section className="vr-share">
          <h3>Số liệu để báo cáo đẹp hơn<InfoTip>Mở Google Business Profile → Hiệu suất, rồi nhập số của tháng. Số này chỉ dùng cho báo cáo của quán, không lấy tự động từ Google.</InfoTip></h3>
          {!open ? (
            <div className="vr-share-row"><button className="secondary-button" onClick={() => setOpen(true)}>Nhập / sửa số liệu {periodLabel(period).toLowerCase()}</button></div>
          ) : (
            <Forms data={data} busy={busy} onSaveMetrics={(v) => post({ action: 'metrics', ...v }, 'Đã lưu số liệu.')} onSaveSettings={(v) => post({ action: 'settings', ...v }, 'Đã lưu.')} />
          )}
        </section>
      )}
    </div>
  )
}

function Forms({ data, busy, onSaveMetrics, onSaveSettings }: { data: ReportPayload; busy: boolean; onSaveMetrics: (v: Record<string, string>) => void; onSaveSettings: (v: Record<string, string>) => void }) {
  const m = data.metrics.cur
  const p = data.metrics.prev
  const [f, setF] = useState({ calls: num(m?.calls), directions: num(m?.directions), website_clicks: num(m?.website_clicks), views: num(m?.views), rating: num(m?.rating), review_total: num(m?.review_total) })
  const [s, setS] = useState({ avg_order_value_vnd: num(data.settings?.avg_order_value_vnd), conversion_pct: num(data.settings?.conversion_pct ?? data.roiDefault.conversionPct) })
  const fields: Array<[keyof typeof f, string, string]> = [
    ['calls', 'Cuộc gọi', 'calls'], ['directions', 'Chỉ đường', 'directions'], ['website_clicks', 'Vào website', 'website_clicks'],
    ['views', 'Lượt xem hồ sơ', 'views'], ['rating', 'Điểm sao (1–5)', 'rating'], ['review_total', 'Tổng đánh giá', 'review_total'],
  ]
  return (
    <div className="vr-form">
      <div className="vr-form-grid">
        {fields.map(([k, label, pk]) => (
          <label key={k}>{label}
            <input inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder="—" />
            {p && (p as any)[pk] != null ? <span className="vr-prev">Tháng trước: {(p as any)[pk]}</span> : null}
          </label>
        ))}
      </div>
      <div className="vr-share-row"><button className="primary-button" disabled={busy} onClick={() => onSaveMetrics(f)}>Lưu số liệu</button></div>
      <hr style={{ border: 0, borderTop: '1px solid var(--border)', width: '100%', margin: '4px 0' }} />
      <p style={{ margin: 0, color: 'var(--muted-foreground)', fontSize: 13, lineHeight: 1.5 }}>Ước tính giá trị: số lượt gọi/chỉ đường tăng thêm × tỉ lệ thành khách × giá trị một đơn. Để trống giá trị đơn thì báo cáo sẽ không hiện ước tính.</p>
      <div className="vr-form-grid">
        <label>Giá trị một đơn (đ)<input inputMode="numeric" value={s.avg_order_value_vnd} onChange={(e) => setS({ ...s, avg_order_value_vnd: e.target.value })} placeholder="vd 70000" /></label>
        <label>Tỉ lệ thành khách (%)<input inputMode="numeric" value={s.conversion_pct} onChange={(e) => setS({ ...s, conversion_pct: e.target.value })} /></label>
      </div>
      <div className="vr-share-row"><button className="secondary-button" disabled={busy} onClick={() => onSaveSettings(s)}>Lưu giả định</button></div>
    </div>
  )
}
