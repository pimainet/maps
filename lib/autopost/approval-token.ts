// Link duyệt bài tự đăng cho chủ cơ sở (/p/<token>), không cần đăng nhập, không cần migration.
// Token tự ký (HMAC-SHA256) gắn với đúng 1 bài trong autopost_queue và đúng 1 cơ sở, có hạn dùng.
// Khoá ký: APPROVAL_LINK_SECRET nếu có, không thì AUTOPOST_SECRET (như trước). Đổi khoá đang dùng thì các link cũ hết hiệu lực.
// Tách riêng để có thể đổi AUTOPOST_SECRET (khoá Make gọi API) mà không làm hỏng link duyệt đang gửi cho chủ cơ sở:
// trước khi đổi, đặt APPROVAL_LINK_SECRET = giá trị AUTOPOST_SECRET cũ; sau khi không còn link cũ nào cần dùng thì đổi sang khoá mới.
import crypto from 'node:crypto'

export const APPROVAL_LINK_TTL_DAYS = 7

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOKEN_RE = /^[A-Za-z0-9_-]{40,400}\.[A-Za-z0-9_-]{43}$/

export type ApprovalClaims = { queueId: string; clientId: string; exp: number }

/** Khoá gốc để ký link duyệt. Export để test. */
export function approvalLinkSecret(env: Record<string, string | undefined> = process.env): string | null {
  return env.APPROVAL_LINK_SECRET || env.AUTOPOST_SECRET || null
}

function signingKey(): Buffer | null {
  const secret = approvalLinkSecret()
  if (!secret) return null
  return crypto.createHmac('sha256', secret).update('autopost-owner-approval-link-v1').digest()
}

function sign(payload: string, key: Buffer): string {
  return crypto.createHmac('sha256', key).update(payload).digest('base64url')
}

export function approvalLinksAvailable(): boolean {
  return signingKey() !== null
}

export function createApprovalToken(queueId: string, clientId: string, now = new Date(), ttlDays = APPROVAL_LINK_TTL_DAYS): string | null {
  const key = signingKey()
  if (!key || !UUID_RE.test(queueId) || !UUID_RE.test(clientId)) return null
  const exp = Math.floor(now.getTime() / 1000) + Math.round(ttlDays * 86_400)
  const payload = Buffer.from(JSON.stringify({ q: queueId, c: clientId, e: exp }), 'utf8').toString('base64url')
  return `${payload}.${sign(payload, key)}`
}

export type VerifyResult =
  | { ok: true; claims: ApprovalClaims }
  | { ok: false; reason: 'invalid' | 'expired' | 'unavailable' }

export function verifyApprovalToken(token: unknown, now = new Date()): VerifyResult {
  const key = signingKey()
  if (!key) return { ok: false, reason: 'unavailable' }
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return { ok: false, reason: 'invalid' }
  const [payload, sig] = token.split('.')
  const expected = sign(payload, key)
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'invalid' }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (!UUID_RE.test(parsed?.q) || !UUID_RE.test(parsed?.c) || !Number.isInteger(parsed?.e)) return { ok: false, reason: 'invalid' }
    if (parsed.e * 1000 <= now.getTime()) return { ok: false, reason: 'expired' }
    return { ok: true, claims: { queueId: parsed.q, clientId: parsed.c, exp: parsed.e } }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

export function approvalPath(token: string): string {
  return `/p/${token}`
}

/** Trạng thái hiển thị cho chủ cơ sở. */
export type OwnerPostState = 'pending' | 'approved' | 'rejected' | 'closed'

export function ownerPostState(status: string, lastError?: string | null): OwnerPostState {
  if (status === 'needs_review') return 'pending'
  // Bỏ lượt vì quá giờ đăng mà chưa duyệt (044): chủ cơ sở không từ chối bài này.
  if (status === 'cancelled' && lastError === 'skipped_unapproved') return 'closed'
  if (status === 'captioned' || status === 'posting' || status === 'posted') return 'approved'
  if (status === 'cancelled') return 'rejected'
  return 'closed' // picked (chưa có caption), failed
}

export type OwnerAction = 'approve' | 'reject'

/** Quyết định idempotent: làm gì với hành động của chủ cơ sở dựa trên trạng thái hiện tại. */
export function decideOwnerAction(status: string, action: OwnerAction, lastError?: string | null): 'apply' | 'noop' | 'conflict' {
  const state = ownerPostState(status, lastError)
  if (state === 'pending') return 'apply'
  if (action === 'approve' && state === 'approved') return 'noop'
  if (action === 'reject' && state === 'rejected') return 'noop'
  return 'conflict'
}

export const CAPTION_MIN = 40
export const CAPTION_MAX = 1500
