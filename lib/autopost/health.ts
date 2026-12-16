/**
 * Kiểm tra sức khoẻ tự đăng bài (rủi ro 1: chưa có cảnh báo khi Make / lượt chuẩn bị bài lỗi).
 * Chỉ ĐỌC dữ liệu. Phần đánh giá là hàm thuần để test không cần DB.
 *
 * Phát hiện:
 *  - stuck_posting        Make đã nhận bài (posting) hơn 30 phút mà chưa báo kết quả.
 *  - unconfirmed_posting  bài bị huỷ vì Make không báo kết quả (migration 045) trong 7 ngày: cần xem trên Google Maps.
 *  - post_failed          Make báo đăng lỗi trong 24 giờ qua.
 *  - approved_not_posted  bài đã duyệt nhưng Make không nhận sau lượt đăng (Make không chạy hoặc lượt chuẩn bị bài lỗi).
 *  - google_not_connected cơ sở bật tự đăng nhưng kết nối Google không ở trạng thái connected.
 */
import { UNCONFIRMED_POSTING_REASON } from './queue'

export type HealthQueueRow = {
  id: string
  client_id: string
  status: string
  locked_at: string | null
  approved_at: string | null
  last_error: string | null
}
export type HealthFailureRow = { client_id: string; created_at: string; error_code: string | null; error_message: string | null }
export type HealthClientRow = { id: string; name: string | null; autopost_group: string | null }
export type HealthConnectionRow = { client_id: string; status: string | null }

export type HealthSnapshot = {
  queue: HealthQueueRow[]
  failures: HealthFailureRow[]
  clients: HealthClientRow[]
  connections: HealthConnectionRow[]
}

export type HealthIssue = { level: 'error' | 'warn'; code: string; client_id?: string; queue_id?: string; message: string }
export type HealthReport = { ok: boolean; checked_at: string; issues: HealthIssue[] }

export const STUCK_POSTING_MINUTES = 30
export const APPROVED_WAIT_HOURS_UNGROUPED = 26
export const APPROVED_WAIT_HOURS_GROUPED = 74

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN)

export function evaluateAutopostHealth(s: HealthSnapshot, now = new Date()): HealthReport {
  const t = now.getTime()
  const name = new Map(s.clients.map((c) => [c.id, c.name || c.id]))
  const grouped = new Map(s.clients.map((c) => [c.id, c.autopost_group != null]))
  const issues: HealthIssue[] = []

  for (const q of s.queue) {
    const label = name.get(q.client_id) || q.client_id
    if (q.status === 'posting' && t - ms(q.locked_at) > STUCK_POSTING_MINUTES * 60_000) {
      issues.push({ level: 'error', code: 'stuck_posting', client_id: q.client_id, queue_id: q.id, message: `${label}: Make đã nhận bài nhưng chưa báo kết quả sau ${STUCK_POSTING_MINUTES} phút.` })
    }
    if (q.status === 'cancelled' && q.last_error === UNCONFIRMED_POSTING_REASON && t - ms(q.locked_at) < 7 * 86_400_000) {
      issues.push({ level: 'error', code: 'unconfirmed_posting', client_id: q.client_id, queue_id: q.id, message: `${label}: không rõ bài đã lên Google chưa. Kiểm tra trên Google Maps; ảnh tạm không được dùng lại.` })
    }
    if (q.status === 'captioned') {
      const since = ms(q.approved_at ?? q.locked_at)
      const waitH = grouped.get(q.client_id) ? APPROVED_WAIT_HOURS_GROUPED : APPROVED_WAIT_HOURS_UNGROUPED
      if (Number.isFinite(since) && t - since > waitH * 3_600_000) {
        issues.push({ level: 'error', code: 'approved_not_posted', client_id: q.client_id, queue_id: q.id, message: `${label}: bài đã duyệt hơn ${waitH} giờ mà Make chưa nhận. Kiểm tra kịch bản Make và lượt chuẩn bị bài.` })
      }
    }
  }

  const byClient = new Map<string, HealthFailureRow[]>()
  for (const f of s.failures) {
    if (t - ms(f.created_at) > 86_400_000) continue
    byClient.set(f.client_id, [...(byClient.get(f.client_id) || []), f])
  }
  for (const [clientId, rows] of byClient) {
    const last = [...rows].sort((a, b) => ms(b.created_at) - ms(a.created_at))[0]
    const detail = [last.error_code, (last.error_message || '').slice(0, 160)].filter(Boolean).join(': ')
    issues.push({ level: 'error', code: 'post_failed', client_id: clientId, message: `${name.get(clientId) || clientId}: ${rows.length} lần đăng lỗi trong 24 giờ${detail ? ` (gần nhất: ${detail})` : ''}.` })
  }

  const connected = new Set(s.connections.filter((c) => c.status === 'connected').map((c) => c.client_id))
  for (const c of s.clients) {
    if (!connected.has(c.id)) {
      issues.push({ level: 'error', code: 'google_not_connected', client_id: c.id, message: `${c.name || c.id}: bật tự đăng nhưng kết nối Google không hoạt động.` })
    }
  }

  return { ok: !issues.some((i) => i.level === 'error'), checked_at: now.toISOString(), issues }
}

/** Đọc dữ liệu cho evaluateAutopostHealth. Chỉ SELECT. */
export async function loadAutopostHealth(admin: any, now = new Date()): Promise<HealthSnapshot> {
  const since7 = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  const since1 = new Date(now.getTime() - 86_400_000).toISOString()
  const [active, unconfirmed, failures, clients] = await Promise.all([
    admin.from('autopost_queue').select('id, client_id, status, locked_at, approved_at, last_error').in('status', ['posting', 'captioned']).limit(500),
    admin.from('autopost_queue').select('id, client_id, status, locked_at, approved_at, last_error').eq('status', 'cancelled').eq('last_error', UNCONFIRMED_POSTING_REASON).gte('locked_at', since7).limit(200),
    admin.from('autopost_log').select('client_id, created_at, error_code, error_message').eq('success', false).gte('created_at', since1).limit(500),
    admin.from('clients').select('id, name, autopost_group').eq('autopost_enabled', true).limit(1000),
  ])
  for (const r of [active, unconfirmed, failures, clients]) if (r.error) throw r.error
  const clientRows = (clients.data as HealthClientRow[]) || []
  let connections: HealthConnectionRow[] = []
  if (clientRows.length) {
    const { data, error } = await admin.from('google_connections').select('client_id, status').in('client_id', clientRows.map((c) => c.id))
    if (error) throw error
    connections = (data as HealthConnectionRow[]) || []
  }
  return {
    queue: [...((active.data as HealthQueueRow[]) || []), ...((unconfirmed.data as HealthQueueRow[]) || [])],
    failures: (failures.data as HealthFailureRow[]) || [],
    clients: clientRows,
    connections,
  }
}

/** Nội dung cảnh báo gọn cho email / webhook. */
export function autopostAlertMessage(report: HealthReport): { subject: string; lines: string[] } {
  const errors = report.issues.filter((i) => i.level === 'error')
  return {
    subject: `Tự đăng bài: ${errors.length} vấn đề cần xem`,
    lines: errors.slice(0, 20).map((i) => `- ${i.message}`),
  }
}
