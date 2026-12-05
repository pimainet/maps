'use client'

// Các mảnh giao diện gọn dùng chung: giải thích dài cất sau nút "?", tiêu đề khối ngắn,
// trạng thái trống một dòng + một nút. Mục tiêu: màn hình ít chữ, chỉ hiện điều cần làm.
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

/** Nút "?" nhỏ. Rê chuột hoặc bấm để xem giải thích; bấm ra ngoài hoặc Esc để đóng. */
export function InfoTip({ children, label = 'Giải thích', align = 'start' }: { children: React.ReactNode; label?: string; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <span ref={ref} className={`infotip ${open ? 'open' : ''} ${align === 'end' ? 'end' : ''}`}>
      <button
        type="button"
        className="infotip-btn"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        ?
      </button>
      <span role="tooltip" id={id} className="infotip-pop">
        {children}
      </span>
    </span>
  )
}

/** Tiêu đề khối: chữ ngắn + "?" (tuỳ chọn) + một hành động bên phải (tuỳ chọn). */
export function SectionTitle({
  title,
  info,
  action,
  as: Tag = 'h2',
}: {
  title: React.ReactNode
  info?: React.ReactNode
  action?: React.ReactNode
  as?: 'h2' | 'h3'
}) {
  return (
    <div className="section-title">
      <Tag>
        {title}
        {info ? <InfoTip>{info}</InfoTip> : null}
      </Tag>
      {action ? <div className="section-title-action">{action}</div> : null}
    </div>
  )
}

/** Trạng thái trống: một dòng + (tuỳ chọn) một nút. */
export function EmptyState({ text, action, icon }: { text: React.ReactNode; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="empty-state">
      {icon ? <div className="empty-state-icon">{icon}</div> : null}
      <p>{text}</p>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  )
}

/** Khối "Chi tiết" thu gọn cho nội dung dài, mặc định đóng. */
export function Details({ summary = 'Chi tiết', children, className = '' }: { summary?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <details className={`details-fold ${className}`}>
      <summary>
        <span>{summary}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="details-fold-body">{children}</div>
    </details>
  )
}
