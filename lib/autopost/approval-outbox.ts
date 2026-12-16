// Hộp thư đi duyệt bài cho chủ cơ sở (việc 3). Zalo OA (làm sau) sẽ gọi qua /api/autopost/approval-outbox:
//   1) list kind 'send' / 'remind' -> danh sách bài cần gửi link / cần nhắc, kèm link và tin nhắn soạn sẵn;
//   2) mark 'sent' / 'reminded' TRƯỚC khi gửi (giữ chỗ, chỉ gửi khi ok = true) -> không bao giờ gửi trùng;
//   3) gửi lỗi -> mark 'send_failed' / 'remind_failed' để bài quay lại danh sách.
import { approvalMessage, REMIND_AFTER_MINUTES, type ApprovalMessageKind } from './approval-schedule'

export type OutboxItem = {
  queue_id: string
  client_id: string
  client_name: string | null
  slot_at: string
  url: string | null
  message: string | null
}

export type MarkKind = 'sent' | 'reminded' | 'send_failed' | 'remind_failed'
export const MARK_KINDS: readonly MarkKind[] = ['sent', 'reminded', 'send_failed', 'remind_failed']

export function isMarkKind(v: unknown): v is MarkKind {
  return typeof v === 'string' && (MARK_KINDS as readonly string[]).includes(v)
}
export function isOutboxKind(v: unknown): v is ApprovalMessageKind {
  return v === 'send' || v === 'remind'
}

export async function listApprovalOutbox(
  admin: any,
  opts: { kind: ApprovalMessageKind; limit?: number; origin: string; makePath: (queueId: string, clientId: string) => string | null; remindAfterMinutes?: number },
): Promise<OutboxItem[]> {
  const { data, error } = await admin.rpc('autopost_approval_outbox', {
    p_kind: opts.kind,
    p_remind_after_minutes: opts.remindAfterMinutes ?? REMIND_AFTER_MINUTES,
    p_limit: Math.min(200, Math.max(1, Number(opts.limit) || 50)),
  })
  if (error) throw error
  const origin = opts.origin.replace(/\/$/, '')
  return ((data as any[]) || []).map((r) => {
    const path = opts.makePath(r.queue_id, r.client_id)
    const url = path ? origin + path : null
    return {
      queue_id: r.queue_id,
      client_id: r.client_id,
      client_name: r.client_name ?? null,
      slot_at: new Date(r.slot_at).toISOString(),
      url,
      message: url ? approvalMessage(opts.kind, r.client_name, url, new Date(r.slot_at)) : null,
    }
  })
}

export async function markApprovalMessage(admin: any, queueId: string, kind: MarkKind): Promise<{ ok: boolean; reason?: string }> {
  const { data, error } = await admin.rpc('autopost_mark_approval_message', { p_queue_id: queueId, p_kind: kind })
  if (error) throw error
  const r: any = data || {}
  return r.ok ? { ok: true } : { ok: false, reason: r.reason || 'unknown' }
}
