'use client'

// Trợ lý Bản đồ "Cú Tinh Anh": linh vật đồng hành ở đầu màn Tổng quan, đổi sắc thái theo việc của cơ sở.
// SVG tự chứa; mọi id trong <defs> có tiền tố riêng theo useId nên không bao giờ trùng giữa nhiều bản trên trang.
import { useId, type ReactNode } from 'react'
import Link from 'next/link'
import type { AssistantMood } from '@/lib/owner/assistant'

type Tone = { a: string; b: string; c: string; glow: string; light: string }

const TONE: Record<AssistantMood, Tone> = {
  attention: { a: '#fcd06a', b: '#f59e0b', c: '#b45309', glow: '245 158 11', light: '#fff4d6' },
  action: { a: '#a5b4fc', b: '#6366f1', c: '#3730a3', glow: '99 102 241', light: '#eef0ff' },
  calm: { a: '#6ee7b7', b: '#10b981', c: '#047857', glow: '16 185 129', light: '#ecfdf5' },
}

const MOOD_LABEL: Record<AssistantMood, string> = {
  attention: 'Có việc cần anh/chị duyệt',
  action: 'Có một việc nên làm hôm nay',
  calm: 'Mọi việc đã ổn thỏa',
}

function PinMark({ cx, cy, s, fill, hole }: { cx: number; cy: number; s: number; fill: string; hole: string }) {
  return (
    <g transform={`translate(${cx} ${cy}) scale(${s / 10})`}>
      <path d="M0 5 C0 5 -4 -0.2 -4 -2.6 A4 4 0 0 1 4 -2.6 C4 -0.2 0 5 0 5 Z" fill={fill} />
      <circle cx="0" cy="-2.6" r="1.5" fill={hole} />
    </g>
  )
}

