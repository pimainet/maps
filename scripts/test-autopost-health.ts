// Sức khoẻ tự đăng + móc cảnh báo. Không mạng, không DB.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { autopostAlertMessage, evaluateAutopostHealth, type HealthSnapshot } from '../lib/autopost/health'
import { alertEmailEnabled, alertWebhookUrl, sendOpsAlert } from '../lib/ops-alert'

const now = new Date('2026-12-17T02:30:00Z') // 9:30 giờ VN
const H = 3_600_000
const iso = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString()
const HX = 'f524c167-c5a8-4473-bacf-41c369dd7031'
const G = '22222222-2222-4222-8222-222222222222'
const base: HealthSnapshot = {
  queue: [],
  failures: [],
  clients: [{ id: HX, name: 'Hoàng Xuân', autopost_group: null }],
  connections: [{ client_id: HX, status: 'connected' }],
}

// Bình thường: không có vấn đề.
{
  const r = evaluateAutopostHealth({ ...base, queue: [{ id: 'q0', client_id: HX, status: 'needs_review', locked_at: iso(20 * H), approved_at: null, last_error: null }] }, now)
  assert.equal(r.ok, true)
  assert.deepEqual(r.issues, [])
}
// posting 10 phút: chưa báo; 45 phút: báo.
{
  const fresh = evaluateAutopostHealth({ ...base, queue: [{ id: 'q1', client_id: HX, status: 'posting', locked_at: iso(10 * 60_000), approved_at: null, last_error: null }] }, now)
  assert.equal(fresh.ok, true)
  const stuck = evaluateAutopostHealth({ ...base, queue: [{ id: 'q1', client_id: HX, status: 'posting', locked_at: iso(45 * 60_000), approved_at: null, last_error: null }] }, now)
  assert.equal(stuck.ok, false)
  assert.equal(stuck.issues[0].code, 'stuck_posting')
  assert.ok(stuck.issues[0].message.startsWith('Hoàng Xuân'))
}
// Huỷ vì không xác nhận (045) trong 7 ngày: báo; cũ hơn 7 ngày hoặc 'timeout' thường: không báo.
{
  const r = evaluateAutopostHealth({ ...base, queue: [
    { id: 'q2', client_id: HX, status: 'cancelled', locked_at: iso(30 * H), approved_at: null, last_error: 'posting_unconfirmed' },
    { id: 'q3', client_id: HX, status: 'cancelled', locked_at: iso(8 * 24 * H), approved_at: null, last_error: 'posting_unconfirmed' },
    { id: 'q4', client_id: HX, status: 'cancelled', locked_at: iso(3 * H), approved_at: null, last_error: 'timeout' },
  ] }, now)
  assert.deepEqual(r.issues.map((i) => i.queue_id), ['q2'])
  assert.equal(r.issues[0].code, 'unconfirmed_posting')
}
// Đã duyệt mà Make không nhận: chưa nhóm 26 giờ, có nhóm 74 giờ.
{
  const clients = [...base.clients, { id: G, name: 'Nhóm A', autopost_group: 'A' }]
  const connections = [...base.connections, { client_id: G, status: 'connected' }]
  const r = evaluateAutopostHealth({ ...base, clients, connections, queue: [
    { id: 'u1', client_id: HX, status: 'captioned', locked_at: iso(40 * H), approved_at: iso(25 * H), last_error: null },
    { id: 'u2', client_id: HX, status: 'captioned', locked_at: iso(40 * H), approved_at: iso(27 * H), last_error: null },
    { id: 'g1', client_id: G, status: 'captioned', locked_at: iso(80 * H), approved_at: iso(50 * H), last_error: null },
    { id: 'g2', client_id: G, status: 'captioned', locked_at: iso(90 * H), approved_at: iso(75 * H), last_error: null },
  ] }, now)
  assert.deepEqual(r.issues.map((i) => i.queue_id).sort(), ['g2', 'u2'])
  assert.ok(r.issues.every((i) => i.code === 'approved_not_posted'))
}
// Lỗi đăng trong 24 giờ: gộp theo cơ sở, lấy lỗi gần nhất; lỗi cũ hơn 24 giờ bỏ qua.
{
  const r = evaluateAutopostHealth({ ...base, failures: [
    { client_id: HX, created_at: iso(2 * H), error_code: 'http_500', error_message: 'Google lỗi' },
    { client_id: HX, created_at: iso(1 * H), error_code: 'token_revoked', error_message: 'invalid_grant' },
    { client_id: HX, created_at: iso(30 * H), error_code: 'old', error_message: 'cũ' },
  ] }, now)
  assert.equal(r.issues.length, 1)
  assert.equal(r.issues[0].code, 'post_failed')
  assert.ok(r.issues[0].message.includes('2 lần'))
  assert.ok(r.issues[0].message.includes('token_revoked'))
}
// Bật tự đăng nhưng Google không connected.
{
  const r = evaluateAutopostHealth({ ...base, connections: [{ client_id: HX, status: 'revoked' }] }, now)
  assert.equal(r.issues[0].code, 'google_not_connected')
  const m = autopostAlertMessage(r)
  assert.ok(m.subject.includes('1 vấn đề'))
  assert.equal(m.lines.length, 1)
}

