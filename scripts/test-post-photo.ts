// Kiểm tra chọn ảnh hợp bài đăng (lib/photos/match-post.ts). Thuần logic.
import assert from 'node:assert/strict'
import { channelTakesPhoto, normalizeVi, rankPhotosForPost, scorePhotoForPost } from '../lib/photos/match-post'

let n = 0
const t = (name: string, fn: () => void) => {
  fn()
  n++
}

const photos = [
  { id: 'logo', gbp_category: 'LOGO', quality_score: 0.99, used_count: 0, ai_tags: ['lieu_trinh'], ai_description: 'Logo Lotus Spa liệu trình' },
  { id: 'room', gbp_category: 'ROOMS', quality_score: 0.8, used_count: 2, ai_tags: ['phong_tri_lieu', 'khong_gian'], ai_description: 'Phòng trị liệu ánh đèn ấm, giường gỗ' },
  { id: 'hair', gbp_category: 'AT_WORK', quality_score: '0.70', used_count: 0, ai_tags: ['lieu_trinh'], ai_description: 'Kỹ thuật viên gội đầu dưỡng sinh cho khách' },
  { id: 'front', gbp_category: 'EXTERIOR', quality_score: 0.9, used_count: 0, ai_tags: ['mat_tien'], ai_description: 'Mặt tiền cơ sở về đêm' },
  { id: 'oil', gbp_category: 'PRODUCT', quality_score: 0.85, used_count: 5, ai_tags: ['san_pham'], ai_description: 'Chai tinh dầu bưởi trên kệ' },
]

t('normalizeVi strips accents and đ', () => {
  assert.equal(normalizeVi('Gội Đầu  Dưỡng sinh!'), 'goi dau duong sinh')
  assert.equal(normalizeVi(null), '')
})

t('topic about gội đầu picks the at-work photo', () => {
  const r = rankPhotosForPost(photos, { topic: 'Ưu đãi gội đầu dưỡng sinh cuối tuần', text: 'Liệu trình gội đầu thảo mộc 45 phút.' })
  assert.equal(r[0].photo.id, 'hair')
  assert.ok(r[0].score > 0)
  assert.ok(r[0].reasons.length > 0)
})

t('room post picks the treatment room', () => {
  const r = rankPhotosForPost(photos, { topic: 'Không gian phòng trị liệu yên tĩnh', text: '' })
  assert.equal(r[0].photo.id, 'room')
})

t('address post picks exterior via category hint', () => {
  const r = rankPhotosForPost(photos, { topic: 'Chỉ đường tới cơ sở', text: 'Từ biển đi 300m, mặt tiền có đèn vàng.' })
  assert.equal(r[0].photo.id, 'front')
})

t('logo stays last while regular photos exist, even with matching tags', () => {
  const r = rankPhotosForPost(photos, { topic: 'liệu trình mới', text: '' })
  assert.equal(r[r.length - 1].photo.id, 'logo')
  assert.notEqual(r[0].photo.id, 'logo')
})

t('logo used when it is the only photo', () => {
  const r = rankPhotosForPost([photos[0]], { topic: 'bất kỳ' })
  assert.equal(r[0].photo.id, 'logo')
})

t('no match falls back to quality desc then used_count asc', () => {
  const r = rankPhotosForPost(
    [
      { id: 'a', quality_score: 0.6, used_count: 0 },
      { id: 'b', quality_score: 0.9, used_count: 3 },
      { id: 'c', quality_score: 0.9, used_count: 1 },
    ],
    { topic: 'zzz' },
  )
  assert.deepEqual(r.map((x) => x.photo.id), ['c', 'b', 'a'])
  assert.ok(r.every((x) => x.score === 0))
})

t('empty post scores zero; junk input safe', () => {
  assert.equal(scorePhotoForPost(photos[1], {}).score, 0)
  assert.deepEqual(rankPhotosForPost([], { topic: 'x' }), [])
  assert.equal(rankPhotosForPost([{ id: '' } as any, { id: 'ok', ai_tags: null }], { topic: 'x' }).length, 1)
})

t('stopwords alone do not create a match', () => {
  const s = scorePhotoForPost({ id: 'x', ai_description: 'của cơ sở và khách hàng' }, { topic: 'khách hàng của cơ sở' })
  assert.equal(s.score, 0)
})

t('gbp_description takes no photo', () => {
  assert.equal(channelTakesPhoto('gbp_description'), false)
  assert.equal(channelTakesPhoto('gbp_post'), true)
  assert.equal(channelTakesPhoto(null), true)
})

console.log(`test-post-photo: ${n} nhóm kiểm tra đạt`)
