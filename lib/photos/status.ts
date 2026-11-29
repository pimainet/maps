/** Vòng đời một ảnh trong lô duyệt/đăng lên thư viện Maps. */
export const GALLERY_ITEM_STATUSES = [
  'proposed',
  'approved',
  'rejected',
  'publishing',
  'published',
  'failed',
  'manual_done',
] as const

export type GalleryItemStatus = (typeof GALLERY_ITEM_STATUSES)[number]

export const GALLERY_BATCH_STATUSES = [
  'pending_approval',
  'partial',
  'ready_to_publish',
  'publishing',
  'done',
  'cancelled',
] as const

export type GalleryBatchStatus = (typeof GALLERY_BATCH_STATUSES)[number]

/** Ảnh còn chiếm chỗ lô đang mở / có thể đăng — không đề xuất lại. */
export const OPEN_ITEM_STATUSES: ReadonlySet<string> = new Set([
  'proposed',
  'approved',
  'publishing',
  'failed',
])

/** Đã lên Maps (API hoặc đánh dấu đăng tay) — không đăng trùng. */
export const DONE_ITEM_STATUSES: ReadonlySet<string> = new Set(['published', 'manual_done'])

/** Ảnh đã chiếm hạn mức tuần (từ chối thì nhường suất cho ảnh khác). */
export const QUOTA_ITEM_STATUSES: ReadonlySet<string> = new Set([
  'proposed',
  'approved',
  'publishing',
  'published',
  'failed',
  'manual_done',
])

const ITEM_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  proposed: new Set(['approved', 'rejected']),
  approved: new Set(['publishing', 'rejected', 'manual_done']),
  rejected: new Set([]),
  publishing: new Set(['published', 'failed', 'approved']), // approved = nhả khoá khi lỗi giữa chừng
  published: new Set([]),
  failed: new Set(['publishing', 'approved', 'manual_done', 'rejected']),
  manual_done: new Set([]),
}

export function canTransitionItem(from: string, to: string): boolean {
  if (from === to) return true
  return ITEM_TRANSITIONS[from]?.has(to) === true
}

export function deriveBatchStatus(itemStatuses: string[]): GalleryBatchStatus {
  const live = itemStatuses.filter((s) => s !== 'rejected')
  if (itemStatuses.length === 0) return 'cancelled'
  if (live.length === 0) return 'done' // tất cả từ chối — lô kết thúc, tuần sau chọn lô mới
  const undecided = live.some((s) => s === 'proposed')
  const publishing = live.some((s) => s === 'publishing')
  const pendingPub = live.some((s) => s === 'approved' || s === 'failed')
  const allDone = live.every((s) => s === 'published' || s === 'manual_done')
  if (allDone) return 'done'
  if (publishing) return 'publishing'
  if (undecided && (pendingPub || live.some((s) => s === 'published' || s === 'manual_done'))) return 'partial'
  if (undecided) return 'pending_approval'
  if (pendingPub) return 'ready_to_publish'
  return 'partial'
}

export function itemStatusLabel(status: string): string {
  return (
    {
      proposed: 'Chờ duyệt',
      approved: 'Đã duyệt',
      rejected: 'Từ chối',
      publishing: 'Đang đăng',
      published: 'Đã lên Maps',
      failed: 'Lỗi đăng',
      manual_done: 'Đã đăng tay',
    }[status] || status
  )
}

export function batchStatusLabel(status: string): string {
  return (
    {
      pending_approval: 'Chờ chủ quán duyệt',
      partial: 'Duyệt một phần',
      ready_to_publish: 'Sẵn sàng đăng',
      publishing: 'Đang đăng',
      done: 'Hoàn tất',
      cancelled: 'Đã huỷ',
    }[status] || status
  )
}

/** Đã có tên media GBP thì không gọi API lần nữa. */
export function alreadyPublished(item: { status?: string | null; gbp_media_name?: string | null }): boolean {
  return Boolean(item.gbp_media_name) || item.status === 'published' || item.status === 'manual_done'
}

export const MAX_PUBLISH_ATTEMPTS = 5
