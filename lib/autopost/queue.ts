/**
 * Khoá trạng thái hàng đợi đăng bài (autopost_queue) để Make không đăng trùng.
 *
 * Vòng đời: picked -> captioned (đã duyệt, chờ Make) -> posting (Make đã nhận) -> posted | failed.
 * Lỗi còn thử lại được: report_post_result đưa posting về captioned (tối đa 3 lần).
 * Bài kẹt ở posting quá 120 phút bị release_stale_autopost huỷ (an toàn hơn là đăng lại và có thể trùng).
 * Từ migration 045: lý do là UNCONFIRMED_POSTING_REASON và ảnh bị coi như vừa đăng (last_posted_at = now()),
 * để không chọn lại ảnh có thể đã lên Google. Nhân viên kiểm tra trên Google Maps rồi mới quyết định dùng lại ảnh.
 */

/** last_error của bài Make đã nhận nhưng không báo kết quả (có thể đã lên Google). */
export const UNCONFIRMED_POSTING_REASON = 'posting_unconfirmed'

type QueueClient = {
  from: (table: string) => any
}

/**
 * Nhận 1 bài captioned để giao cho Make: chuyển nguyên tử captioned -> posting và đặt lại locked_at
 * (đồng hồ dọn bài kẹt tính từ lúc nhận). Trả true chỉ khi chính lượt này nhận được bài;
 * lượt Make khác (hoặc chạy lại) thấy bài đã posting nên bỏ qua.
 */
export async function claimForPosting(admin: QueueClient, queueId: string): Promise<boolean> {
  const { data, error } = await admin
    .from('autopost_queue')
    .update({ status: 'posting', locked_at: new Date().toISOString() })
    .eq('id', queueId)
    .eq('status', 'captioned')
    .select('id')
  if (error) throw error
  return Array.isArray(data) && data.length > 0
}

/**
 * Có nên ghi kết quả Make báo về cho bài đang ở trạng thái `status` không.
 * - posted: đã xong, mọi báo cáo thêm đều bỏ qua (tránh ghi log đôi, tăng used_count đôi, hay đẩy bài đã đăng về captioned).
 * - failed / cancelled: chỉ nhận báo thành công (Make đã đăng thật nhưng bài vừa bị dọn); báo lỗi thì bỏ qua.
 * - các trạng thái còn lại (posting, captioned...): nhận.
 */
export function shouldApplyResult(status: string | null | undefined, success: boolean): boolean {
  if (status === 'posted') return false
  if ((status === 'failed' || status === 'cancelled') && !success) return false
  return true
}
