'use client'
// Ảnh đi kèm bài đăng: gợi ý ảnh hợp chủ đề nhất trong kho của cơ sở, cho đổi ảnh và tải về cùng lúc với chữ.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Download, ImageIcon, RefreshCw } from 'lucide-react'

export type PostPhotoCandidate = {
  id: string
  url: string
  width: number | null
  height: number | null
  description: string | null
  category_label: string
  filename: string
  score: number
  reasons: string[]
}

type Props = {
  contentId: string
  clientId: string | null
  candidates: PostPhotoCandidate[]
  suggestedId: string | null
  selectedId: string | null
  /** DB đã có chỗ lưu lựa chọn (contents.photo_id). Chưa có thì nhớ tạm trong trình duyệt. */
  persist: boolean
  libraryOn: boolean
  /** Bản minh hoạ: không gọi API. */
  demo?: boolean
}

const LOCAL_KEY = (id: string) => `post-photo:${id}`

/** Thêm tham số tải về vào link ký của Supabase Storage để trình duyệt lưu file thay vì mở tab mới. */
function downloadHref(url: string, filename: string) {
  return `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(filename)}`
}

function ratioOf(p: PostPhotoCandidate) {
  if (!p.width || !p.height) return '4 / 3'
  const r = Math.min(16 / 9, Math.max(3 / 4, p.width / p.height))
  return `${Math.round(r * 1000)} / 1000`
}

export function PostPhoto({ contentId, clientId, candidates, suggestedId, selectedId, persist, libraryOn, demo }: Props) {
  const [chosenId, setChosenId] = useState<string | null>(selectedId)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (selectedId || persist) return
    try {
      const saved = localStorage.getItem(LOCAL_KEY(contentId))
      if (saved && candidates.some((c) => c.id === saved)) setChosenId(saved)
    } catch {}
  }, [contentId, selectedId, persist, candidates])

  const current = useMemo(
    () => candidates.find((c) => c.id === chosenId) || candidates.find((c) => c.id === suggestedId) || candidates[0] || null,
    [candidates, chosenId, suggestedId],
  )

  if (!current) {
    return (
      <section className="post-photo post-photo-empty" aria-label="Ảnh đi kèm bài viết">
        <ImageIcon size={18} aria-hidden />
        <div>
          <p className="post-photo-title">Ảnh đi kèm bài viết</p>
          <p className="post-photo-note">Kho ảnh của cơ sở chưa có ảnh sẵn sàng.</p>
          {libraryOn && clientId && <Link className="post-photo-link" href={`/clients/${clientId}/photos`}>Thêm ảnh vào kho</Link>}
        </div>
      </section>
    )
  }

  const isChosen = !!chosenId && chosenId === current.id && chosenId !== suggestedId
  const label = isChosen ? 'Ảnh đã chọn' : current.score > 0 ? 'Gợi ý hợp chủ đề nhất' : 'Gợi ý từ kho ảnh'

  async function choose(id: string) {
    setChosenId(id)
    setOpen(false)
    if (demo) return
    if (!persist) {
      try { localStorage.setItem(LOCAL_KEY(contentId), id) } catch {}
      return
    }
    try {
      await fetch(`/api/content/${contentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_id: id }),
      })
    } catch {}
  }

  return (
    <section className="post-photo" aria-label="Ảnh đi kèm bài viết">
      <div className="post-photo-head">
        <p className="post-photo-title">Ảnh đi kèm bài viết</p>
        <span className={`post-photo-tag ${isChosen ? 'chosen' : ''}`}>{label}</span>
      </div>
      <figure className="post-photo-frame" style={{ aspectRatio: ratioOf(current) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.url} alt={current.description || 'Ảnh của cơ sở'} />
      </figure>
      <p className="post-photo-note" title={current.description || undefined}>
        {current.category_label}{current.description ? ` · ${current.description}` : ''}
      </p>
      <div className="post-photo-actions">
        <a className="secondary-button" href={downloadHref(current.url, current.filename)} download={current.filename}>
          <Download size={16} aria-hidden /> Tải ảnh
        </a>
        {candidates.length > 1 && (
          <button type="button" className="secondary-button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <RefreshCw size={15} aria-hidden /> {open ? 'Thu gọn' : 'Đổi ảnh'}
          </button>
        )}
      </div>
      {open && (
        <div className="post-photo-grid" role="listbox" aria-label="Chọn ảnh khác trong kho">
          {candidates.map((c) => (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={c.id === current.id}
              className={`post-photo-thumb ${c.id === current.id ? 'on' : ''}`}
              onClick={() => choose(c.id)}
              title={c.description || c.category_label}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.url} alt={c.description || c.category_label} loading="lazy" />
              {c.id === suggestedId && <span className="post-photo-dot">Gợi ý</span>}
            </button>
          ))}
        </div>
      )}
      {libraryOn && clientId && open && (
        <Link className="post-photo-link" href={`/clients/${clientId}/photos`}>Mở kho ảnh của cơ sở</Link>
      )}
    </section>
  )
}
