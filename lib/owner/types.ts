// Dữ liệu màn hình chủ quán (API /api/owner → components/owner/owner-view.tsx).
import type { MetricTotals, ReviewHealth, ValueLedger } from './math'

export type OwnerResults =
  | { state: 'connected'; current: MetricTotals; previous: MetricTotals; periodLabel: string; previousLabel: string; daysWithData: number }
  | { state: 'not_connected' }
  /** Đã kết nối nhưng Google chưa trả số liệu (thiếu quyền, API chưa bật, hồ sơ chưa xác minh…). */
  | { state: 'unavailable'; reason: string }

export type OwnerApproval =
  | { kind: 'post'; id: string; title: string; preview: string; createdAt: string }
  | { kind: 'photos'; batchId: string; count: number; thumbs: string[]; proposedAt: string | null }
  /** Bài tự đăng (autopost_queue) đang chờ chủ cơ sở duyệt; approvalPath là link /p/<token> không cần đăng nhập. */
  | { kind: 'autopost'; id: string; caption: string; photoUrl: string | null; approvalPath: string | null; createdAt: string }

export type TimelineItem = {
  id: string
  kind: 'photo' | 'review_reply' | 'post' | 'profile_update' | 'rank_check' | 'audit'
  at: string // ISO
  title: string
  detail?: string | null // trích phản hồi / bài (đã gỡ SĐT)
  thumb?: string | null
  rating?: number | null
}

export type OwnerStanding = {
  keyword: string
  rank: number | null
  sentence: string
  coverage: string | null
  scannedAt: string
  rivals: { name: string; rating: number | null; reviews: number | null; rank: number | null; isYou: boolean }[]
}

/** Dữ liệu cho Trợ lý Bản đồ trên màn Tổng quan (đều đã có sẵn trong CSDL, không thêm nguồn mới). */
export type OwnerAssistantData = {
  /** Phản hồi đánh giá đã có bản nháp, đang chờ chủ cơ sở duyệt (0 khi tính năng đánh giá tắt). */
  reviewsToApprove: number
  /** Việc đang mở quan trọng nhất của cơ sở (ưu tiên cao trước, hạn gần trước). */
  priorityTask: { id: string; title: string } | null
}

export type OwnerViewData = {
  /** true = dữ liệu minh hoạ (giao diện luôn hiện nhãn rõ ràng). */
  demo: boolean
  generatedAt: string
  client: { id: string; name: string; industry: string | null; area: string | null }
  plan: { key: string; label: string; monthlyPrice: number }
  results: OwnerResults
  ledger: ValueLedger
  roiDefaults: { key: string; label: string; conversionRate: number; avgOrderValue: number }
  approvals: OwnerApproval[]
  timeline: TimelineItem[]
  reviews: { rating: number | null; total: number | null; ratingAsOf: string | null; health: ReviewHealth } | null
  standing: OwnerStanding[] | null
  /** Không có ở bản minh hoạ cũ: giao diện coi như 0 đánh giá chờ và không có việc ưu tiên. */
  assistant?: OwnerAssistantData
}
