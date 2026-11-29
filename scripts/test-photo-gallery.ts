// Thư viện ảnh Maps: danh mục, hạn mức tuần ICT, chọn lô, tin nhắn Zalo, vòng đời duyệt/đăng,
// cadence kế hoạch 8–12 bài/30 ngày, đường dẫn /g/<token>. Thuần logic, không DB/mạng.
import assert from 'node:assert/strict'
import { GBP_MEDIA_CATEGORIES, isGbpMediaCategory, normalizeGbpCategory, SPECIAL_GBP_CATEGORIES } from '../lib/photos/categories'
import { clampPhotosPerWeek, ictDateKey, ictWeekStart, weekQuotaRemaining, PHOTO_GALLERY_DEFAULT_PER_WEEK } from '../lib/photos/week'
import { pickGalleryBatch } from '../lib/photos/pick'
import {
  buildZaloApprovalMessage,
  formatExpiryDate,
  galleryAbsoluteUrl,
  galleryPath,
  isLibraryLow,
  tokenIsLive,
  GALLERY_TOKEN_TTL_DAYS,
} from '../lib/photos/zalo'
import { alreadyPublished, canTransitionItem, deriveBatchStatus, MAX_PUBLISH_ATTEMPTS } from '../lib/photos/status'
import { CONTENT_TASKS_PER_PLAN_MAX, CONTENT_TASKS_PER_PLAN_MIN, shapePlanTasks } from '../lib/photos/plan-tasks'
import { v4LocationResource } from '../lib/gbp-business-api'
import { GBP_MEDIA_CATEGORIES as VISION_CATS_CHECK } from '../lib/photos/categories'
import { hasPhoneNumber } from '../lib/content-phone'
import type { TaskType } from '../lib/task-types'

function task(title: string, type: TaskType, due?: string) {
  return { title, task_type: type, due_date: due }
}