/** Cú Tinh Anh dùng chung (màn Tổng quan và link duyệt công khai). celebrate: một vòng sáng lục nở ra rồi tan, chạy một lần. */
export function OwlAvatar({ mood, size = 60, celebrate = false }: { mood: AssistantMood; size?: number; celebrate?: boolean }) {
  const u = useId().replace(/[^a-zA-Z0-9]/g, '')
  const t = TONE[mood]
  const id = (k: string) => `${k}-${u}`
  const url = (k: string) => `url(#${id(k)})`

  let eyes: ReactNode
  let badge: ReactNode = null
  if (mood === 'attention') {
    eyes = (
      <>
        <circle cx="31.2" cy="32" r="3.6" fill="#0a0c14" />
        <circle cx="48.8" cy="32" r="3.6" fill="#0a0c14" />
        <circle cx="32.5" cy="30.7" r="1.25" fill="#fff" />
        <circle cx="50.1" cy="30.7" r="1.25" fill="#fff" />
        <path d="M25.5 26.2 L34 28.2" stroke="#1b2240" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M54.5 26.2 L46 28.2" stroke="#1b2240" strokeWidth="1.6" strokeLinecap="round" />
      </>
    )
    badge = (
      <>
        <circle cx="60" cy="15" r="4.2" fill="#0b0f19" />
        <circle cx="60" cy="15" r="2.8" fill={t.a} filter={url('g')} className="owl-dot" />
      </>
    )
  } else if (mood === 'action') {
    eyes = (
      <>
        <circle cx="31" cy="31.6" r="4.1" fill="#0a0c14" />
        <circle cx="49" cy="31.6" r="4.1" fill="#0a0c14" />
        <circle cx="32.5" cy="30.1" r="1.45" fill="#fff" />
        <circle cx="50.5" cy="30.1" r="1.45" fill="#fff" />
        <circle cx="29.6" cy="33.3" r=".7" fill="#dfe4ff" opacity=".8" />
        <circle cx="47.6" cy="33.3" r=".7" fill="#dfe4ff" opacity=".8" />
      </>
    )
    badge = <path className="owl-dot" d="M60 9.5 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" fill={t.a} filter={url('g')} />
  } else {
    eyes = (
      <>
        <path d="M27 33 Q31 28.6 35 33" stroke="#0a0c14" strokeWidth="2" strokeLinecap="round" />
        <path d="M45 33 Q49 28.6 53 33" stroke="#0a0c14" strokeWidth="2" strokeLinecap="round" />
      </>
    )
  }

  return (
    <span className={`owl-avatar ${celebrate ? 'owl-celebrate' : ''}`} style={{ width: size, height: size }}>
      {celebrate ? <span className="owl-ring" aria-hidden="true" /> : null}
    <svg className={`owl-svg owl-${mood}`} width={size} height={size} viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id('h')} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={`rgb(${t.glow} / .38)`} />
          <stop offset=".55" stopColor={`rgb(${t.glow} / .11)`} />
          <stop offset="1" stopColor={`rgb(${t.glow} / 0)`} />
        </radialGradient>
        <filter id={id('g')} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={id('s')} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.8" />
        </filter>
        <filter id={id('ds')} x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="2" stdDeviation="1.8" floodColor="#000" floodOpacity=".55" />
        </filter>
        <linearGradient id={id('body')} x1="22" y1="12" x2="58" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4a5688" />
          <stop offset=".45" stopColor="#2b345c" />
          <stop offset="1" stopColor="#161c35" />
        </linearGradient>
        <linearGradient id={id('wing')} x1="0" y1="36" x2="0" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1f2747" />
          <stop offset="1" stopColor="#11162b" />
        </linearGradient>
        <linearGradient id={id('face')} x1="24" y1="22" x2="56" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f4ead6" />
          <stop offset=".6" stopColor="#dccfb6" />
          <stop offset="1" stopColor="#b9ab90" />
        </linearGradient>
        <radialGradient id={id('iris')} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor={t.a} />
          <stop offset="1" stopColor={t.c} />
        </radialGradient>
        <linearGradient id={id('perch')} x1="15" y1="0" x2="65" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6b5530" />
          <stop offset=".5" stopColor="#c9a46a" />
          <stop offset="1" stopColor="#7a6238" />
        </linearGradient>
      </defs>
      <circle className="owl-halo" cx="40" cy="40" r="39" fill={url('h')} />
      <ellipse cx="40" cy="73" rx="20" ry="2.6" fill="#000" opacity=".5" filter={url('s')} />
      <g className="owl-float">
        <g filter={url('ds')}>
          <rect x="15" y="66.2" width="50" height="2.6" rx="1.3" fill={url('perch')} />
          <PinMark cx={65.5} cy={64.6} s={8} fill={t.a} hole="#11172a" />
          <path d="M33 62 v4 M36 62 v4 M44 62 v4 M47 62 v4" stroke="#d6a75a" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M40 14 C24 14 16.5 26 16.5 41 C16.5 55.5 26 64.5 40 64.5 C54 64.5 63.5 55.5 63.5 41 C63.5 26 56 14 40 14 Z" fill={url('body')} />
          <path d="M19.5 27 L21.5 10.5 L31 19.5 Z" fill={url('body')} stroke={url('body')} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M60.5 27 L58.5 10.5 L49 19.5 Z" fill={url('body')} stroke={url('body')} strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M22.6 22.5 L23.2 14.8 L28.3 19.6 Z" fill={t.b} opacity=".55" />
          <path d="M57.4 22.5 L56.8 14.8 L51.7 19.6 Z" fill={t.b} opacity=".55" />
          <path d="M20.5 36 C18.5 46 21.5 56.5 29 61.5 C26.5 53 26 44 28.5 37.5 Z" fill={url('wing')} />
          <path d="M59.5 36 C61.5 46 58.5 56.5 51 61.5 C53.5 53 54 44 51.5 37.5 Z" fill={url('wing')} />
          <path d="M22.8 46 q1.6 1.2 3.4 1 M23 51 q1.8 1 3.6 .8" stroke={t.a} strokeOpacity=".45" strokeWidth=".9" strokeLinecap="round" />
          <path d="M57.2 46 q-1.6 1.2 -3.4 1 M57 51 q-1.8 1 -3.6 .8" stroke={t.a} strokeOpacity=".45" strokeWidth=".9" strokeLinecap="round" />
        </g>
        <path d="M24 22.5 Q30 17 37.5 16.2" stroke="#fff" strokeOpacity=".28" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M40 21.5 C33 21.5 23.5 25 23.5 33 C23.5 40.5 32 46.5 40 49 C48 46.5 56.5 40.5 56.5 33 C56.5 25 47 21.5 40 21.5 Z" fill={url('face')} />
        <path d="M40 21.5 C36 25 36 29 40 32 C44 29 44 25 40 21.5Z" fill="#d9c9a6" opacity=".35" />
        <circle cx="31" cy="32" r="7" fill="#fffaf0" />
        <circle cx="49" cy="32" r="7" fill="#fffaf0" />
        <circle cx="31" cy="32" r="7" stroke={t.b} strokeWidth="1.6" />
        <circle cx="49" cy="32" r="7" stroke={t.b} strokeWidth="1.6" />
        <circle cx="31" cy="32" r="5.3" fill={url('iris')} />
        <circle cx="49" cy="32" r="5.3" fill={url('iris')} />
        {eyes}
        <path d="M37.6 38.6 H42.4 L40 43.2 Z" fill="#e9b45a" stroke="#b8812f" strokeWidth=".5" strokeLinejoin="round" />
        <path d="M35 53.5 q2.5 2 5 0 q2.5 2 5 0 M36 58 q2 1.6 4 0 q2 1.6 4 0" stroke={t.a} strokeOpacity=".5" strokeWidth="1" strokeLinecap="round" fill="none" />
        {badge}
      </g>
    </svg>
    </span>
  )
}

