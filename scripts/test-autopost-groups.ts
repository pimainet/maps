// Nhóm lịch cố định A/B/C (việc 2, migration 043). Không mạng, không DB thật (DB giả trong autopost-fake-db.ts).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GROUP_ANCHOR_DATE_VN, groupForDate, inGroupRun, resolveGroup } from '../lib/autopost/prepare-mode'
import { runPrepare, type PrepareInput } from '../lib/autopost/prepare-run'
import { D, FakeDb, H, deps, seed } from './autopost-fake-db'

const vn = (s: string) => new Date(s + '+07:00')
const input = (mode: PrepareInput['mode'], extra: Partial<PrepareInput> = {}): PrepareInput => ({ mode, limit: 20, clientId: null, topic: null, topicTags: [], ...extra })
const statusOf = (db: FakeDb, client: string) => db.queue.filter((q) => q.client_id === client).map((q) => q.status)
const clientOf = (db: FakeDb, queueId: string) => db.queue.find((q) => q.id === queueId)!.client_id
const LONG_AGO = 10 * D

async function main() {
  // ---------- lịch nhóm theo giờ Việt Nam ----------
  assert.equal(GROUP_ANCHOR_DATE_VN, '2026-12-16')
  assert.equal(groupForDate(vn('2026-12-16T09:00:00')), 'A')
  assert.equal(groupForDate(vn('2026-12-17T09:00:00')), 'B')
  assert.equal(groupForDate(vn('2026-12-18T09:00:00')), 'C')
  assert.equal(groupForDate(vn('2026-12-19T09:00:00')), 'A')
  assert.equal(groupForDate(vn('2026-12-15T09:00:00')), 'C', 'trước mốc vẫn xoay vòng đúng')
  assert.equal(groupForDate(vn('2027-01-01T09:00:00')), 'B', '16 ngày sau mốc: 16 chia 3 dư 1 -> nhóm B')
  assert.equal(groupForDate(vn('2026-12-16T23:59:00')), 'A', 'đổi ngày theo giờ Việt Nam, không theo UTC')
  assert.equal(groupForDate(vn('2026-12-17T00:01:00')), 'B')
  assert.equal(resolveGroup(undefined, 'legacy').ok && (resolveGroup(undefined, 'legacy') as any).group, null)
  assert.deepEqual(resolveGroup('a', 'post'), { ok: true, group: 'A' })
  assert.deepEqual(resolveGroup('auto', 'draft', vn('2026-12-16T15:00:00')), { ok: true, group: 'B' }, 'draft chiều 16/12 soạn cho nhóm của 17/12')
  assert.deepEqual(resolveGroup('auto', 'post', vn('2026-12-17T09:00:00')), { ok: true, group: 'B' }, 'post 9:00 17/12 đăng nhóm của 17/12')
  assert.deepEqual(resolveGroup('auto', 'legacy', vn('2026-12-18T09:00:00')), { ok: true, group: 'C' })
  assert.equal(resolveGroup('D', 'post').ok, false)
  assert.equal(resolveGroup(1, 'post').ok, false)
  assert.equal(inGroupRun('A', null, true), true)
  assert.equal(inGroupRun('B', 'A', true), false)
  assert.equal(inGroupRun(null, 'A', true), true)
  assert.equal(inGroupRun(null, 'A', false), false)

  // ---------- mỗi nhóm chỉ soạn chiều hôm trước và chỉ đăng đúng ngày ----------
  // Ngày 0 = ngày nhóm A. "now" tính theo ms tương đối: ngày k lúc 0:00 = (500 + k) * D.
  // Giờ Việt Nam thật: ngày 0 = 19/12/2026 (ngày nhóm A theo lịch). at(ngày, giờ VN).
  const at = (day: number, hour: number) => Date.UTC(2026, 11, 19 + day, hour) - 7 * H
  const db = new FakeDb()
  db.now = at(-1, 15)
  seed(db, 'A1', { group: 'A', reviewMode: true, lastPostAgoMs: LONG_AGO })
  seed(db, 'B1', { group: 'B', reviewMode: false, lastPostAgoMs: LONG_AGO })
  seed(db, 'C1', { group: 'C', dfy: true, reviewMode: true, lastPostAgoMs: LONG_AGO }) // gói Làm hộ
  seed(db, 'U', { reviewMode: true, lastPostAgoMs: LONG_AGO }) // chưa gán nhóm

  // 15:00 ngày -1: draft cho nhóm A.
  const dA = await runPrepare(deps(db), input('draft', { group: 'A' }))
  assert.deepEqual(dA.items, [])
  assert.deepEqual(statusOf(db, 'A1'), ['needs_review'])
  assert.deepEqual(statusOf(db, 'B1'), [], 'nhóm B không soạn vào chiều trước ngày nhóm A')
  assert.deepEqual(statusOf(db, 'C1'), [])
  assert.deepEqual(statusOf(db, 'U'), ['needs_review'], 'cơ sở chưa gán nhóm vẫn chạy như cũ')
  const pickA = db.rpcCalls.filter((c) => c.fn === 'pick_next_post').at(-1)!.args
  assert.equal(pickA.p_group, 'A')
  assert.equal(pickA.p_include_ungrouped, true)

  // Chạy lại draft nhóm A: không soạn trùng.
  await runPrepare(deps(db), input('draft', { group: 'A' }))
  assert.equal(db.queue.length, 2)

  db.now = at(-1, 20)
  db.approve(db.queue.find((q) => q.client_id === 'A1')!.id)

  // 9:00 ngày 0: post nhóm A.
  db.now = at(0, 9)
  const pA = await runPrepare(deps(db), input('post', { group: 'A' }))
  assert.deepEqual(pA.items.map((i) => clientOf(db, i.queue_id)), ['A1'])
  for (const i of pA.items) db.reportPosted(i.queue_id)

  // 15:00 ngày 0: draft nhóm B -> B1 (không cần duyệt -> captioned, nhưng KHÔNG giao cho Make lúc này).
  db.now = at(0, 15)
  const dB = await runPrepare(deps(db), input('draft', { group: 'B' }))
  assert.deepEqual(dB.items, [])
  assert.deepEqual(statusOf(db, 'B1'), ['captioned'])
  assert.deepEqual(statusOf(db, 'A1'), ['posted'], 'A1 vừa đăng, không soạn lại')
  // U (gói chủ tự duyệt, chưa gán nhóm) không được duyệt trước lượt 9:00 ngày 0 -> bỏ lượt (việc 3), cơ sở hết bị chặn
  // nên lượt soạn chiều nay tạo bài mới cho lượt sáng mai.
  assert.deepEqual(statusOf(db, 'U'), ['cancelled', 'needs_review'])
  assert.equal(db.queue.filter((q) => q.client_id === 'U' && q.status === 'needs_review').length, 1, 'không soạn trùng')

  // Giả sử ai đó gọi post nhóm A lúc chiều (sai ngày cho B1): B1 không được giao.
  const wrongDay = await runPrepare(deps(db), input('post', { group: 'A' }))
  assert.deepEqual(wrongDay.items, [], 'bài đã sẵn sàng của nhóm B không lên vào lượt nhóm A')
  assert.deepEqual(statusOf(db, 'B1'), ['captioned'])

  db.now = at(0, 20)
  db.approve(db.queue.find((q) => q.client_id === 'U' && q.status === 'needs_review')!.id)

  // 9:00 ngày 1: post nhóm B (kèm cơ sở chưa gán nhóm).
  db.now = at(1, 9)
  const pB = await runPrepare(deps(db), input('post', { group: 'B' }))
  assert.deepEqual(pB.items.map((i) => clientOf(db, i.queue_id)).sort(), ['B1', 'U'])
  for (const i of pB.items) db.reportPosted(i.queue_id)

  // 15:00 ngày 1: draft nhóm C -> C1 chờ duyệt.
  db.now = at(1, 15)
  await runPrepare(deps(db), input('draft', { group: 'C' }))
  assert.deepEqual(statusOf(db, 'C1'), ['needs_review'])

  // 9:00 ngày 2: post nhóm C — C1 chưa duyệt -> không đăng.
  db.now = at(2, 9)
  const pC = await runPrepare(deps(db), input('post', { group: 'C' }))
  assert.deepEqual(pC.items, [])
  assert.deepEqual(statusOf(db, 'C1'), ['needs_review'])

  // ---------- duyệt trễ (gói Làm hộ): chờ ngày nhóm kế tiếp ----------
  // Bài gói Làm hộ không bị bỏ lượt tự động (việc 3 chỉ bỏ lượt bài gói chủ tự duyệt).
  db.now = at(2, 11)
  db.approve(db.queue.find((q) => q.client_id === 'C1')!.id)

  db.now = at(3, 9) // ngày nhóm A
  const p3 = await runPrepare(deps(db), input('post', { group: 'A' }))
  assert.deepEqual(p3.items.map((i) => clientOf(db, i.queue_id)), [], 'C1 duyệt trễ không lên vào ngày nhóm A')
  for (const i of p3.items) db.reportPosted(i.queue_id)
  assert.deepEqual(statusOf(db, 'C1'), ['captioned'])

  db.now = at(4, 9) // ngày nhóm B
  const p4 = await runPrepare(deps(db), input('post', { group: 'B' }))
  assert.ok(!p4.items.some((i) => clientOf(db, i.queue_id) === 'C1'), 'C1 không lên vào ngày nhóm B')
  assert.deepEqual(statusOf(db, 'C1'), ['captioned'], 'bài duyệt trễ vẫn còn (không bị huỷ sau 36 giờ)')

  db.now = at(4, 15) // draft cho nhóm C: C1 đã có bài chờ -> không soạn bài thứ hai
  await runPrepare(deps(db), input('draft', { group: 'C' }))
  assert.deepEqual(statusOf(db, 'C1'), ['captioned'])

  db.now = at(5, 9) // ngày nhóm C kế tiếp: 70 giờ sau khi duyệt
  const p5 = await runPrepare(deps(db), input('post', { group: 'C' }))
  assert.deepEqual(p5.items.map((i) => clientOf(db, i.queue_id)), ['C1'], 'bài duyệt trễ lên đúng ngày nhóm C kế tiếp')

  // ---------- hạn 96 giờ cho cơ sở có nhóm, 36 giờ cho cơ sở chưa gán nhóm ----------
  {
    const s = new FakeDb()
    s.now = at(10, 15)
    seed(s, 'G', { group: 'A', reviewMode: true, lastPostAgoMs: LONG_AGO })
    seed(s, 'N', { reviewMode: true, lastPostAgoMs: LONG_AGO })
    await runPrepare(deps(s), input('draft'))
    for (const q of s.queue) s.approve(q.id)
    s.now += 40 * H
    await runPrepare(deps(s), input('post', { group: 'B' }))
    assert.deepEqual(statusOf(s, 'G'), ['captioned'], '40 giờ: cơ sở có nhóm vẫn giữ')
    s.now += 57 * H // 97 giờ
    await runPrepare(deps(s), input('post', { group: 'B' }))
    assert.deepEqual(statusOf(s, 'G'), ['cancelled'], 'quá 96 giờ (lỡ 2 ngày nhóm) thì huỷ, ảnh về kho')
  }
  {
    const s = new FakeDb()
    s.now = at(20, 15)
    seed(s, 'N', { reviewMode: true, lastPostAgoMs: LONG_AGO })
    await runPrepare(deps(s), input('draft'))
    s.approve(s.queue[0].id)
    s.now += 37 * H
    await runPrepare(deps(s), input('post', { group: 'B' }))
    assert.deepEqual(statusOf(s, 'N'), ['cancelled'], 'chưa gán nhóm: giữ luật 36 giờ như cũ')
  }

  // ---------- include_ungrouped = false: chỉ đúng nhóm ----------
  {
    const s = new FakeDb()
    s.now = at(30, 15)
    seed(s, 'A2', { group: 'A', reviewMode: false, lastPostAgoMs: LONG_AGO })
    seed(s, 'U2', { reviewMode: false, lastPostAgoMs: LONG_AGO })
    await runPrepare(deps(s), input('draft', { group: 'A', includeUngrouped: false }))
    assert.deepEqual(statusOf(s, 'A2'), ['captioned'])
    assert.deepEqual(statusOf(s, 'U2'), [])
  }

  // ---------- legacy không có nhóm: y hệt trước (bỏ qua nhóm) ----------
  {
    const s = new FakeDb()
    s.now = at(40, 9)
    seed(s, 'A3', { group: 'A', reviewMode: false, lastPostAgoMs: LONG_AGO })
    seed(s, 'B3', { group: 'B', reviewMode: false, lastPostAgoMs: LONG_AGO })
    seed(s, 'U3', { reviewMode: false, lastPostAgoMs: LONG_AGO })
    const out = await runPrepare(deps(s), input('legacy'))
    assert.deepEqual(out.items.map((i) => clientOf(s, i.queue_id)).sort(), ['A3', 'B3', 'U3'])
    const pick = s.rpcCalls.find((c) => c.fn === 'pick_next_post')!.args
    assert.deepEqual(Object.keys(pick).sort(), ['p_client_id', 'p_limit', 'p_topic', 'p_topic_tags'], 'lời gọi cũ giữ đúng 4 tham số')
    assert.ok(!s.rpcCalls.some((c) => c.fn !== 'pick_next_post' && c.fn !== 'release_stale_autopost' && c.fn !== 'set_post_caption'))
  }
  // legacy có nhóm: tạo + đăng chỉ nhóm đó (và cơ sở chưa gán nhóm).
  {
    const s = new FakeDb()
    s.now = at(50, 9)
    seed(s, 'A4', { group: 'A', reviewMode: false, lastPostAgoMs: LONG_AGO })
    seed(s, 'B4', { group: 'B', reviewMode: false, lastPostAgoMs: LONG_AGO })
    seed(s, 'U4', { reviewMode: false, lastPostAgoMs: LONG_AGO })
    const out = await runPrepare(deps(s), input('legacy', { group: 'A' }))
    assert.deepEqual(out.items.map((i) => clientOf(s, i.queue_id)).sort(), ['A4', 'U4'])
    assert.deepEqual(statusOf(s, 'B4'), [])
  }

  // ---------- route + migration ----------
  const route = readFileSync(join(__dirname, '..', 'app/api/autopost/prepare/route.ts'), 'utf8')
  assert.match(route, /resolveGroup\(body\?\.group, mode\)/)
  assert.match(route, /if \(mode === 'legacy'\) return NextResponse\.json\(\{ items: out\.items \}\)/)
  const mig = readFileSync(join(__dirname, '..', 'supabase/migrations/043_autopost_groups.sql'), 'utf8')
  assert.match(mig, /ADD COLUMN IF NOT EXISTS autopost_group text;/)
  assert.match(mig, /GRANT EXECUTE ON FUNCTION public\.pick_next_post\(uuid, int, text, text\[\], int, int, numeric, int, text, boolean\) TO service_role/)
  assert.match(mig, /interval '96 hours' ELSE interval '36 hours'/)

  console.log('test-autopost-groups: OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