async function main() {
  // ── Categories ──────────────────────────────────────────────────────────
  assert.ok(GBP_MEDIA_CATEGORIES.includes('FOOD_AND_DRINK'))
  assert.ok(GBP_MEDIA_CATEGORIES.includes('COVER'))
  assert.equal(isGbpMediaCategory('EXTERIOR'), true)
  assert.equal(isGbpMediaCategory('cover'), false)
  assert.equal(normalizeGbpCategory('NOPE'), 'ADDITIONAL')
  assert.ok(SPECIAL_GBP_CATEGORIES.has('LOGO'))
  assert.deepEqual(VISION_CATS_CHECK, GBP_MEDIA_CATEGORIES)

  // ── Week / ICT ──────────────────────────────────────────────────────────
  // 2026-11-29 19:00 ICT = 2026-11-29 12:00Z, Sunday. Week starts Monday 23/11.
  assert.equal(ictDateKey(new Date('2026-11-29T12:00:00Z')), '2026-11-29')
  assert.equal(ictWeekStart(new Date('2026-11-29T12:00:00Z')), '2026-11-23')
  // Monday 00:30 ICT = Sunday 17:30Z
  assert.equal(ictDateKey(new Date('2026-11-22T17:30:00Z')), '2026-11-23')
  assert.equal(ictWeekStart(new Date('2026-11-22T17:30:00Z')), '2026-11-23')
  // Sunday 23:30 ICT = Sunday 16:30Z, still previous week starting 17/11? 29 is Sun, 22 is Sat...
  // 2026-11-22 16:30Z = 23:30 ICT Sunday Nov 22. Week start Monday Nov 16.
  assert.equal(ictDateKey(new Date('2026-11-22T16:30:00Z')), '2026-11-22')
  assert.equal(ictWeekStart(new Date('2026-11-22T16:30:00Z')), '2026-11-16')
  assert.equal(clampPhotosPerWeek(0), 1)
  assert.equal(clampPhotosPerWeek(99), 14)
  assert.equal(clampPhotosPerWeek('abc'), PHOTO_GALLERY_DEFAULT_PER_WEEK)
  assert.equal(weekQuotaRemaining(1, 3), 2)
  assert.equal(weekQuotaRemaining(5, 3), 0)

  // ── Picker ──────────────────────────────────────────────────────────────
  const photos = [
    { id: 'a', gbp_category: 'FOOD_AND_DRINK', quality_score: 0.9, used_count: 0, created_at: '2026-01-01' },
    { id: 'b', gbp_category: 'FOOD_AND_DRINK', quality_score: 0.8, used_count: 0, created_at: '2026-01-02' },
    { id: 'c', gbp_category: 'EXTERIOR', quality_score: 0.7, used_count: 0, created_at: '2026-01-03' },
    { id: 'd', gbp_category: 'COVER', quality_score: 0.99, used_count: 0, created_at: '2026-01-04' },
    { id: 'e', gbp_category: 'INTERIOR', quality_score: 0.6, used_count: 0, created_at: '2026-01-05' },
  ]
  const picked = pickGalleryBatch(photos, { limit: 3 })
  assert.equal(picked.length, 3)
  assert.ok(picked.some((p) => p.id === 'a'))
  assert.ok(picked.some((p) => p.id === 'c'))
  assert.ok(!picked.some((p) => p.id === 'd'), 'ảnh bìa không ưu tiên trong lô định kỳ')
  const noDup = pickGalleryBatch(photos, { limit: 3, excludeIds: ['a', 'c'] })
  assert.ok(!noDup.some((p) => p.id === 'a' || p.id === 'c'))
  assert.equal(pickGalleryBatch(photos, { limit: 0 }).length, 0)
  const coverOnly = pickGalleryBatch(
    [
      { id: 'c1', gbp_category: 'COVER', quality_score: 1 },
      { id: 'c2', gbp_category: 'COVER', quality_score: 0.9 },
    ],
    { limit: 2 },
  )
  assert.equal(coverOnly.length, 1, 'chỉ 1 ảnh COVER mỗi lô')

  // ── Zalo message ────────────────────────────────────────────────────────
  const url = galleryAbsoluteUrl('https://app.example.vn/', 'tok_abc')
  assert.equal(url, 'https://app.example.vn/g/tok_abc')
  assert.equal(galleryPath('tok_abc'), '/g/tok_abc')
  const msg = buildZaloApprovalMessage({
    businessName: 'Nhà hàng Ngan 0901234567',
    url,
    expiresAt: new Date('2026-12-13T10:00:00+07:00'),
    photoCount: 3,
    categories: [{ category: 'FOOD_AND_DRINK' }, { category: 'EXTERIOR' }],
  })
  assert.ok(msg.includes('/g/tok_abc'))
  assert.ok(msg.includes('Ngan'))
  assert.ok(msg.includes('Món ăn') && msg.includes('Mặt tiền'))
  assert.ok(msg.includes(formatExpiryDate(new Date('2026-12-13T10:00:00+07:00'))))
  assert.equal(hasPhoneNumber(msg), false, 'tin nhắn Zalo không được chứa số điện thoại')
  assert.equal(tokenIsLive('2026-12-01T00:00:00Z', new Date('2026-11-30T00:00:00Z')), true)
  assert.equal(tokenIsLive('2026-11-29T00:00:00Z', new Date('2026-11-30T00:00:00Z')), false)
  assert.equal(tokenIsLive(null), false)
  assert.ok(GALLERY_TOKEN_TTL_DAYS >= 7)
  assert.equal(isLibraryLow(2, 3), true)
  assert.equal(isLibraryLow(3, 3), false)

  // ── Status machine ──────────────────────────────────────────────────────
  assert.equal(canTransitionItem('proposed', 'approved'), true)
  assert.equal(canTransitionItem('proposed', 'rejected'), true)
  assert.equal(canTransitionItem('published', 'approved'), false)
  assert.equal(canTransitionItem('approved', 'publishing'), true)
  assert.equal(canTransitionItem('publishing', 'failed'), true)
  assert.equal(canTransitionItem('failed', 'publishing'), true)
  assert.equal(deriveBatchStatus(['proposed', 'proposed']), 'pending_approval')
  assert.equal(deriveBatchStatus(['proposed', 'approved']), 'partial')
  assert.equal(deriveBatchStatus(['approved', 'approved']), 'ready_to_publish')
  assert.equal(deriveBatchStatus(['published', 'manual_done']), 'done')
  assert.equal(deriveBatchStatus(['rejected', 'rejected']), 'done')
  assert.equal(deriveBatchStatus(['publishing', 'approved']), 'publishing')
  assert.equal(alreadyPublished({ gbp_media_name: 'accounts/x/locations/y/media/z' }), true)
  assert.equal(alreadyPublished({ status: 'approved' }), false)
  assert.ok(MAX_PUBLISH_ATTEMPTS >= 3)

  // ── Plan cadence ────────────────────────────────────────────────────────
  assert.equal(CONTENT_TASKS_PER_PLAN_MIN, 8)
  assert.equal(CONTENT_TASKS_PER_PLAN_MAX, 12)
  const many = Array.from({ length: 15 }, (_, i) => task(`Bài ${i + 1}`, 'content', `2026-12-${String(i + 1).padStart(2, '0')}`))
  const mixed = [
    task('Sửa giờ', 'profile_update'),
    ...many,
    task('Chụp mặt tiền', 'photo'),
    task('Trả lời review', 'review'),
  ]
  const capped = shapePlanTasks(mixed, { photoGalleryOn: true })
  assert.equal(capped.droppedPhoto, 1)
  assert.equal(capped.droppedContent, 3)
  assert.equal(capped.kept.filter((t) => t.task_type === 'content').length, 12)
  assert.ok(capped.kept.some((t) => t.task_type === 'profile_update'))
  assert.ok(capped.kept.some((t) => t.task_type === 'review'))
  assert.ok(!capped.kept.some((t) => t.task_type === 'photo'))
  const keptTitles = capped.kept.filter((t) => t.task_type === 'content').map((t) => t.title)
  assert.ok(keptTitles.includes('Bài 1') && keptTitles.includes('Bài 15'), 'giữ bài đầu và cuối để trải đều 30 ngày')
  const flagOff = shapePlanTasks([task('Chụp', 'photo')], { photoGalleryOn: false })
  assert.equal(flagOff.droppedPhoto, 0)
  assert.equal(flagOff.kept.length, 1)
  const few = shapePlanTasks([task('A', 'content'), task('B', 'content')], { photoGalleryOn: true })
  assert.equal(few.kept.length, 2, 'không bịa thêm bài khi AI trả ít hơn 8')

  // ── GBP location path ───────────────────────────────────────────────────
  assert.equal(
    v4LocationResource('accounts/123', 'locations/456'),
    'accounts/123/locations/456',
  )
  assert.equal(
    v4LocationResource('accounts/123', 'accounts/123/locations/456'),
    'accounts/123/locations/456',
  )
  assert.equal(v4LocationResource('accounts/123', '456'), 'accounts/123/locations/456')
  assert.equal(v4LocationResource(null, null), null)

  console.log('test-photo-gallery: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
