// Trợ lý Bản đồ (màn Tổng quan của chủ cơ sở): chọn trạng thái theo dữ liệu thật. Hàm thuần, không gọi mạng.
// Thứ tự ưu tiên: 1) có việc chờ duyệt  2) có việc ưu tiên đang mở  3) mọi việc đã ổn thỏa.
import { stripPhoneNumbers } from '@/lib/content-phone'
import type { OwnerViewData } from './types'

export type AssistantMood = 'attention' | 'action' | 'calm'
export type AssistantSegment = { text: string; bold?: boolean }

export type AssistantPlan =
  | {
      mood: 'attention'
      segments: AssistantSegment[]
      reviews: number
      posts: number
      photos: number
      /** reviews: sang trang đánh giá; approvals: cuộn tới khối "Chờ anh/chị duyệt" ngay trên trang. */
      target: 'reviews' | 'approvals'
    }
  | { mood: 'action'; segments: AssistantSegment[]; taskId: string; title: string }
  | { mood: 'calm'; segments: AssistantSegment[] }

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 }
const TITLE_MAX = 90

type TaskRow = { id?: string | null; title?: string | null; priority?: string | null; due_date?: string | null; created_at?: string | null }

export function cleanTaskTitle(raw: string | null | undefined): string {
  const t = stripPhoneNumbers(raw || '').replace(/\s+/g, ' ').trim().replace(/[.!\s]+$/, '')
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t
}

/** Việc mở quan trọng nhất: ưu tiên cao trước, rồi hạn gần nhất, rồi việc tạo sớm nhất. */
export function pickPriorityTask(rows: TaskRow[]): { id: string; title: string } | null {
  const ok = rows.filter((r) => r.id && cleanTaskTitle(r.title))
  if (!ok.length) return null
  const rank = (r: TaskRow) => PRIORITY_RANK[String(r.priority || 'medium').toLowerCase()] ?? 1
  const time = (v: string | null | undefined) => {
    const t = v ? Date.parse(v) : NaN
    return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER
  }
  const best = [...ok].sort((a, b) => rank(a) - rank(b) || time(a.due_date) - time(b.due_date) || time(a.created_at) - time(b.created_at))[0]
  return { id: String(best.id), title: cleanTaskTitle(best.title) }
}

export function decideAssistant(data: OwnerViewData, opts: { reviewsEnabled: boolean }): AssistantPlan {
  const reviews = opts.reviewsEnabled ? Math.max(0, data.assistant?.reviewsToApprove ?? 0) : 0
  const posts = data.approvals.filter((a) => a.kind === 'post' || a.kind === 'autopost').length
  const photos = data.approvals.reduce((n, a) => (a.kind === 'photos' ? n + a.count : n), 0)

  if (reviews + posts + photos > 0) {
    const parts: string[] = []
    if (reviews) parts.push(`${reviews} phản hồi đánh giá`)
    if (posts) parts.push(`${posts} bài đăng`)
    if (photos) parts.push(`${photos} ảnh`)
    const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} và ${parts[parts.length - 1]}` : parts[0]
    return {
      mood: 'attention',
      reviews,
      posts,
      photos,
      target: reviews > 0 ? 'reviews' : 'approvals',
      segments: [{ text: 'Có ' }, { text: list, bold: true }, { text: ' đang chờ anh/chị duyệt.' }],
    }
  }

  const task = data.assistant?.priorityTask
  if (task && task.id && cleanTaskTitle(task.title)) {
    const title = cleanTaskTitle(task.title)
    return {
      mood: 'action',
      taskId: task.id,
      title,
      segments: [{ text: 'Việc quan trọng nhất hôm nay: ' }, { text: title, bold: true }, { text: '.' }],
    }
  }

  return { mood: 'calm', segments: [{ text: 'Mọi việc hôm nay đã ổn thỏa. Anh/chị không cần làm gì thêm.' }] }
}

/** Lời chào theo giờ Việt Nam (UTC+7). */
export function greetingFor(now: Date): string {
  const h = new Date(now.getTime() + 7 * 3_600_000).getUTCHours()
  if (h < 5) return 'Chào anh/chị'
  if (h < 11) return 'Chào buổi sáng anh/chị'
  if (h < 13) return 'Chào buổi trưa anh/chị'
  if (h < 18) return 'Chào buổi chiều anh/chị'
  return 'Chào buổi tối anh/chị'
}
