// Kiểm tra chống đăng ký trùng cơ sở (lib/clients/dedupe.ts). Thuần logic.
import assert from 'node:assert/strict'
import {
  buildDedupeKeys,
  classifyConflict,
  conflictResponseBody,
  extractCid,
  nameKeyOf,
  type CandidateRow,
} from '../lib/clients/dedupe'

let n = 0
const t = (_name: string, fn: () => void) => {
  fn()
  n++
}

const WS_A = 'ws-a'
const WS_B = 'ws-b'
const PID = 'ChIJJ6t3dQDzNjER7eU-aGhj8u4'
const LINK = 'https://maps.google.com/?cid=17217933625467528685&g_mp=Cidnb29nbGUubWFwcy5wbGFjZXMudjEuUGxh'

const rows: CandidateRow[] = [
  { id: 'a1', workspace_id: WS_A, name: 'Hoàng Xuân Beauty Spa & Salon', area: null, place_id: PID, gbp_link: LINK, gbp_link_normalized: 'https://maps.google.com?cid=17217933625467528685&g_mp=Cidnb2' },
  { id: 'b1', workspace_id: WS_B, name: 'Nội Thất Đại Phát', area: 'Thanh Hóa', place_id: null, gbp_link: 'https://share.google/rYfD6zGlvsXgxxJzK', gbp_link_normalized: 'https://share.google/rYfD6zGlvsXgxxJzK' },
  { id: 'a2', workspace_id: WS_A, name: 'Nha Khoa Tâm An', area: 'Quận 3, TP.HCM', place_id: null, gbp_link: 'https://maps.google.com/', gbp_link_normalized: null },
]

t('nameKeyOf strips accents and punctuation', () => {
  assert.equal(nameKeyOf(' Hoàng  Xuân, Spa! '), 'hoang xuan spa')
  assert.equal(nameKeyOf(null), '')
  assert.equal(nameKeyOf('Đại Phát'), 'dai phat')
})

t('extractCid from raw and normalized links', () => {
  assert.equal(extractCid(LINK), '17217933625467528685')
  assert.equal(extractCid('https://maps.google.com?cid=17217933625467528685&g_mp=x'), '17217933625467528685')
  assert.equal(extractCid('https://maps.google.com/?q=abc'), null)
  assert.equal(extractCid('https://maps.google.com/?cid=12'), null)
})

t('buildDedupeKeys: place_id wins, falls back to link; accepts places/ prefix', () => {
  assert.equal(buildDedupeKeys({ name: 'x', place_id: `places/${PID}` }).placeId, PID)
  assert.equal(buildDedupeKeys({ name: 'x', gbp_link: `https://www.google.com/maps/place/?q=${PID}` }).placeId, PID)
  const k = buildDedupeKeys({ name: 'x', gbp_link: LINK })
  assert.equal(k.cid, '17217933625467528685')
  assert.ok(k.linkNormalized)
})

t('same place_id in the SAME workspace → same_workspace with existing id', () => {
  const c = classifyConflict(WS_A, { name: 'Hoang Xuan Spa', place_id: PID }, rows)!
  assert.equal(c.conflict, 'same_workspace')
  assert.equal(c.match_by, 'place_id')
  assert.equal((c as any).row.id, 'a1')
  const body = conflictResponseBody(c) as any
  assert.equal(body.code, 'DUPLICATE_CLIENT_SAME_WORKSPACE')
  assert.equal(body.existing_client_id, 'a1')
  assert.equal(body.error, 'Cơ sở này đã có trong tài khoản của anh/chị.')
})

t('same place_id from ANOTHER workspace → other_workspace, response leaks nothing', () => {
  const c = classifyConflict(WS_B, { name: 'Hoàng Xuân Beauty Spa & Salon', place_id: PID }, rows)!
  assert.equal(c.conflict, 'other_workspace')
  const body = conflictResponseBody(c) as any
  assert.equal(body.code, 'DUPLICATE_CLIENT_OTHER_WORKSPACE')
  const text = JSON.stringify(body)
  for (const secret of ['a1', WS_A, 'Hoàng Xuân', PID, 'existing_client']) assert.ok(!text.includes(secret), `leaked ${secret}`)
  assert.match(body.error, /tài khoản khác/)
})

t('no place_id: same cid / same normalized link still detected across workspaces', () => {
  const byLink = classifyConflict(WS_B, { name: 'Spa mới', gbp_link: LINK }, rows)!
  assert.equal(byLink.conflict, 'other_workspace')
  const byShare = classifyConflict(WS_A, { name: 'Đại Phát', gbp_link: 'https://share.google/rYfD6zGlvsXgxxJzK?utm_source=zalo' }, rows)!
  assert.equal(byShare.conflict, 'other_workspace')
})

t('tracking params and trailing slash do not hide a duplicate', () => {
  const c = classifyConflict(WS_B, { name: 'x', gbp_link: 'https://share.google/rYfD6zGlvsXgxxJzK/' }, [{ ...rows[1], workspace_id: WS_A }])
  assert.equal(c!.conflict, 'other_workspace')
})

t('name + area fallback only inside the same workspace and only without Google identity', () => {
  const same = classifyConflict(WS_A, { name: 'nha khoa tam an', area: 'Quận 3, TP.HCM' }, rows)!
  assert.equal(same.conflict, 'same_workspace')
  assert.equal(same.match_by, 'name_area')
  // khác tài khoản: không chặn chỉ vì trùng tên
  assert.equal(classifyConflict(WS_B, { name: 'Nha Khoa Tâm An', area: 'Quận 3, TP.HCM' }, rows), null)
  // khác khu vực: là cơ sở khác
  assert.equal(classifyConflict(WS_A, { name: 'Nha Khoa Tâm An', area: 'Quận 7' }, rows), null)
  // thiếu khu vực: không đoán
  assert.equal(classifyConflict(WS_A, { name: 'Nha Khoa Tâm An' }, rows), null)
  // có place_id khác: không dùng tên
  assert.equal(classifyConflict(WS_A, { name: 'Nha Khoa Tâm An', area: 'Quận 3, TP.HCM', place_id: 'ChIJother' }, rows), null)
})

t('generic maps link never matches', () => {
  assert.equal(classifyConflict(WS_B, { name: 'Quán mới', gbp_link: 'https://maps.google.com/' }, rows), null)
})

t('same workspace is preferred over other workspace; excludeClientId skips self', () => {
  const both: CandidateRow[] = [
    { id: 'o1', workspace_id: WS_B, name: 'X', place_id: PID },
    { id: 's1', workspace_id: WS_A, name: 'X', place_id: PID },
  ]
  const c = classifyConflict(WS_A, { name: 'X', place_id: PID }, both)!
  assert.equal(c.conflict, 'same_workspace')
  assert.equal(classifyConflict(WS_A, { name: 'X', place_id: PID }, both, 's1')!.conflict, 'other_workspace')
  assert.equal(classifyConflict(WS_A, { name: 'X', place_id: PID }, [both[1]], 's1'), null)
})

t('different places never conflict', () => {
  assert.equal(classifyConflict(WS_A, { name: 'Quán khác', place_id: 'ChIJzzzzzzzz', gbp_link: 'https://maps.google.com/?cid=999999999999' }, rows), null)
})

console.log(`test-client-dedupe: ${n} nhóm kiểm tra đạt`)
