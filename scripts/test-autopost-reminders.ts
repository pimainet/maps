// Việc 3: nhắc duyệt theo gói, hộp thư đi cho Zalo OA, bỏ lượt khi quá giờ (migration 044). Không mạng, không DB thật.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { approvalMessage, nextRunSummary, nextSlotAt, ownerApprovalRows, sameVnDay, vnDayMonth } from '../lib/autopost/approval-schedule'
import { isMarkKind, isOutboxKind, listApprovalOutbox, markApprovalMessage } from '../lib/autopost/approval-outbox'
import { decideOwnerAction, ownerPostState } from '../lib/autopost/approval-token'
import { runPrepare, type PrepareInput } from '../lib/autopost/prepare-run'
import { FakeDb, H, deps, seed } from './autopost-fake-db'

const vn = (s: string) => new Date(s + '+07:00')
const input = (mode: PrepareInput['mode'], extra: Partial<PrepareInput> = {}): PrepareInput => ({ mode, limit: 20, clientId: null, topic: null, topicTags: [], ...extra })
const statusOf = (db: FakeDb, client: string) => db.queue.filter((q) => q.client_id === client).map((q) => q.status)
const LONG_AGO = 10 * 24 * H

async function main() {
  // ---------- lịch lượt đăng ----------
  assert.equal(nextSlotAt(vn('2026-12-16T15:00:00')).toISOString(), vn('2026-12-17T09:00:00').toISOString())
  assert.equal(nextSlotAt(vn('2026-12-17T08:00:00')).toISOString(), vn('2026-12-17T09:00:00').toISOString())
  assert.equal(nextSlotAt(vn('2026-12-17T09:00:00')).toISOString(), vn('2026-12-18T09:00:00').toISOString(), 'đúng 9:00 thì lượt đó đang chạy, lấy lượt sau')
  assert.equal(nextSlotAt(vn('2026-12-17T23:30:00')).toISOString(), vn('2026-12-18T09:00:00').toISOString())
  assert.equal(nextSlotAt(vn('2026-12-18T15:00:00'), 'A').toISOString(), vn('2026-12-19T09:00:00').toISOString())
  assert.equal(nextSlotAt(vn('2026-12-18T15:00:00'), 'B').toISOString(), vn('2026-12-20T09:00:00').toISOString())
  assert.equal(vnDayMonth(vn('2026-12-17T09:00:00')), '17/12')
  assert.ok(sameVnDay(vn('2026-12-17T00:10:00'), vn('2026-12-17T23:50:00')))

  // ---------- tin nhắn: giọng thương hiệu ----------
  const url = 'https://app.example/p/abc'
  for (const kind of ['send', 'remind'] as const) {
    for (const name of ['Hoàng Xuân Beauty Spa', null]) {
      const m = approvalMessage(kind, name, url, vn('2026-12-17T09:00:00'))
      assert.ok(m.includes('anh/chị'), m)
      assert.ok(m.includes(url))
      assert.ok(m.includes('9:00 sáng 17/12'))
      assert.ok(!/[!—–]/.test(m), 'không chấm than, không gạch dài: ' + m)
      assert.ok(!/\p{Extended_Pictographic}/u.test(m), 'không emoji')
      if (!name) assert.ok(m.includes('cho cơ sở'))
    }
  }
  assert.ok(isOutboxKind('send') && isOutboxKind('remind') && !isOutboxKind('sent'))
  assert.ok(isMarkKind('sent') && isMarkKind('remind_failed') && !isMarkKind('send'))

  // ---------- link /p: bài bỏ lượt hiện "không còn chờ duyệt", không phải "đã từ chối" ----------
  assert.equal(ownerPostState('cancelled', 'skipped_unapproved'), 'closed')
  assert.equal(ownerPostState('cancelled'), 'rejected', 'bài chủ từ chối vẫn như cũ')
  assert.equal(ownerPostState('cancelled', 'timeout'), 'rejected')
  assert.equal(decideOwnerAction('cancelled', 'approve', 'skipped_unapproved'), 'conflict')
  assert.equal(decideOwnerAction('needs_review', 'approve'), 'apply')

  // ---------- luồng: soạn 15:00, gửi link, nhắc 1 lần, bỏ lượt ----------
  const db = new FakeDb()
  db.now = vn('2026-12-16T15:00:00').getTime()
  seed(db, 'O', { reviewMode: true, lastPostAgoMs: LONG_AGO }) // gói chủ tự duyệt
  seed(db, 'S', { dfy: true, reviewMode: true, lastPostAgoMs: LONG_AGO }) // gói Làm hộ
  seed(db, 'L', { reviewMode: true, lastPostAgoMs: LONG_AGO })
  // Bài cũ đang chờ duyệt (như bài 7f4ef6f4 của Hoàng Xuân): không có slot_at, không có approver.
  const legacyQ = { id: 'q-legacy', client_id: 'L', workspace_id: 'ws-L', photo_id: 'L-p0', status: 'needs_review', locked_at: db.now - 30 * H, created_at: db.now - 30 * H, caption: 'bài cũ', topic: null, cta_type: 'CALL', cta_url: null }
  db.queue.push(legacyQ)
  db.photos.find((p) => p.id === 'L-p0')!.status = 'reserved'

  const d1 = await runPrepare(deps(db), input('draft'))
  assert.equal(d1.skipped, 0)
  const qO = db.queue.find((q) => q.client_id === 'O')!
  const qS = db.queue.find((q) => q.client_id === 'S')!
  assert.equal(qO.status, 'needs_review')
  assert.equal(qO.approver, 'owner')
  assert.equal(qO.slot_at, vn('2026-12-17T09:00:00').toISOString(), 'bài soạn cho lượt 9:00 sáng mai')
  assert.equal(qS.approver, 'staff')
  assert.deepEqual(statusOf(db, 'L'), ['needs_review'], 'cơ sở có bài cũ đang chờ: không soạn thêm')

  const admin = deps(db).admin
  const makePath = (q: string) => '/p/tok-' + q
  const list = (kind: 'send' | 'remind') => listApprovalOutbox(admin, { kind, origin: 'https://app.example/', makePath })

  // Danh sách gửi link: chỉ bài gói chủ tự duyệt của luồng mới.
  let send = await list('send')
  assert.deepEqual(send.map((i) => i.client_id), ['O'], 'không có bài gói Làm hộ, không có bài cũ')
  assert.equal(send[0].url, 'https://app.example/p/tok-' + qO.id)
  assert.ok(send[0].message!.includes('9:00 sáng 17/12'))
  // Giữ chỗ trước khi gửi: lần 1 ok, lần 2 báo đã gửi -> không gửi trùng.
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'sent'), { ok: true })
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'sent'), { ok: false, reason: 'already' })
  assert.deepEqual(await list('send'), [], 'đã gửi thì không nằm trong danh sách gửi nữa')
  assert.deepEqual(await markApprovalMessage(admin, qS.id, 'sent'), { ok: false, reason: 'not_pending' }, 'bài gói Làm hộ không gửi link cho chủ')
  assert.deepEqual(await markApprovalMessage(admin, 'q-legacy', 'sent'), { ok: false, reason: 'not_pending' }, 'bài cũ không gửi link')

  // Gửi lỗi -> quay lại danh sách.
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'send_failed'), { ok: true })
  assert.equal((await list('send')).length, 1)
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'sent'), { ok: true })

  // Nhắc: chưa đủ 3 giờ thì chưa nhắc.
  db.now = vn('2026-12-16T16:00:00').getTime()
  assert.deepEqual(await list('remind'), [])
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'reminded'), { ok: true }, 'mark không tự chặn theo giờ; danh sách mới chặn')
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'remind_failed'), { ok: true })
  db.now = vn('2026-12-16T19:00:00').getTime()
  const remind = await list('remind')
  assert.deepEqual(remind.map((i) => i.client_id), ['O'])
  assert.ok(remind[0].message!.includes('bỏ qua lượt này'))
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'reminded'), { ok: true })
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'reminded'), { ok: false, reason: 'already' }, 'chỉ nhắc 1 lần')
  assert.deepEqual(await list('remind'), [])
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'send_failed'), { ok: false, reason: 'already_reminded' })

  // 9:00 ngày 17/12: chủ chưa duyệt -> bỏ lượt, ảnh về kho; gói Làm hộ và bài cũ không bị đụng.
  db.now = vn('2026-12-17T09:00:00').getTime()
  const post = await runPrepare(deps(db), input('post'))
  assert.equal(post.skipped, 1)
  assert.deepEqual(post.items, [])
  assert.equal(qO.status, 'cancelled')
  assert.equal(qO.last_error, 'skipped_unapproved')
  assert.equal(db.photos.find((p) => p.id === qO.photo_id)!.status, 'ready', 'ảnh trở lại kho')
  assert.equal(qS.status, 'needs_review', 'gói Làm hộ không bị bỏ lượt tự động')
  assert.equal(legacyQ.status, 'needs_review', 'bài cũ (không có slot_at) không bao giờ bị bỏ lượt')
  assert.equal(db.photos.find((p) => p.id === 'L-p0')!.status, 'reserved')
  assert.deepEqual(await markApprovalMessage(admin, qO.id, 'reminded'), { ok: false, reason: 'not_pending' })
  assert.deepEqual(await list('send'), [])

  // Chạy lại lượt post: không bỏ lượt hai lần.
  assert.equal((await runPrepare(deps(db), input('post'))).skipped, 0)

  // 15:00 ngày 17/12: cơ sở O hết bị chặn -> soạn bài mới cho lượt 18/12.
  db.now = vn('2026-12-17T15:00:00').getTime()
  await runPrepare(deps(db), input('draft'))
  assert.deepEqual(statusOf(db, 'O'), ['cancelled', 'needs_review'])
  assert.equal(db.queue.filter((q) => q.client_id === 'O').at(-1)!.slot_at, vn('2026-12-18T09:00:00').toISOString())
  assert.deepEqual(statusOf(db, 'S'), ['needs_review'], 'gói Làm hộ đang chờ: không soạn trùng')

  // Duyệt trước giờ: không bị bỏ lượt, lên đúng 9:00.
  db.now = vn('2026-12-17T21:00:00').getTime()
  const qO2 = db.queue.filter((q) => q.client_id === 'O').at(-1)!
  db.approve(qO2.id)
  db.now = vn('2026-12-18T09:00:00').getTime()
  const post2 = await runPrepare(deps(db), input('post'))
  assert.equal(post2.skipped, 0)
  assert.deepEqual(post2.items.map((i) => i.queue_id), [qO2.id])

  // ---------- legacy (Make hiện tại): không đổi gì ----------
  {
    const t = new FakeDb()
    t.now = vn('2026-12-17T09:00:00').getTime()
    seed(t, 'X', { reviewMode: true, lastPostAgoMs: LONG_AGO })
    t.queue.push({ id: 'q-old', client_id: 'Z', workspace_id: 'ws-Z', photo_id: null, status: 'needs_review', approver: 'owner', slot_at: vn('2026-12-16T09:00:00').toISOString(), locked_at: t.now, created_at: t.now })
    const out = await runPrepare(deps(t), input('legacy'))
    assert.deepEqual([...new Set(t.rpcCalls.map((c) => c.fn))].sort(), ['pick_next_post', 'release_stale_autopost', 'set_post_caption'], 'legacy không gọi hàm mới')
    assert.equal(out.skipped, 0)
    const created = t.queue.find((q) => q.client_id === 'X')!
    assert.equal(created.slot_at, undefined, 'legacy không ghi slot_at -> bài không bao giờ bị bỏ lượt')
    assert.equal(created.approver, undefined)
    assert.equal(t.queue.find((q) => q.id === 'q-old')!.status, 'needs_review', 'legacy không bỏ lượt')
  }

  // ---------- /agency: danh sách lượt sáng mai ----------
  {
    const now = vn('2026-12-16T20:00:00') // lượt kế tiếp 17/12 9:00 = nhóm B
    const rows = [
      { id: 'r1', client_id: 'c1', status: 'needs_review', slot_at: vn('2026-12-17T09:00:00').toISOString() },
      { id: 'r2', client_id: 'c2', status: 'needs_review', slot_at: vn('2026-12-18T09:00:00').toISOString() },
      { id: 'r3', client_id: 'c3', status: 'needs_review', slot_at: null },
      { id: 'r4', client_id: 'c4', status: 'captioned', slot_at: vn('2026-12-17T09:00:00').toISOString() },
      { id: 'r5', client_id: 'c5', status: 'needs_review', slot_at: vn('2026-12-16T09:00:00').toISOString() },
    ]
    const s = nextRunSummary(rows, now)
    assert.equal(s.group, 'B')
    assert.equal(s.slot_at, vn('2026-12-17T09:00:00').toISOString())
    assert.deepEqual(s.pending_ids, ['r1'], 'chỉ bài của nhóm chạy sáng mai')
    assert.equal(s.approved, 1)
    // 02:00 sáng 17/12 vẫn là lượt 17/12.
    assert.deepEqual(nextRunSummary(rows, vn('2026-12-17T02:00:00')).pending_ids, ['r1'])
    // Sau 9:00 17/12 chuyển sang lượt 18/12 (nhóm C).
    const s2 = nextRunSummary(rows, vn('2026-12-17T10:00:00'))
    assert.equal(s2.group, 'C')
    assert.deepEqual(s2.pending_ids, ['r2'])

    const names = new Map([['c1', 'Spa 1']])
    const o = ownerApprovalRows(
      [
        { id: 'p1', client_id: 'c1', status: 'needs_review', slot_at: vn('2026-12-17T09:00:00').toISOString(), approval_link_sent_at: null, approval_reminded_at: null, skipped_at: null },
        { id: 'p2', client_id: 'c2', status: 'needs_review', slot_at: vn('2026-12-18T09:00:00').toISOString(), approval_link_sent_at: 'x', approval_reminded_at: null, skipped_at: null },
      ],
      [{ id: 'k1', client_id: 'c1', status: 'cancelled', slot_at: vn('2026-12-16T09:00:00').toISOString(), approval_link_sent_at: 'x', approval_reminded_at: 'y', skipped_at: 'z' }],
      names,
      now,
    )
    assert.deepEqual(o.pending.map((p) => [p.queue_id, p.client_name, p.next_run, p.link]), [['p1', 'Spa 1', true, 'not_sent'], ['p2', null, false, 'sent']])
    assert.deepEqual(o.skipped.map((p) => [p.queue_id, p.link]), [['k1', 'reminded']])
  }

  // ---------- kiểm tĩnh: route máy gửi tin có xác thực; /agency chịu được khi chưa có 044 ----------
  const route = readFileSync(join(__dirname, '..', 'app/api/autopost/approval-outbox/route.ts'), 'utf8')
  assert.match(route, /if \(!authorizedAutopost\(req\)\) return NextResponse\.json\(\{ error: 'Unauthorized' \}, \{ status: 401 \}\)/)
  const server = readFileSync(join(__dirname, '..', 'lib/agency/server.ts'), 'utf8')
  assert.match(server, /safe<any\[\]>\(admin\.from\('autopost_queue'\)\.select\('id, client_id, status, slot_at'\)/)
  const mig = readFileSync(join(__dirname, '..', 'supabase/migrations/044_autopost_approval_reminders.sql'), 'utf8')
  assert.match(mig, /AND approver = 'owner'\s+AND slot_at IS NOT NULL\s+AND slot_at <= now\(\)/)
  assert.ok(!/DROP FUNCTION/.test(mig), '044 không xoá hàm nào')

  console.log('test-autopost-reminders: OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