// Móc cảnh báo: mặc định chỉ ghi log, không gọi mạng, không email.
async function alerts() {
  assert.equal(alertWebhookUrl({}), null)
  assert.equal(alertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: 'http://insecure.example' }), null)
  assert.equal(alertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: 'không phải url' }), null)
  assert.equal(alertWebhookUrl({ OPS_ALERT_WEBHOOK_URL: 'https://hook.example/x' }), 'https://hook.example/x')
  assert.equal(alertEmailEnabled({}), false)
  assert.equal(alertEmailEnabled({ AUTOPOST_ALERT_EMAIL: 'true' }), true)

  const origErr = console.error
  console.error = () => {}
  try {
    let calls = 0
    const fakeFetch = (async () => { calls++; return { ok: true } as Response }) as typeof fetch
    const off = await sendOpsAlert({ subject: 's', lines: ['a'] }, { env: {}, fetchImpl: fakeFetch, sendEmailToAdmins: async () => { calls++; return 1 }, admin: {} })
    assert.deepEqual(off, { logged: true, webhook: 'skipped', email: 'skipped' })
    assert.equal(calls, 0)

    let body: any = null
    const on = await sendOpsAlert({ subject: 's', lines: ['a', 'b'] }, {
      env: { OPS_ALERT_WEBHOOK_URL: 'https://hook.example/x', AUTOPOST_ALERT_EMAIL: 'true' },
      fetchImpl: (async (_u: any, init: any) => { body = JSON.parse(init.body); return { ok: true } as Response }) as typeof fetch,
      sendEmailToAdmins: async () => 2,
      admin: {},
    })
    assert.deepEqual(on, { logged: true, webhook: 'sent', email: 2 })
    assert.equal(body.text, 's\na\nb')

    // Kênh lỗi không làm throw.
    const broken = await sendOpsAlert({ subject: 's', lines: [] }, {
      env: { OPS_ALERT_WEBHOOK_URL: 'https://hook.example/x', AUTOPOST_ALERT_EMAIL: 'true' },
      fetchImpl: (async () => { throw new Error('down') }) as typeof fetch,
      sendEmailToAdmins: async () => { throw new Error('mail down') },
      admin: {},
    })
    assert.deepEqual(broken, { logged: true, webhook: 'failed', email: 'failed' })
  } finally {
    console.error = origErr
  }
}

// Route prepare: phản hồi legacy giữ nguyên, cảnh báo chỉ nằm trong nhánh lỗi và chạy bằng after().
{
  const route = readFileSync(join(__dirname, '..', 'app/api/autopost/prepare/route.ts'), 'utf8')
  assert.ok(route.includes("if (mode === 'legacy') return NextResponse.json({ items: out.items })"))
  const catchIdx = route.indexOf('} catch (error: any) {')
  assert.ok(catchIdx > 0 && route.indexOf('sendOpsAlert(') > catchIdx)
  assert.ok(route.includes('after(() => sendOpsAlert('))
  // Route báo kết quả không đổi.
  const result = readFileSync(join(__dirname, '..', 'app/api/autopost/result/route.ts'), 'utf8')
  assert.ok(!result.includes('sendOpsAlert'))
}

alerts().then(() => console.log('test-autopost-health: OK'), (e) => { console.error(e); process.exit(1) })
