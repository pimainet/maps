// Việc 4: chi tiết báo cáo tháng (bài đã đăng, đánh giá đã trả lời, thay đổi thứ hạng). Không mạng, không DB.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildReportDetails, cleanExcerpt, rankChange, vnDay } from '../lib/report/report-details'
import { buildValueReport, isValueReport, type ValueReportInput } from '../lib/report/value-report'

const bad = (s: string) => /[!—–]/.test(s) || /\p{Extended_Pictographic}/u.test(s)

function baseInput(extra: Partial<ValueReportInput> = {}): ValueReportInput {
  return {
    period: '2026-11',
    clientName: 'Hoàng Xuân Beauty Spa',
    now: new Date('2026-12-02T03:00:00Z'),
    plan: 'done_for_you',
    actions: { cur: { calls: 40, directions: 25, website: 10, views: null }, prev: { calls: 30, directions: 20, website: 8, views: null } },
    reviews: { rating: 4.8, total: 120, prevRating: 4.7, prevTotal: 110, newCount: 10, prevNewCount: 6, replied: 8, open: 1 },
    rank: [{ keyword: 'spa thanh hóa', current: { keyword: 'spa thanh hóa', solv: 42, arp: 4.2, atrp: null, top10: null, centerRank: null, scannedAt: null } as any, previous: { keyword: 'spa thanh hóa', solv: 30, arp: 6.1, atrp: null, top10: null, centerRank: null, scannedAt: null } as any }],
    heat: null,
    work: { posts: 9, replies: 8, photos: 4, profileUpdates: 1, prevTotal: 15 },
    roi: { avgOrderValue: null, conversionRate: 0.25 },
    ...extra,
  }
}

function main() {
  assert.equal(vnDay('2026-11-30T18:30:00Z'), '01/12', 'ngày theo giờ Việt Nam')
  assert.equal(cleanExcerpt('Ưu đãi tháng này! Gọi 0912 345 678 — inbox ngay 🌸'), 'Ưu đãi tháng này. Gọi, inbox ngay')
  const long = cleanExcerpt('a'.repeat(20) + ' ' + 'từ '.repeat(60), 40)
  assert.ok(long.endsWith('...') && long.length <= 43)

  // Thứ hạng
  assert.equal(rankChange({ keyword: 'k', current: { solv: 42, arp: 4.2 }, previous: { solv: 30, arp: 6.1 } })!.text, 'Tốt lên 12 điểm phần trăm so với tháng trước (30%). Hạng trung bình 4,2 (tháng trước 6,1).')
  assert.equal(rankChange({ keyword: 'k', current: { solv: 20, arp: null }, previous: { solv: 35, arp: null } })!.dir, 'down')
  assert.equal(rankChange({ keyword: 'k', current: { solv: 31, arp: null }, previous: { solv: 30, arp: null } })!.dir, 'flat')
  assert.equal(rankChange({ keyword: 'k', current: { solv: 31, arp: null }, previous: null })!.text, 'Chưa có lần quét tháng trước để so sánh.')
  assert.equal(rankChange({ keyword: 'k', current: null, previous: { solv: 30, arp: null } }), null, 'không có lần quét tháng này thì không hiện')

  const d = buildReportDetails({
    posts: [
      { at: '2026-11-10T02:00:00Z', text: 'Chăm sóc da mùa hanh khô tại spa. Đặt lịch trước để được phục vụ chu đáo!', url: 'https://g.co/p1', source: 'autopost' },
      { at: '2026-11-02T02:00:00Z', text: null, url: 'javascript:alert(1)', source: 'autopost' },
    ],
    reviews: [{ at: '2026-11-05T02:00:00Z', author: 'Lan', rating: 5, review: 'Nhân viên nhiệt tình', reply: 'Cảm ơn chị Lan đã tin tưởng cơ sở.' }],
    ranks: [
      { keyword: 'spa thanh hóa', current: { solv: 42, arp: 4.2 }, previous: { solv: 30, arp: 6.1 } },
      { keyword: 'massage thanh hóa', current: { solv: 55, arp: 3.1 }, previous: null },
    ],
  })!
  assert.deepEqual(d.posts.map((p) => p.day), ['02/11', '10/11'], 'sắp theo ngày đăng')
  assert.equal(d.posts[0].excerpt, 'Bài đăng trên Google Maps', 'không có nội dung thì ghi chung, không bịa')
  assert.equal(d.posts[0].url, null, 'chỉ nhận link http(s)')
  assert.equal(d.posts[1].url, 'https://g.co/p1')
  assert.ok(!d.posts[1].excerpt.includes('!'))
  assert.equal(d.reviews[0].author, 'Lan')
  assert.equal(d.reviews[0].reply, 'Cảm ơn chị Lan đã tin tưởng cơ sở.')
  assert.deepEqual(d.ranks.map((r) => r.keyword), ['massage thanh hóa', 'spa thanh hóa'])
  const texts = [...d.posts.map((p) => p.excerpt), ...d.reviews.flatMap((r) => [r.review, r.reply, r.author]), ...d.ranks.map((r) => r.text)]
  assert.ok(texts.every((s) => !bad(s)), texts.join(' | '))
  assert.equal(buildReportDetails({ posts: [], reviews: [], ranks: [] }), null, 'không có dữ liệu thì không có khối chi tiết')

  // Giới hạn số dòng, tổng vẫn đúng
  const many = buildReportDetails({ posts: Array.from({ length: 15 }, (_, i) => ({ at: '2026-11-' + String(i + 1).padStart(2, '0') + 'T02:00:00Z', text: 'Bài ' + i, source: 'autopost' as const })), reviews: [], ranks: [] })!
  assert.equal(many.posts.length, 12)
  assert.equal(many.postsTotal, 15)

  // Báo cáo: có chi tiết, ghi rõ số liệu nhập tay
  const r = buildValueReport(baseInput({ details: d }))
  assert.equal(r.details, d)
  const actions = r.tiles.find((t) => t.id === 'actions')!
  assert.ok(actions.lines.some((l) => l.includes('nhập từ Google')), 'số liệu liên hệ ghi rõ là nhập tay')
  const allText = [r.headline.text, ...r.tiles.flatMap((t) => [t.title, ...t.lines]), ...r.wins, ...r.focus].join(' ')
  assert.ok(!/[!—–]/.test(allText), 'không dấu chấm than / gạch dài trong chữ báo cáo: ' + allText)

  // Không truyền chi tiết: details = null, phần còn lại như cũ
  const r0 = buildValueReport(baseInput())
  assert.equal(r0.details, null)
  assert.deepEqual(r0.tiles.map((t) => t.id), r.tiles.map((t) => t.id))
  assert.equal(r0.headline.text, r.headline.text)

  // Báo cáo cũ đã lưu (không có trường details) vẫn hợp lệ
  const old: any = { ...r0 }
  delete old.details
  assert.ok(isValueReport(old))

  // Giao diện có khối chi tiết
  const view = readFileSync(join(__dirname, '..', 'components/report/value-report-view.tsx'), 'utf8')
  assert.match(view, /Chi tiết trong tháng/)
  assert.match(view, /Đánh giá đã được trả lời/)
  console.log('test-report-details: OK')
}
main()
