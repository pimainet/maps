// slot_at phải theo nhóm của CHÍNH cơ sở, không theo nhóm trong yêu cầu soạn bài. Không mạng, không DB thật.
import assert from 'node:assert/strict'
import { ownGroup } from '../lib/autopost/prepare-run'
import { runPrepare, type PrepareInput } from '../lib/autopost/prepare-run'
import { nextSlotAt } from '../lib/autopost/approval-schedule'
import { groupForDate } from '../lib/autopost/prepare-mode'
import { FakeDb, H, deps, seed } from './autopost-fake-db'

const vn = (s: string) => new Date(s + '+07:00')
const input = (mode: PrepareInput['mode'], extra: Partial<PrepareInput> = {}): PrepareInput => ({ mode, limit: 20, clientId: null, topic: null, topicTags: [], ...extra })
const row = (db: FakeDb, c: string) => db.queue.filter((q) => q.client_id === c).at(-1)!

async function main() {
  assert.equal(ownGroup('A'), 'A')
  assert.equal(ownGroup(null), null)
  assert.equal(ownGroup(undefined), null)
  assert.equal(ownGroup('D'), null)

  // 16/12/2026 15:00 (thứ Tư). Ngày mai 17/12 là nhóm B. Lượt soạn KHÔNG lọc nhóm: soạn cho mọi cơ sở đến hạn.
  const now = vn('2026-12-16T15:00:00')
  assert.equal(groupForDate(vn('2026-12-17T09:00:00')), 'B')
  const db = new FakeDb()
  db.now = now.getTime()
  seed(db, 'A1', { group: 'A', reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  seed(db, 'B1', { group: 'B', reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  seed(db, 'C1', { group: 'C', reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  seed(db, 'U1', { reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  await runPrepare(deps(db), input('draft'))
  assert.equal(row(db, 'A1').slot_at, vn('2026-12-19T09:00:00').toISOString(), 'nhóm A: 9:00 ngày nhóm A kế tiếp (19/12)')
  assert.equal(row(db, 'B1').slot_at, vn('2026-12-17T09:00:00').toISOString(), 'nhóm B: 9:00 ngày mai')
  assert.equal(row(db, 'C1').slot_at, vn('2026-12-18T09:00:00').toISOString(), 'nhóm C: 9:00 ngày kia')
  assert.equal(row(db, 'U1').slot_at, vn('2026-12-17T09:00:00').toISOString(), 'chưa gán nhóm: 9:00 kế tiếp')

  // Lượt soạn của nhóm B (kèm cơ sở chưa gán nhóm): cơ sở chưa gán nhóm vẫn lấy 9:00 kế tiếp.
  const db2 = new FakeDb()
  db2.now = now.getTime()
  seed(db2, 'B2', { group: 'B', reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  seed(db2, 'U2', { reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  await runPrepare(deps(db2), input('draft', { group: 'B' }))
  assert.equal(row(db2, 'B2').slot_at, vn('2026-12-17T09:00:00').toISOString())
  assert.equal(row(db2, 'U2').slot_at, vn('2026-12-17T09:00:00').toISOString())

  // Lượt soạn nhóm A gọi nhầm chiều 16/12: nhóm A vẫn lấy ngày của nhóm A (19/12), không lấy ngày mai.
  const db3 = new FakeDb()
  db3.now = now.getTime()
  seed(db3, 'A3', { group: 'A', reviewMode: true, lastPostAgoMs: 10 * 24 * H })
  await runPrepare(deps(db3), input('draft', { group: 'A' }))
  assert.equal(row(db3, 'A3').slot_at, nextSlotAt(now, 'A').toISOString())
  assert.equal(row(db3, 'A3').slot_at, vn('2026-12-19T09:00:00').toISOString())

  // Hậu quả nếu sai: 9:00 17/12 không được bỏ lượt bài nhóm A chưa duyệt.
  db.now = vn('2026-12-17T09:00:00').getTime()
  await runPrepare(deps(db), input('post'))
  assert.equal(row(db, 'A1').status, 'needs_review', 'bài nhóm A chưa tới ngày nhóm: không bị bỏ lượt sớm')
  assert.equal(row(db, 'C1').status, 'needs_review')
  assert.equal(row(db, 'B1').status, 'cancelled', 'bài nhóm B chưa duyệt qua lượt của nhóm B: bỏ lượt đúng')

  console.log('test-autopost-slot-group: OK')
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
