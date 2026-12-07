// Báo cáo MINH HOẠ (dữ liệu giả, luôn demo=true để giao diện gắn nhãn "Dữ liệu minh hoạ"). Chỉ dùng cho trang preview, không bao giờ ghi vào DB.
import { buildValueReport, type HeatGrid, type ValueReport } from './value-report'
import type { PlanKey } from '@/lib/billing/plans'

export type DemoVariant = 'full' | 'sparse' | 'down'

function heat(): HeatGrid {
  const n = 5
  const before: (number | null)[] = []
  const after: (number | null)[] = []
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const d = Math.abs(r - 2) + Math.abs(c - 2)
      before.push(d <= 1 ? 3 + d * 2 : d === 2 ? 12 : d === 3 ? 18 : null)
      after.push(d === 0 ? 1 : d === 1 ? 2 : d === 2 ? (c === 0 || r === 0 ? 8 : 3) : d === 3 ? 9 : 15)
    }
  }
  return { keyword: 'quán cà phê gần đây', size: n, before, after }
}

export function demoValueReport(variant: DemoVariant = 'full', plan: PlanKey = 'done_for_you'): ValueReport {
  const now = new Date('2026-12-02T03:00:00Z')
  const base = { period: '2026-11', clientName: 'Quán Mẫu (minh hoạ)', now, demo: true, partial: false, plan } as const
  const rank = (cur: [number, number, number], prev: [number, number, number]) => [{
    keyword: 'quán cà phê gần đây',
    current: { keyword: 'quán cà phê gần đây', solv: cur[0], arp: cur[1], atrp: cur[1], top10: cur[2], centerRank: 1, scannedAt: '2026-11-26T03:00:00Z' },
    previous: { keyword: 'quán cà phê gần đây', solv: prev[0], arp: prev[1], atrp: prev[1], top10: prev[2], centerRank: 3, scannedAt: '2026-10-27T03:00:00Z' },
  }]
  if (variant === 'sparse') {
    // Mới dùng: chưa nhập số Google, chưa quét hạng → chỉ hiện việc đã làm + đánh giá
    return buildValueReport({
      ...base,
      actions: { cur: null, prev: null },
      reviews: { rating: null, total: null, prevRating: null, prevTotal: null, newCount: 4, prevNewCount: null, replied: 4, open: 0 },
      rank: null, heat: null,
      work: { posts: 6, replies: 4, photos: 8, profileUpdates: 2, prevTotal: null },
      roi: { avgOrderValue: null, conversionRate: 0.25 },
    })
  }
  if (variant === 'down') {
    return buildValueReport({
      ...base,
      actions: { cur: { calls: 38, directions: 71, website: 20, views: 2100 }, prev: { calls: 45, directions: 80, website: 23, views: 2300 } },
      reviews: { rating: 4.6, total: 121, prevRating: 4.6, prevTotal: 118, newCount: 3, prevNewCount: 5, replied: 3, open: 1 },
      rank: rank([38, 5.1, 70], [45, 4.4, 74]), heat: null,
      work: { posts: 5, replies: 3, photos: 4, profileUpdates: 0, prevTotal: 10 },
      roi: { avgOrderValue: 70000, conversionRate: 0.25 },
    })
  }
  return buildValueReport({
    ...base,
    actions: { cur: { calls: 64, directions: 112, website: 41, views: 3400 }, prev: { calls: 48, directions: 83, website: 30, views: 2600 } },
    reviews: { rating: 4.7, total: 128, prevRating: 4.6, prevTotal: 118, newCount: 10, prevNewCount: 6, replied: 10, open: 0 },
    rank: rank([54, 3.2, 82], [31, 5.4, 66]), heat: heat(),
    work: { posts: 8, replies: 10, photos: 12, profileUpdates: 3, prevTotal: 20 },
    roi: { avgOrderValue: 70000, conversionRate: 0.25 },
  })
}