/** Tên cũ, giữ để nơi khác import không vỡ. */
export const OwlMascot = OwlAvatar

/** Có href: chuyển trang. Chỉ có onClick: thao tác ngay trên trang (ví dụ cuộn tới khối cần duyệt). */
function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  )
}

export type OwlCta = { label: string; href?: string; onClick?: () => void }

type CardProps = {
  mood: AssistantMood
  greeting?: string
  children: ReactNode
  cta?: OwlCta
  note?: string
  /** Chỉ dùng khi calm */
  chip?: string
  /** Vừa hoàn tất việc duyệt: vòng sáng lục chạy một lần quanh Cú Tinh Anh. */
  celebrate?: boolean
  className?: string
}

export function OwlAssistant({ mood, greeting, children, cta, note, chip, celebrate = false, className = '' }: CardProps) {
  return (
    <section className={`owl-card owl-${mood} ${className}`} aria-label="Trợ lý Bản đồ" role="region">
      <div className="owl-fig">
        <OwlAvatar mood={mood} size={64} celebrate={celebrate} />
      </div>
      <div className="owl-body">
        <p className="owl-kicker">
          <i aria-hidden="true" />
          Trợ lý Bản đồ
          <span className="owl-sr"> · {MOOD_LABEL[mood]}</span>
        </p>
        <p className="owl-text" aria-live="polite">
          {greeting ? <span className="owl-greet">{greeting}. </span> : null}
          {children}
        </p>
        {cta ? (
          <div className="owl-actions">
            {cta.href ? (
              <Link className={`owl-btn ${mood}`} href={cta.href} onClick={cta.onClick}>
                {cta.label}
                <Arrow />
              </Link>
            ) : (
              <button type="button" className={`owl-btn ${mood}`} onClick={cta.onClick}>
                {cta.label}
                <Arrow />
              </button>
            )}
            {note ? <span className="owl-note">{note}</span> : null}
          </div>
        ) : chip ? (
          <span className="owl-chip">
            <i aria-hidden="true" />
            {chip}
          </span>
        ) : null}
      </div>
    </section>
  )
}

/** Thẻ nhỏ cùng Cú Tinh Anh: dùng ngay tại khối duyệt khi vừa duyệt xong. */
export function OwlInlineDone({ children, celebrate = true }: { children: ReactNode; celebrate?: boolean }) {
  return (
    <div className="owl-inline" role="status">
      <OwlAvatar mood="calm" size={44} celebrate={celebrate} />
      <p>{children}</p>
    </div>
  )
}
