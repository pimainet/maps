'use client'

// Màn hình chờ khi kiểm tra hồ sơ (thường 30–90 giây). Chỉ hiện những gì đã biết về quán và 3 giai đoạn
// của lần kiểm tra. Máy chủ chỉ trả kết quả một lần ở cuối nên cả bước đang chạy lẫn thanh tiến độ là ƯỚC TÍNH
// theo thời gian đã chờ; không bao giờ chạm 100% cho tới khi kết quả thật về, khi đó màn hình này được thay bằng báo cáo.
import { useEffect, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { auditProgressPct, auditStepAt } from '@/lib/audit-progress'

const STEPS = [
  'Đang đọc hồ sơ trên Google Maps…',
  'Đang quét và so sánh với đối thủ quanh khu vực…',
  'Đang chấm điểm và lập danh sách việc ưu tiên…',
]

export function AuditProgress({
  name,
  subtitle,
  lastCheckedAt,
}: {
  name: string
  subtitle?: string
  /** Ngày lần kiểm tra trước (đã có thật), nếu có. */
  lastCheckedAt?: string | null
}) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500)
    return () => window.clearInterval(timer)
  }, [])

  const step = auditStepAt(elapsed)
  const pct = auditProgressPct(elapsed)
  const initials = (name || '?').substring(0, 2).toUpperCase()

  return (
    <section className="audit-progress" role="status" aria-live="polite" aria-label="Đang kiểm tra hồ sơ">
      <div className="audit-progress-biz">
        <div className="client-avatar bg-primary">{initials}</div>
        <div style={{ minWidth: 0 }}>
          <strong className="audit-progress-name">{name}</strong>
          {subtitle ? <span className="audit-progress-sub">{subtitle}</span> : null}
          {lastCheckedAt ? <span className="audit-progress-sub">Lần kiểm tra trước: {lastCheckedAt}</span> : null}
        </div>
      </div>

      <div
        className="audit-progress-bar"
        role="progressbar"
        aria-label="Tiến độ ước tính"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <i style={{ width: `${pct}%` }} />
      </div>

      <ol className="audit-progress-steps">
        {STEPS.map((label, i) => {
          const state = i < step ? 'done' : i === step ? 'active' : 'todo'
          return (
            <li key={label} className={state} aria-current={state === 'active' ? 'step' : undefined}>
              <span className="audit-progress-icon" aria-hidden="true">
                {state === 'done' ? <Check size={14} strokeWidth={3} /> : state === 'active' ? <Loader2 size={14} className="animate-spin" /> : null}
              </span>
              <span>{label}</span>
            </li>
          )
        })}
      </ol>

      <p className="audit-progress-note">
        Thường mất khoảng 30–60 giây để tổng hợp dữ liệu thật. Anh/chị cứ để trang mở.
        {elapsed >= 75 ? ' Lần này hơi lâu hơn thường lệ, hệ thống vẫn đang làm việc.' : ''}
      </p>
    </section>
  )
}
