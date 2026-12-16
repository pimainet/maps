// Soạn bài trước một ngày (migration 042 + prepare mode draft/post). Không mạng, không DB thật:
// dùng DB giả trong bộ nhớ mô phỏng đúng luật của pick_next_post / set_post_caption / release_stale_autopost (025, 032, 042).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DRAFT_DUE_AHEAD_HOURS_DEFAULT,
  DRAFT_DUE_AHEAD_HOURS_MAX,
  clampDueAheadHours,
  modePlan,
  needsHumanReview,
  parsePrepareMode,
} from '../lib/autopost/prepare-mode'
import { runPrepare, type PrepareInput } from '../lib/autopost/prepare-run'
import { D, FakeDb, H, deps, seed } from './autopost-fake-db'

const input = (mode: PrepareInput['mode'], extra: Partial<PrepareInput> = {}): PrepareInput => ({ mode, limit: 20, clientId: null, topic: null, topicTags: [], ...extra })
const statusOf = (db: FakeDb, client: string) => db.queue.filter((q) => q.client_id === client).map((q) => q.status)

async function main() {
  // ---------- helper thuần ----------
  assert.deepEqual(parsePrepareMode(undefined), { ok: true, mode: 'legacy' })
  assert.deepEqual(parsePrepareMode(''), { ok: true, mode: 'legacy' })
  assert.deepEqual(parsePrepareMode('draft'), { ok: true, mode: 'draft' })
  assert.deepEqual(parsePrepareMode('post'), { ok: true, mode: 'post' })
  assert.equal(parsePrepareMode('Draft').ok, false, 'chế độ lạ phải bị từ chối, không rơi về legacy')
  assert.equal(parsePrepareMode(1).ok, false)
  assert.deepEqual(modePlan('legacy'), { createDrafts: true, handToMake: true })
  assert.deepEqual(modePlan('draft'), { createDrafts: true, handToMake: false })
  assert.deepEqual(modePlan('post'), { createDrafts: false, handToMake: true })
  assert.equal(clampDueAheadHours(undefined), DRAFT_DUE_AHEAD_HOURS_DEFAULT)
  assert.equal(clampDueAheadHours('abc'), DRAFT_DUE_AHEAD_HOURS_DEFAULT)
  assert.equal(clampDueAheadHours(-5), 0)
  assert.equal(clampDueAheadHours(999), DRAFT_DUE_AHEAD_HOURS_MAX)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: true, voiceOk: true }), true, 'gói Làm hộ luôn chờ nhân viên')
  assert.equal(needsHumanReview({ reviewMode: true, staffReview: false, voiceOk: true }), true)
  assert.equal(needsHumanReview({ reviewMode: null, staffReview: false, voiceOk: true }), true)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: false, voiceOk: false }), true)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: false, voiceOk: true }), false)

  // ---------- luồng mới: 15:00 hôm trước soạn, tối duyệt, 9:00 đăng ----------
  // Mốc: "now" = 15:00 ngày D-1. Lần đăng trước của A, B, C lúc 09:01 ngày D-3 (đến hạn 09:01 ngày D).
  const db = new FakeDb()
  db.now = 100 * D
  const lastPost = 2 * D + 6 * H - 60_000 // 15:00 D-1 trừ 09:01 D-3
  seed(db, 'A', { reviewMode: true, lastPostAgoMs: lastPost }) // gói chủ tự duyệt
  seed(db, 'B', { dfy: true, reviewMode: false, lastPostAgoMs: lastPost }) // gói Làm hộ (dù tắt duyệt tay)
  seed(db, 'C', { reviewMode: false, lastPostAgoMs: lastPost }) // không cần duyệt
  seed(db, 'E', { reviewMode: true, lastPostAgoMs: 1 * D }) // mới đăng hôm qua: chưa đến hạn ngày D

  // Lời gọi cũ lúc 15:00 KHÔNG thấy A/B/C (chưa đủ 3 ngày) -> đó là lý do bài cũ bị trễ.
  {
    const legacyDb = new FakeDb()
    legacyDb.now = db.now
    seed(legacyDb, 'A', { lastPostAgoMs: lastPost })
    const out = await runPrepare(deps(legacyDb), input('legacy'))
    assert.equal(legacyDb.queue.length, 0, 'không có lookahead thì chưa soạn được trước')
    assert.deepEqual(out.items, [])
    const pickCall = legacyDb.rpcCalls.find((c) => c.fn === 'pick_next_post')!
    assert.ok(!('p_due_ahead_hours' in pickCall.args), 'legacy giữ đúng lời gọi cũ (chạy được khi chưa có migration 042)')
  }

  const draft1 = await runPrepare(deps(db), input('draft'))
  assert.deepEqual(draft1.items, [], 'draft không bao giờ giao bài cho Make')
  assert.equal(db.rpcCalls.find((c) => c.fn === 'pick_next_post')!.args.p_due_ahead_hours, 24)
  assert.deepEqual(statusOf(db, 'A'), ['needs_review'], 'bài của A được soạn từ chiều hôm trước')
  assert.deepEqual(statusOf(db, 'B'), ['needs_review'], 'gói Làm hộ: bài chờ nhân viên duyệt trên /agency')
  assert.deepEqual(statusOf(db, 'C'), ['captioned'], 'không cần duyệt: sẵn sàng nhưng chưa giao cho Make')
  assert.deepEqual(statusOf(db, 'E'), [], 'cơ sở chưa đến hạn ngày mai thì không soạn')
  assert.ok(!db.queue.some((q) => q.status === 'posting'), 'draft không khoá bài nào sang posting')
  assert.deepEqual(draft1.drafted.map((d) => d.client_id + ':' + d.status).sort(), ['A:needs_review', 'B:needs_review', 'C:captioned'])

  // Chạy lại draft (Make chạy 2 lần / chạy lại) -> không tạo bài thứ hai cho cơ sở đang có bài chờ.
  db.now += H
  const draft2 = await runPrepare(deps(db), input('draft'))
  assert.deepEqual(draft2.drafted, [])
  assert.equal(db.queue.length, 3, 'mỗi cơ sở chỉ một bài đang chạy')

  // 20:00: chủ A duyệt qua link. B (Làm hộ) chưa được nhân viên duyệt.
  db.now = 100 * D + 5 * H
  const qA = db.queue.find((q) => q.client_id === 'A')!
  db.approve(qA.id)

  // 09:00 ngày D: lượt post.
  db.now = 100 * D + 18 * H
  const callsBefore = db.rpcCalls.length
  const post = await runPrepare(deps(db), input('post'))
  assert.ok(!db.rpcCalls.slice(callsBefore).some((c) => c.fn === 'pick_next_post'), 'post không tạo bài mới')
  const postedClients = post.items.map((i) => db.queue.find((q) => q.id === i.queue_id)!.client_id).sort()
  assert.deepEqual(postedClients, ['A', 'C'], 'bài duyệt tối hôm trước (A) và bài không cần duyệt (C) lên đúng sáng nay')
  assert.deepEqual(statusOf(db, 'A'), ['posting'])
  assert.deepEqual(statusOf(db, 'B'), ['needs_review'], 'bài chưa duyệt không được đăng và không bị huỷ')
  assert.ok(post.items.every((i) => i.photo_url.startsWith('https://signed/') && i.location_resource.startsWith('accounts/')))

  // Chạy lại post (Make retry) -> không giao trùng.
  const postAgain = await runPrepare(deps(db), input('post'))
  assert.deepEqual(postAgain.items, [])

  // Make báo đã đăng -> đúng 3 ngày sau lượt draft lại bắt được A.
  for (const i of post.items) db.reportPosted(i.queue_id)
  db.now = 100 * D + 2 * D // 15:00 ngày D+1: A chưa đến hạn (D+3)
  await runPrepare(deps(db), input('draft'))
  assert.deepEqual(statusOf(db, 'A'), ['posted'])
  db.now = 100 * D + 3 * D // 15:00 ngày D+2: đến hạn 09:0x ngày D+3 -> soạn
  await runPrepare(deps(db), input('draft'))
  assert.deepEqual(statusOf(db, 'A'), ['posted', 'needs_review'], 'nhịp 3 ngày giữ đúng ngày')

  // ---------- luật 36 giờ ----------
  {
    const t = new FakeDb()
    t.now = 200 * D // 15:00 D-1
    seed(t, 'A', { lastPostAgoMs: lastPost })
    await runPrepare(deps(t), input('draft'))
    t.approve(t.queue[0].id) // duyệt ngay 15:00 (sớm nhất có thể)
    t.now += 18 * H // 09:00 D
    const out = await runPrepare(deps(t), input('post'))
    assert.equal(out.items.length, 1, 'bài duyệt ngay khi soạn (18 giờ trước) vẫn còn hạn lúc 9:00')
  }
  {
    // Nhắc rủi ro đã biết (chưa sửa trong việc 1): lỡ hẳn một lượt 9:00 thì bài đã duyệt quá 36 giờ bị huỷ.
    const t = new FakeDb()
    t.now = 300 * D
    seed(t, 'A', { lastPostAgoMs: lastPost })
    await runPrepare(deps(t), input('draft'))
    t.now += 5 * H
    t.approve(t.queue[0].id)
    t.now += 13 * H + 24 * H // 09:00 D+1 (lượt 9:00 ngày D bị lỡ)
    const out = await runPrepare(deps(t), input('post'))
    assert.equal(out.items.length, 0)
    assert.equal(t.queue[0].status, 'cancelled')
  }

  // ---------- legacy vẫn như cũ ----------
  {
    const t = new FakeDb()
    t.now = 400 * D
    seed(t, 'A', { reviewMode: true, lastPostAgoMs: 4 * D })
    seed(t, 'C', { reviewMode: false, lastPostAgoMs: 4 * D })
    seed(t, 'B', { dfy: true, reviewMode: false, lastPostAgoMs: 4 * D })
    const out = await runPrepare(deps(t), input('legacy'))
    assert.deepEqual(out.items.map((i) => t.queue.find((q) => q.id === i.queue_id)!.client_id), ['C'], 'legacy: bài không cần duyệt đi luôn')
    assert.deepEqual(statusOf(t, 'A'), ['needs_review'])
    assert.deepEqual(statusOf(t, 'B'), ['needs_review'])
  }

  // ---------- route: giữ dạng trả về cũ cho legacy, từ chối mode lạ ----------
  const route = readFileSync(join(__dirname, '..', 'app/api/autopost/prepare/route.ts'), 'utf8')
  assert.match(route, /if \(mode === 'legacy'\) return NextResponse\.json\(\{ items: out\.items \}\)/)
  assert.match(route, /if \(!parsed\.ok\) return NextResponse\.json\(\{ error: parsed\.error \}, \{ status: 400 \}\)/)
  const mig = readFileSync(join(__dirname, '..', 'supabase/migrations/042_autopost_draft_ahead.sql'), 'utf8')
  assert.match(mig, /DROP FUNCTION IF EXISTS public\.pick_next_post\(uuid, int, text, text\[\], int, int, numeric\);/)
  assert.match(mig, /p_due_ahead_hours int DEFAULT 0/)
  assert.match(mig, /GRANT EXECUTE ON FUNCTION public\.pick_next_post\(uuid, int, text, text\[\], int, int, numeric, int\) TO service_role/)

  console.log('test-autopost-day-before: OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
