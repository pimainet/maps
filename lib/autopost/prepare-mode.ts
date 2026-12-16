/**
 * Chế độ của lượt /api/autopost/prepare.
 *
 * - legacy (không gửi "mode"): như cũ — vừa tạo bài mới (chờ duyệt) vừa giao bài đã duyệt cho Make.
 *   Giữ nguyên để kịch bản Make đang chạy lúc 9:00 (body {"limit":20}) không bị ảnh hưởng.
 * - draft: CHỈ soạn bài cho các cơ sở đến lượt đăng trong vòng dueAheadHours tới (mặc định 24 giờ).
 *   Không bao giờ giao bài cho Make (items luôn rỗng), kể cả bài không cần duyệt.
 *   Chạy buổi chiều hôm trước để chủ cơ sở / nhân viên duyệt trong buổi tối.
 * - post: CHỈ giao bài đã duyệt (captioned) cho Make, không tạo bài mới. Dùng cho lượt 9:00 sau khi đã có lượt draft.
 *
 * Sau này thêm nhóm lịch cố định (A/B/C) chỉ cần thêm bộ lọc nhóm vào cả draft lẫn post.
 */

export type PrepareMode = 'legacy' | 'draft' | 'post'

/** Soạn trước cho cơ sở đến hạn trong vòng 24 giờ tới: chạy 15:00 thì bắt được cơ sở đến hạn trước 15:00 hôm sau. */
export const DRAFT_DUE_AHEAD_HOURS_DEFAULT = 24
/** Không cho soạn quá xa: với lượt 15:00, tối đa 30 giờ nghĩa là bài lên sớm hơn hạn nhiều nhất khoảng nửa ngày. */
export const DRAFT_DUE_AHEAD_HOURS_MAX = 30

export type ParsedMode = { ok: true; mode: PrepareMode } | { ok: false; error: string }

export function parsePrepareMode(raw: unknown): ParsedMode {
  if (raw === undefined || raw === null || raw === '') return { ok: true, mode: 'legacy' }
  if (raw === 'legacy' || raw === 'draft' || raw === 'post') return { ok: true, mode: raw }
  // Không đoán: chế độ lạ mà rơi về legacy có thể vừa tạo vừa đăng ngoài ý muốn.
  return { ok: false, error: 'mode phải là "draft", "post" hoặc bỏ trống.' }
}

export type ModePlan = {
  /** Có gọi pick_next_post để tạo bài mới không. */
  createDrafts: boolean
  /** Có giao bài cho Make (claim captioned -> posting) không. */
  handToMake: boolean
}

export function modePlan(mode: PrepareMode): ModePlan {
  switch (mode) {
    case 'draft':
      return { createDrafts: true, handToMake: false }
    case 'post':
      return { createDrafts: false, handToMake: true }
    default:
      return { createDrafts: true, handToMake: true }
  }
}

export function clampDueAheadHours(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return DRAFT_DUE_AHEAD_HOURS_DEFAULT
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n)) return DRAFT_DUE_AHEAD_HOURS_DEFAULT
  return Math.min(DRAFT_DUE_AHEAD_HOURS_MAX, Math.max(0, n))
}

/**
 * Bài có phải chờ người duyệt không.
 * - Gói Làm hộ: luôn chờ nhân viên duyệt trên /agency, kể cả khi cơ sở tắt "duyệt tay".
 * - Gói chủ tự duyệt: theo autopost_review_mode (mặc định bật).
 * - Caption chưa đạt giọng thương hiệu: luôn chờ duyệt.
 */
export function needsHumanReview(input: { reviewMode: boolean | null | undefined; staffReview: boolean; voiceOk: boolean }): boolean {
  return input.reviewMode !== false || input.staffReview || !input.voiceOk
}
