// DỮ LIỆU MINH HOẠ cho trang /owner-preview (và ảnh chụp màn hình). KHÔNG phải số thật của khách nào.
// demo: true → giao diện luôn hiện nhãn "Dữ liệu minh hoạ" ở đầu trang và trên từng khối số liệu.
import { buildValueLedger, computeReviewHealth, coverageSentence, standingSentence, type ReviewRow } from './math'
import { MONTHLY_PRICE_VND, PLAN_LABEL } from '@/lib/billing/plans'
import { roiDefaultsFor } from './price-list'
import type { OwnerViewData } from './types'

const tile = (label: string, a: string, b: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="240" height="240" fill="url(#g)"/><text x="120" y="128" font-family="sans-serif" font-size="18" fill="rgba(255,255,255,.85)" text-anchor="middle">${label}</text></svg>`,
  )}`

export function demoOwnerView(state: 'connected' | 'not_connected', now = new Date()): OwnerViewData {
  const iso = (daysAgo: number, h = 10) => new Date(now.getTime() - daysAgo * 86_400_000 - h * 3_600_000).toISOString()
  const planPrice = MONTHLY_PRICE_VND.done_for_you
  const ledger = buildValueLedger({ photo: 20, review_reply: 30, post: 12, profile_update: 8, rank_check: 12, audit: 1 }, planPrice)
  const reviewRows: ReviewRow[] = [
    ...Array.from({ length: 9 }, (_, i) => ({ rating: i === 4 ? 4 : 5, first_seen_at: iso(i * 3 + 1), reviewed_at: iso(i * 3 + 1, 14), reviewed_at_exact: true, status: 'posted', owner_reply: null, posted_at: iso(i * 3 + 1, 9) })),
    { rating: 3, first_seen_at: iso(0, 2), reviewed_at: iso(0, 3), reviewed_at_exact: true, status: 'drafted', owner_reply: null, posted_at: null },
  ]
  const industry = 'Spa'
  const roi = roiDefaultsFor(industry)
  return {
    demo: true,
    generatedAt: now.toISOString(),
    client: { id: '00000000-0000-4000-8000-000000000000', name: 'Lotus Spa Sầm Sơn', industry, area: 'Sầm Sơn, Thanh Hoá' },
    plan: { key: 'done_for_you', label: PLAN_LABEL.done_for_you, monthlyPrice: planPrice },
    results:
      state === 'connected'
        ? {
            state: 'connected',
            current: { views: 4_862, calls: 61, directions: 148, website: 37 },
            previous: { views: 3_915, calls: 47, directions: 112, website: 29 },
            periodLabel: '05/11 – 02/12',
            previousLabel: '08/10 – 04/11',
            daysWithData: 28,
          }
        : { state: 'not_connected' },
    ledger,
    roiDefaults: { key: roi.key, label: roi.label, conversionRate: roi.conversionRate, avgOrderValue: roi.avgOrderValue },
    approvals: [
      {
        kind: 'photos',
        batchId: 'demo-batch',
        count: 3,
        thumbs: [tile('Phòng trị liệu', '#3a4a8c', '#7c8cff'), tile('Quầy lễ tân', '#6b5a33', '#e3c98f'), tile('Liệu trình đá nóng', '#2c5f52', '#6fd3a8')],
        proposedAt: iso(0, 3),
      },
      {
        kind: 'post',
        id: 'demo-post',
        title: 'Ưu đãi gội đầu dưỡng sinh cuối tuần',
        preview:
          'Cuối tuần này, Lotus Spa dành tặng khách lần đầu ghé liệu trình gội đầu dưỡng sinh thảo mộc 45 phút. Không gian yên tĩnh, nước ấm, tinh dầu sả chanh — một khoảng nghỉ đúng nghĩa sau tuần làm việc. Nhắn tin qua Google để giữ chỗ.',
        createdAt: iso(1),
      },
    ],
    timeline: [
      { id: 't1', kind: 'review_reply', at: iso(1, 8), title: 'Phản hồi đánh giá của chị Hạnh', rating: 5, detail: 'Cảm ơn chị Hạnh đã dành thời gian ghé Lotus và để lại lời khen cho bạn Mai. Liệu trình đá nóng đúng là "đặc sản" của tụi em — lần tới chị ghé, nhớ thử thêm tinh dầu bưởi nhé!' },
      { id: 't2', kind: 'photo', at: iso(2, 4), title: 'Đăng 1 ảnh mới lên Google Maps', thumb: tile('Không gian', '#3a4a8c', '#7c8cff') },
      { id: 't3', kind: 'photo', at: iso(2, 5), title: 'Đăng 1 ảnh mới lên Google Maps', thumb: tile('Mặt tiền', '#6b5a33', '#e3c98f') },
      { id: 't4', kind: 'post', at: iso(4), title: 'Đăng bài: Liệu trình chăm sóc da mùa hanh khô', detail: 'Gió mùa về, da dễ căng và bong tróc. Liệu trình cấp ẩm 60 phút với mặt nạ lô hội tươi giúp da mềm lại ngay sau buổi đầu…' },
      { id: 't5', kind: 'rank_check', at: iso(5), title: 'Khảo sát vị trí khi khách tìm “spa Sầm Sơn”' },
      { id: 't6', kind: 'profile_update', at: iso(8), title: 'Cập nhật giờ mở cửa dịp cuối năm' },
      { id: 't7', kind: 'review_reply', at: iso(9), title: 'Phản hồi đánh giá của anh Tuấn', rating: 4, detail: 'Cảm ơn anh Tuấn đã góp ý về thời gian chờ. Tụi em đã thêm một khung giờ đặt lịch buổi tối để anh không phải đợi lâu nữa.' },
      { id: 't8', kind: 'audit', at: iso(12), title: 'Kiểm tra toàn bộ hồ sơ Google' },
    ],
    reviews: { rating: 4.8, total: 214, ratingAsOf: iso(1), health: computeReviewHealth(reviewRows, now) },
    standing: [
      {
        keyword: 'spa Sầm Sơn',
        rank: 3,
        sentence: standingSentence('spa Sầm Sơn', 3),
        coverage: coverageSentence(58),
        scannedAt: iso(5),
        rivals: [
          { name: 'Hoa Sen Spa & Massage', rating: 4.6, reviews: 389, rank: 2, isYou: false },
          { name: 'Moc Spa Thanh Hoá', rating: 4.4, reviews: 172, rank: 3, isYou: false },
          { name: 'An Nhiên Beauty', rating: 4.7, reviews: 96, rank: 5, isYou: false },
          { name: 'Lotus Spa Sầm Sơn', rating: 4.8, reviews: 214, rank: 3, isYou: true },
        ],
      },
      { keyword: 'massage gần biển Sầm Sơn', rank: 7, sentence: standingSentence('massage gần biển Sầm Sơn', 7), coverage: coverageSentence(22), scannedAt: iso(5), rivals: [] },
    ],
  }
}
