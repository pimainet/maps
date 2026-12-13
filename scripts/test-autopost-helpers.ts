import assert from 'node:assert/strict'
import {
  CAPTION_SIMILARITY_THRESHOLD,
  assertCaptionSafe,
  hasPhoneNumber,
  isCaptionTooSimilar,
  normalizeCaption,
  trigramSimilarity,
} from '../lib/autopost/caption'
import { hammingDistance, phashFromGray32, signed64 } from '../lib/autopost/phash'

// --- caption ---
assert.equal(
  normalizeCaption('Hải sản TƯƠI sống mỗi ngày tại Sầm Sơn! #samson 🦐'),
  'hai san tuoi song moi ngay tai sam son',
)
assert.equal(normalizeCaption(null), '')
assert.ok(hasPhoneNumber('Gọi ngay 0912 345 678 để đặt bàn'))
assert.ok(hasPhoneNumber('Liên hệ +84 912345678'))
assert.ok(!hasPhoneNumber('Ghé thăm chúng tôi trên đường Hồ Xuân Hương nhé.'))
assert.equal(assertCaptionSafe('quá ngắn').ok, false)
assert.equal(assertCaptionSafe('Gọi 0912345678 '.repeat(10) + 'đủ dài để vượt bốn mươi ký tự.').ok, false)
assert.equal(
  assertCaptionSafe(
    'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Ghé quán để giữ bàn cho gia đình bạn tối nay!',
  ).ok,
  true,
)

const similar = trigramSimilarity(
  'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Gọi ngay để giữ bàn cho gia đình bạn tối nay!',
  'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Gọi ngay giữ bàn cho gia đình tối nay!',
)
assert.ok(similar >= CAPTION_SIMILARITY_THRESHOLD, `expected similar captions, got ${similar}`)
assert.ok(
  isCaptionTooSimilar(
    'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Gọi ngay để giữ bàn cho gia đình bạn tối nay!',
    'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Gọi ngay giữ bàn cho gia đình tối nay!',
  ),
)
const different = trigramSimilarity(
  'Hải sản tươi sống mỗi ngày tại Sầm Sơn, không gian rộng thoáng mát nhìn ra biển. Gọi ngay để giữ bàn cho gia đình bạn tối nay!',
  'Mặt tiền mới sơn lại của nhà hàng, có chỗ đỗ ô tô rộng ngay trước cửa. Ghé thăm chúng tôi trên đường Hồ Xuân Hương nhé.',
)
assert.ok(different < CAPTION_SIMILARITY_THRESHOLD, `expected different captions, got ${different}`)

// --- pHash ---
const a = new Uint8Array(32 * 32)
const b = new Uint8Array(32 * 32)
for (let i = 0; i < a.length; i++) {
  const x = i % 32
  const y = Math.floor(i / 32)
  a[i] = (x * 7 + y * 13) % 256
  b[i] = a[i]
}
const ha = phashFromGray32(a)
const hb = phashFromGray32(b)
assert.equal(ha, hb)
assert.equal(hammingDistance(ha, hb), 0)
b[100] = (b[100] + 80) % 256
b[200] = (b[200] + 40) % 256
const hc = phashFromGray32(b)
const d1 = hammingDistance(ha, hc)
assert.ok(d1 < 16, `small pixel change should stay near, got ${d1}`)

const far = new Uint8Array(32 * 32)
for (let i = 0; i < far.length; i++) far[i] = 255 - a[i]
const hf = phashFromGray32(far)
assert.ok(hammingDistance(ha, hf) > 16, 'inverted image should be far')

assert.equal(signed64(BigInt(1) << BigInt(63)) < BigInt(0), true)
assert.equal(hammingDistance(BigInt(0), BigInt(7)), 3)

console.log('test-autopost-helpers: OK')

// --- hàng đợi: khoá captioned -> posting, tránh đăng trùng ---
import { claimForPosting, shouldApplyResult } from '../lib/autopost/queue'

type Row = { id: string; status: string; locked_at: string | null }
function fakeQueue(rows: Row[]) {
  const calls: Array<{ patch: any; filters: Record<string, unknown> }> = []
  const admin = {
    from(table: string) {
      assert.equal(table, 'autopost_queue')
      let patch: any = null
      const filters: Record<string, unknown> = {}
      const q: any = {
        update(p: any) { patch = p; return q },
        eq(col: string, val: unknown) { filters[col] = val; return q },
        select() {
          calls.push({ patch, filters })
          // Mô phỏng UPDATE ... WHERE id = $1 AND status = 'captioned' RETURNING id (nguyên tử).
          const hit = rows.filter((r) => r.id === filters.id && r.status === filters.status)
          for (const r of hit) Object.assign(r, patch)
          return Promise.resolve({ data: hit.map((r) => ({ id: r.id })), error: null })
        },
      }
      return q
    },
  }
  return { admin, calls }
}

async function testQueueClaim() {
  const rows: Row[] = [
    { id: 'q-captioned', status: 'captioned', locked_at: null },
    { id: 'q-posting', status: 'posting', locked_at: null },
    { id: 'q-review', status: 'needs_review', locked_at: null },
  ]
  const { admin, calls } = fakeQueue(rows)

  // Lần chạy 1: nhận được bài captioned và chuyển sang posting, đặt lại locked_at.
  assert.equal(await claimForPosting(admin, 'q-captioned'), true)
  assert.equal(rows[0].status, 'posting')
  assert.ok(rows[0].locked_at && !Number.isNaN(Date.parse(rows[0].locked_at)))
  assert.deepEqual(calls[0].filters, { id: 'q-captioned', status: 'captioned' })
  assert.equal(calls[0].patch.status, 'posting')

  // Lần chạy 2 (Make chạy lại trong 36h): bài đã posting nên không nhận lại -> không đăng trùng.
  assert.equal(await claimForPosting(admin, 'q-captioned'), false)
  // Bài đang chạy dở hoặc đang chờ duyệt tay không bao giờ bị nhận.
  assert.equal(await claimForPosting(admin, 'q-posting'), false)
  assert.equal(await claimForPosting(admin, 'q-review'), false)
  assert.equal(rows[2].status, 'needs_review')

  // Lỗi từ DB phải nổi lên, không im lặng coi là đã nhận.
  const broken = { from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: new Error('db') }) }) }) }) }) }
  await assert.rejects(() => claimForPosting(broken, 'x'), /db/)
}

// Ghi kết quả Make báo về.
assert.equal(shouldApplyResult('posting', true), true)
assert.equal(shouldApplyResult('posting', false), true) // lỗi thử lại được: posting -> captioned (DB lo)
assert.equal(shouldApplyResult('captioned', true), true)
assert.equal(shouldApplyResult('posted', true), false) // báo lặp: bỏ qua, không log đôi
assert.equal(shouldApplyResult('posted', false), false) // không đẩy bài đã đăng về captioned
assert.equal(shouldApplyResult('failed', false), false)
assert.equal(shouldApplyResult('cancelled', false), false)
assert.equal(shouldApplyResult('cancelled', true), true) // Make đã đăng thật dù bài bị dọn: vẫn ghi nhận
assert.equal(shouldApplyResult(undefined, true), true)

testQueueClaim().then(
  () => console.log('test-autopost-queue: OK'),
  (e) => { console.error(e); process.exit(1) },
)
