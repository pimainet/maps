import assert from 'node:assert/strict'
import {
  APPROVAL_LINK_TTL_DAYS,
  approvalLinkSecret,
  createApprovalToken,
  decideOwnerAction,
  ownerPostState,
  verifyApprovalToken,
} from '../lib/autopost/approval-token'

process.env.AUTOPOST_SECRET = 'test-secret-for-approval-links-only'
const Q = '11111111-2222-4333-8444-555555555555'
const C = 'f524c167-c5a8-4473-bacf-41c369dd7031'
const OTHER = '064cadbd-eab4-46cf-ba5b-962b95cbd326'
const now = new Date('2026-12-16T04:00:00Z')

// Tạo và xác minh
const t = createApprovalToken(Q, C, now)!
assert.ok(t && t.includes('.'))
const v = verifyApprovalToken(t, now)
assert.ok(v.ok)
if (v.ok) {
  assert.equal(v.claims.queueId, Q)
  assert.equal(v.claims.clientId, C)
}
// Link gắn với đúng cơ sở: token của cơ sở khác mang clientId khác, route lọc theo cả hai
const tOther = createApprovalToken(Q, OTHER, now)!
const vOther = verifyApprovalToken(tOther, now)
assert.ok(vOther.ok && vOther.claims.clientId === OTHER)

// Giả mạo: đổi payload hoặc chữ ký
const [p, s] = t.split('.')
const forgedPayload = Buffer.from(JSON.stringify({ q: Q, c: OTHER, e: 4102444800 })).toString('base64url')
assert.deepEqual(verifyApprovalToken(`${forgedPayload}.${s}`, now), { ok: false, reason: 'invalid' })
const flipped = s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A')
assert.deepEqual(verifyApprovalToken(`${p}.${flipped}`, now), { ok: false, reason: 'invalid' })
assert.deepEqual(verifyApprovalToken('abc', now), { ok: false, reason: 'invalid' })
assert.deepEqual(verifyApprovalToken(null, now), { ok: false, reason: 'invalid' })
// Đổi secret thì link cũ hết hiệu lực
process.env.AUTOPOST_SECRET = 'another-secret'
assert.deepEqual(verifyApprovalToken(t, now), { ok: false, reason: 'invalid' })
process.env.AUTOPOST_SECRET = 'test-secret-for-approval-links-only'

// Hết hạn
const before = new Date(now.getTime() + (APPROVAL_LINK_TTL_DAYS * 86_400 - 60) * 1000)
const after = new Date(now.getTime() + (APPROVAL_LINK_TTL_DAYS * 86_400 + 60) * 1000)
assert.ok(verifyApprovalToken(t, before).ok)
assert.deepEqual(verifyApprovalToken(t, after), { ok: false, reason: 'expired' })

// Không có secret thì không tạo/xác minh được
delete process.env.AUTOPOST_SECRET
assert.equal(createApprovalToken(Q, C, now), null)
assert.deepEqual(verifyApprovalToken(t, now), { ok: false, reason: 'unavailable' })

// Trạng thái hiển thị
assert.equal(ownerPostState('needs_review'), 'pending')
for (const st of ['captioned', 'posting', 'posted']) assert.equal(ownerPostState(st), 'approved')
assert.equal(ownerPostState('cancelled'), 'rejected')
assert.equal(ownerPostState('failed'), 'closed')

// Duyệt / không đăng, idempotent
assert.equal(decideOwnerAction('needs_review', 'approve'), 'apply')
assert.equal(decideOwnerAction('needs_review', 'reject'), 'apply')
for (const st of ['captioned', 'posting', 'posted']) assert.equal(decideOwnerAction(st, 'approve'), 'noop') // bấm Duyệt lần 2
assert.equal(decideOwnerAction('cancelled', 'reject'), 'noop') // bấm Không đăng lần 2
assert.equal(decideOwnerAction('cancelled', 'approve'), 'conflict') // đã không đăng thì không duyệt lại
assert.equal(decideOwnerAction('captioned', 'reject'), 'conflict') // đã duyệt thì không huỷ qua link
assert.equal(decideOwnerAction('posted', 'reject'), 'conflict')
assert.equal(decideOwnerAction('failed', 'approve'), 'conflict')

// Khoá link duyệt tách khỏi khoá Make: mặc định vẫn là AUTOPOST_SECRET (y như trước).
assert.equal(approvalLinkSecret({ AUTOPOST_SECRET: 'a' }), 'a')
assert.equal(approvalLinkSecret({ AUTOPOST_SECRET: 'a', APPROVAL_LINK_SECRET: 'b' }), 'b')
assert.equal(approvalLinkSecret({ APPROVAL_LINK_SECRET: '' , AUTOPOST_SECRET: 'a' }), 'a')
assert.equal(approvalLinkSecret({}), null)
{
  // Đổi AUTOPOST_SECRET nhưng giữ khoá cũ ở APPROVAL_LINK_SECRET: link đã gửi vẫn dùng được.
  process.env.AUTOPOST_SECRET = 'old-weak'
  delete process.env.APPROVAL_LINK_SECRET
  const tk = createApprovalToken(Q, C, now)!
  process.env.AUTOPOST_SECRET = 'new-strong-secret'
  assert.deepEqual(verifyApprovalToken(tk, now), { ok: false, reason: 'invalid' })
  process.env.APPROVAL_LINK_SECRET = 'old-weak'
  assert.ok(verifyApprovalToken(tk, now).ok)
  delete process.env.APPROVAL_LINK_SECRET
  delete process.env.AUTOPOST_SECRET
}

console.log('test-autopost-approval-link: OK')
