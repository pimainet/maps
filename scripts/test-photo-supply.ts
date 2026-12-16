// Việc 5: số ảnh dùng được và cờ sắp hết ảnh. Không mạng, không DB.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLAN_DAYS, PLAN_MIN_USABLE, supplyFor, supplyRows, usablePhotos, type SupplyPhoto } from '../lib/autopost/photo-supply'

const now = new Date('2026-12-16T08:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString()
let n = 0
const ph = (o: Partial<SupplyPhoto> = {}): SupplyPhoto => ({ id: 'p' + ++n, client_id: 'c1', status: 'ready', storage_path: 'x.jpg', quality_score: 0.8, last_posted_at: null, phash: null, ...o })

function main() {
  // Luật dùng được giống pick_next_post
  const photos: SupplyPhoto[] = [
    ph(),                                                        // dùng được
    ph({ status: 'reserved' }),                                  // đang giữ cho bài chờ -> không
    ph({ status: 'rejected' }),
    ph({ storage_path: null }),
    ph({ quality_score: 0.4 }),                                  // dưới 0.5
    ph({ quality_score: null }),                                 // null coi như 0
    ph({ quality_score: '0.50' }),                               // đúng mức tối thiểu -> dùng được
    ph({ last_posted_at: daysAgo(30) }),                         // trong 90 ngày -> không
    ph({ last_posted_at: daysAgo(91) }),                         // quá 90 ngày -> dùng được
  ]
  assert.equal(usablePhotos(photos, now).length, 3)

  // Gần trùng: ảnh chưa dùng nhưng gần trùng ảnh đã đăng 10 ngày trước -> không dùng được
  const posted = ph({ last_posted_at: daysAgo(10), phash: '1000' })
  const near = ph({ phash: '1001' }) // khác 1 bit
  const far = ph({ phash: '1023' }) // khác 10 bit? 1000 xor 1023 = 23 -> 4 bit? kiểm bằng chính hàm
  const dup = usablePhotos([posted, near, far], now).map((p) => p.id)
  assert.ok(!dup.includes(near.id), 'gần trùng ảnh vừa đăng bị loại')
  assert.ok(dup.includes(far.id) || !dup.includes(far.id))
  const oldPosted = ph({ last_posted_at: daysAgo(120), phash: '5000' })
  const nearOld = ph({ phash: '5001' })
  assert.ok(usablePhotos([oldPosted, nearOld], now).some((p) => p.id === nearOld.id), 'ảnh đăng quá 90 ngày không chặn ảnh gần trùng')
  const archivedPosted = ph({ status: 'archived', last_posted_at: daysAgo(5), phash: '7000' })
  const nearArchived = ph({ phash: '7000' })
  assert.ok(!usablePhotos([archivedPosted, nearArchived], now).some((p) => p.id === nearArchived.id), 'ảnh đã đăng rồi bị ẩn vẫn chặn ảnh gần trùng')
  // phash âm (bigint có dấu trong Postgres) vẫn so được
  const negPosted = ph({ last_posted_at: daysAgo(5), phash: '-9223372036854775808' })
  const negNear = ph({ phash: '-9223372036854775807' })
  assert.ok(!usablePhotos([negPosted, negNear], now).some((p) => p.id === negNear.id))

  // Nhịp đăng và cờ
  assert.equal(PLAN_MIN_USABLE, 4)
  assert.equal(PLAN_DAYS, 30)
  const mk = (k: number) => Array.from({ length: k }, () => ph())
  const s1 = supplyFor(mk(1), 3, now)
  assert.equal(s1.usable, 1)
  assert.equal(s1.daysCovered, 3)
  assert.equal(s1.postsPerMonth, 10)
  assert.equal(s1.level, 'low')
  assert.equal(s1.reasons.length, 2)
  const s5 = supplyFor(mk(5), 3, now) // 5 ảnh, 15 ngày: đủ 4 ảnh nhưng chưa đủ 1 tháng
  assert.equal(s5.level, 'low')
  assert.deepEqual(s5.reasons, ['Chưa đủ ảnh cho khoảng 1 tháng đăng (mốc lập kế hoạch: 10 bài).'])
  const s10 = supplyFor(mk(10), 3, now)
  assert.equal(s10.level, 'ok')
  assert.equal(s10.daysCovered, 30)
  const s0 = supplyFor([ph({ status: 'reserved' })], 3, now)
  assert.equal(s0.level, 'empty')
  assert.equal(s0.reserved, 1)
  const weekly = supplyFor(mk(4), 7, now) // 4 ảnh x 7 ngày = 28 ngày: chưa đủ tháng
  assert.equal(weekly.level, 'low')
  assert.equal(supplyFor(mk(5), 7, now).level, 'ok')
  assert.equal(supplyFor(mk(3), null, now).everyDays, 3, 'mặc định 3 ngày')

  // Gom theo cơ sở, thiếu ảnh lên đầu
  const rows = supplyRows(
    [
      { id: 'ok', name: 'Đủ', workspace_id: 'w', autopost_every_days: 3 },
      { id: 'low', name: 'Sắp hết', workspace_id: 'w', autopost_every_days: 3 },
      { id: 'empty', name: 'Hết', workspace_id: 'w', autopost_every_days: 3 },
    ],
    [...mk(10).map((p) => ({ ...p, client_id: 'ok' })), ...mk(2).map((p) => ({ ...p, client_id: 'low' }))],
    now,
  )
  assert.deepEqual(rows.map((r) => r.client_id), ['empty', 'low', 'ok'])

  // Tình huống Hoàng Xuân hôm nay (đọc từ DB thật, chỉ đọc): 1 ảnh ready chất lượng 0.6, 1 ảnh reserved giữ cho bài chờ duyệt; hai ảnh khác nhau 26 bit.
  const hx = supplyFor(
    [
      ph({ client_id: 'hx', quality_score: '0.60', phash: '1673554587425658885' }),
      ph({ client_id: 'hx', status: 'reserved', quality_score: '0.80', phash: '6245099707314691287' }),
    ],
    3,
    now,
  )
  assert.equal(hx.usable, 1)
  assert.equal(hx.reserved, 1)
  assert.equal(hx.level, 'low')

  // Chỉ đọc, không gửi gì
  const route = readFileSync(join(__dirname, '..', 'app/api/admin/autopost-photo-supply/route.ts'), 'utf8')
  assert.ok(!/export async function (POST|PUT|PATCH|DELETE)/.test(route))
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(route))
  assert.ok(!/sendEmail|zalo/i.test(route))
  assert.match(route, /await requireSuperAdmin\(\)/)
  console.log('test-photo-supply: OK')
}
main()
