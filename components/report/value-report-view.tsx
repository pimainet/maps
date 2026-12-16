// Báo cáo giá trị hằng tháng: MỘT màn hình điện thoại, đọc ~20 giây. Thuần hiển thị (không hook) nên dùng được ở trang chủ quán, link chia sẻ và trang minh hoạ.
import Link from 'next/link'
import { Check, Compass, Heart, MapPin, Sparkles, Star, Wrench } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatVnd } from '@/lib/owner/math'
import type { HeatGrid, Tile, ValueReport } from '@/lib/report/value-report'

const ICON: Record<Tile['id'], ReactNode> = {
  actions: <Heart size={15} aria-hidden />,
  reviews: <Star size={15} aria-hidden />,
  rank: <MapPin size={15} aria-hidden />,
  work: <Wrench size={15} aria-hidden />,
}

function rankClass(r: number | null): string {
  if (r == null) return 'none'
  if (r <= 3) return 'top'
  if (r <= 10) return 'mid'
  return 'low'
}

function Heat({ grid }: { grid: HeatGrid }) {
  const one = (cells: (number | null)[], label: string) => (
    <figure className="vr-heat" aria-label={`Bản đồ ${label}`}>
      <div className="vr-heat-grid" style={{ gridTemplateColumns: `repeat(${grid.size}, 1fr)` }}>
        {cells.map((c, i) => <span key={i} className={`vr-cell ${rankClass(c)}`} title={c == null ? 'Ngoài top 20' : `Hạng ${c}`} />)}
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  )
  return (
    <div className="vr-heat-row">
      {grid.before ? one(grid.before, 'Tháng trước') : null}
      {one(grid.after, grid.before ? 'Tháng này' : 'Hiện tại')}
      <div className="vr-heat-legend"><span><i className="vr-cell top" /> Top 3</span><span><i className="vr-cell mid" /> Top 10</span><span><i className="vr-cell low" /> Top 20</span></div>
    </div>
  )
}

function TileCard({ t }: { t: Tile }) {
  return (
    <section className={`vr-tile vr-tile-${t.id}`}>
      <h3 className="vr-tile-title">{ICON[t.id]}{t.title}</h3>
      <p className="vr-big"><span>{t.big}</span>{t.unit ? <small>{t.unit}</small> : null}</p>
      {t.delta ? <span className={`vr-delta ${t.delta.dir}`}>{t.delta.text}</span> : null}
      {t.lines.length > 0 && <ul className="vr-lines">{t.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      {t.heat ? <Heat grid={t.heat} /> : null}
    </section>
  )
}

export function ValueReportView({ report, footer, ctaButton = true }: { report: ValueReport; footer?: ReactNode; ctaButton?: boolean }) {
  const r = report
  return (
    <article className="vr" aria-label={`Báo cáo ${r.periodLabel}`}>
      <header className="vr-head">
        <p className="vr-eyebrow">
          {r.periodLabel} · {r.clientName}
          {r.partial ? <span className="vr-tag">Đến hôm nay</span> : null}
          {r.demo ? <span className="vr-tag demo">Dữ liệu minh hoạ</span> : null}
        </p>
        <h2 className={`vr-headline ${r.headline.tone}`}>{r.headline.text}</h2>
      </header>

      {r.tiles.length > 0 && <div className="vr-tiles">{r.tiles.map((t) => <TileCard key={t.id} t={t} />)}</div>}

      {r.details && (r.details.posts.length > 0 || r.details.reviews.length > 0 || r.details.ranks.length > 0) && (
        <section className="vr-block" aria-label="Chi tiết trong tháng">
          <h3 className="vr-h">Chi tiết trong tháng</h3>
          {r.details.posts.length > 0 && (
            <>
              <p className="vr-note">Bài đã đăng lên Google Maps ({r.details.postsTotal})</p>
              <ul className="vr-lines">
                {r.details.posts.map((p, i) => (
                  <li key={'p' + i}>
                    {p.day}: {p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{p.excerpt}</a> : p.excerpt}
                  </li>
                ))}
              </ul>
              {r.details.postsTotal > r.details.posts.length && <p className="vr-note">Và {r.details.postsTotal - r.details.posts.length} bài khác.</p>}
            </>
          )}
          {r.details.reviews.length > 0 && (
            <>
              <p className="vr-note">Đánh giá đã được trả lời ({r.details.reviewsTotal})</p>
              <ul className="vr-lines">
                {r.details.reviews.map((v, i) => (
                  <li key={'r' + i}>
                    {v.day}: {v.author}{v.rating != null ? ' (' + v.rating + ' sao)' : ''}{v.review ? ', “' + v.review + '”' : ''}
                    {v.reply ? <><br />Trả lời: {v.reply}</> : null}
                  </li>
                ))}
              </ul>
              {r.details.reviewsTotal > r.details.reviews.length && <p className="vr-note">Và {r.details.reviewsTotal - r.details.reviews.length} đánh giá khác.</p>}
            </>
          )}
          {r.details.ranks.length > 0 && (
            <>
              <p className="vr-note">Thứ hạng trên Google Maps theo từ khoá</p>
              <ul className="vr-lines">
                {r.details.ranks.map((k) => (
                  <li key={k.keyword}>“{k.keyword}”: top 3 ở {k.top3}% khu vực. {k.text}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {r.estimate && (
        <section className="vr-estimate" aria-label="Ước tính">
          <span className="vr-est-tag"><Sparkles size={13} aria-hidden /> Ước tính</span>
          <p className="vr-est-amount">~{formatVnd(r.estimate.amountVnd)}</p>
          <p className="vr-est-text">giá trị từ khoảng {r.estimate.extraCustomers} khách thêm</p>
          <p className="vr-est-formula">{r.estimate.formula}. Đây là con số ước tính, không phải doanh thu thực.</p>
        </section>
      )}

      {r.wins.length > 0 && (
        <section className="vr-block">
          <h3 className="vr-h">Điểm sáng</h3>
          <ul className="vr-list win">{r.wins.map((w) => <li key={w}><Check size={16} aria-hidden /><span>{w}</span></li>)}</ul>
        </section>
      )}

      {r.focus.length > 0 && (
        <section className="vr-block">
          <h3 className="vr-h">Tháng tới tập trung</h3>
          <ul className="vr-list focus">{r.focus.map((f) => <li key={f}><Compass size={16} aria-hidden /><span>{f}</span></li>)}</ul>
        </section>
      )}

      {r.cta && (
        <section className="vr-cta">
          <p>{r.cta.text}</p>
          {ctaButton && r.cta.href.startsWith('/') ? <Link className="primary-button" href={r.cta.href}>{r.cta.button}</Link> : null}
        </section>
      )}
      {footer}
    </article>
  )
}
