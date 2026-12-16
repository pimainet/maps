// Lịch lượt đăng, tin nhắn duyệt và danh sách duyệt cho /agency (việc 3). Thuần, không DB.
import { groupForDate, type AutopostGroup } from './prepare-mode'

const H = 3_600_000
const DAY = 24 * H
const VN = 7 * H
/** Giờ lượt đăng (giờ Việt Nam). */
export const POST_HOUR_VN = 9
/** Nhắc lại sau khi gửi link bao lâu (phút). */
export const REMIND_AFTER_MINUTES = 180
/** Lý do ghi vào last_error khi bỏ lượt. */
export const SKIP_REASON = 'skipped_unapproved'

/** Lượt 9:00 (giờ Việt Nam) đầu tiên sau thời điểm now; nếu có nhóm thì là lượt đầu tiên rơi đúng ngày của nhóm. */
export function nextSlotAt(now: Date, group: AutopostGroup | null = null): Date {
  const vnMidnight = Math.floor((now.getTime() + VN) / DAY) * DAY - VN
  let slot = vnMidnight + POST_HOUR_VN * H
  if (slot <= now.getTime()) slot += DAY
  if (group) for (let i = 0; i < 3 && groupForDate(new Date(slot)) !== group; i++) slot += DAY
  return new Date(slot)
}

/** dd/mm theo giờ Việt Nam. */
export function vnDayMonth(t: Date): string {
  const d = new Date(t.getTime() + VN)
  return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0')
}

export function sameVnDay(a: Date, b: Date): boolean {
  return Math.floor((a.getTime() + VN) / DAY) === Math.floor((b.getTime() + VN) / DAY)
}

export type ApprovalMessageKind = 'send' | 'remind'

/** Tin nhắn cho chủ cơ sở. Giọng thương hiệu: anh/chị, cơ sở; không dấu chấm than, không emoji, không gạch dài. */
export function approvalMessage(kind: ApprovalMessageKind, businessName: string | null | undefined, url: string, slotAt: Date): string {
  const name = (businessName || '').trim() || 'cơ sở'
  const when = '9:00 sáng ' + vnDayMonth(slotAt)
  if (kind === 'send') {
    return 'Chào anh/chị. Bài đăng Google Maps cho ' + name + ' đã được soạn sẵn cho lượt ' + when + '. Anh/chị mở link, xem qua ảnh và nội dung rồi duyệt giúp nhé: ' + url
  }
  return 'Chào anh/chị. Bài đăng Google Maps cho ' + name + ' vẫn đang chờ anh/chị duyệt. Nếu chưa duyệt trước ' + when + ', hệ thống sẽ bỏ qua lượt này và soạn bài mới cho lượt sau. Link duyệt: ' + url
}

export type NextRunRow = { id: string; client_id: string; status: string; slot_at: string | null; approver?: string | null }

/**
 * Danh sách cho buổi tối trên /agency: bài của lượt 9:00 kế tiếp (nhóm chạy sáng mai).
 * Chỉ lấy bài có slot_at rơi đúng ngày của lượt kế tiếp; bài cũ (slot_at = NULL) vẫn nằm ở danh sách từng cơ sở như trước.
 */
export function nextRunSummary(rows: NextRunRow[], now: Date) {
  const slot = nextSlotAt(now)
  const mine = rows.filter((r) => r.slot_at && sameVnDay(new Date(r.slot_at), slot))
  return {
    slot_at: slot.toISOString(),
    group: groupForDate(slot) as AutopostGroup,
    pending_ids: mine.filter((r) => r.status === 'needs_review').map((r) => r.id),
    approved: mine.filter((r) => r.status === 'captioned').length,
  }
}

export type OwnerQueueRow = {
  id: string
  client_id: string
  status: string
  slot_at: string | null
  approval_link_sent_at: string | null
  approval_reminded_at: string | null
  skipped_at: string | null
}
export type OwnerLinkState = 'not_sent' | 'sent' | 'reminded'

/** Gom dữ liệu cho thẻ "Chủ cơ sở duyệt bài" trên /agency. */
export function ownerApprovalRows(pending: OwnerQueueRow[], skipped: OwnerQueueRow[], names: Map<string, string>, now: Date) {
  const nextSlot = nextSlotAt(now)
  const linkState = (r: OwnerQueueRow): OwnerLinkState => (r.approval_reminded_at ? 'reminded' : r.approval_link_sent_at ? 'sent' : 'not_sent')
  return {
    next_slot_at: nextSlot.toISOString(),
    pending: pending
      .filter((r) => r.status === 'needs_review' && r.slot_at)
      .map((r) => ({
        queue_id: r.id,
        client_id: r.client_id,
        client_name: names.get(r.client_id) ?? null,
        slot_at: r.slot_at as string,
        next_run: sameVnDay(new Date(r.slot_at as string), nextSlot),
        link: linkState(r),
      })),
    skipped: skipped.map((r) => ({
      queue_id: r.id,
      client_id: r.client_id,
      client_name: names.get(r.client_id) ?? null,
      slot_at: r.slot_at,
      skipped_at: r.skipped_at,
      link: linkState(r),
    })),
  }
}
