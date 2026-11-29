// SĐT không được xuất hiện trong bài viết: phát hiện số VN, gỡ khỏi đầu ra AI, không nhầm giá/ngày/năm.
import assert from 'node:assert/strict'
import { hasPhoneNumber, stripPhoneNumbers, rejectIfPhone, PHONE_REJECT_MESSAGE } from '../lib/content-phone'
import { hasPhoneNumber as captionHasPhone, stripPhoneNumbers as captionStrip } from '../lib/autopost/caption'
import { combineContentsAndIdeaTasks } from '../lib/contents-list'

async function main() {
  // ── Positive: các kiểu SĐT Việt Nam ──────────────────────────────────────
  const positives = [
    'Gọi ngay 0912345678 để đặt bàn',
    'Liên hệ 0912 345 678',
    'SĐT: 0912.345.678',
    'Hotline 0912-345-678',
    'Zalo: 0912 345 678',
    'Số điện thoại 0912 345 678',
    'Liên hệ +84 912345678',
    'Gọi +84 912 345 678',
    'Liên hệ 84 912345678',
    'Văn phòng 024 3926 1234',
    'Hồ Chí Minh 028-1234-5678',
    'Tổng đài 1800 1234',
    'Hotline: 1800 599 855',
    '1900 123 456 miễn phí cước',
    'Đặt tour: 0912345678 - 0987654321',
    '📞 Liên hệ ngay 0901234567 để được tư vấn',
  ]
  for (const t of positives) {
    assert.ok(hasPhoneNumber(t), `phải phát hiện SĐT trong: ${t}`)
    const cleaned = stripPhoneNumbers(t)
    assert.ok(!hasPhoneNumber(cleaned), `sau khi gỡ vẫn còn SĐT: "${t}" → "${cleaned}"`)
  }

  // ── Negative: giá, ngày, năm, địa chỉ, số không phải SĐT ─────────────────
  const negatives = [
    'Giá chỉ 1.200.000 đồng một bộ.',
    'Ưu đãi 150.000đ cho khách đến trước 17h.',
    'Chỉ 2,500,000 VNĐ cho combo gia đình.',
    'Khai trương ngày 12/11/2026 tại Thanh Hóa.',
    'Lịch 28-11-2026, mở cửa từ 8h đến 17h.',
    'Hoạt động từ năm 2024, phục vụ đến 2026.',
    'Nhà số 12, tầng 8, phòng 204.',
    'Diện tích 84 triệu không phải — kho 84 m2, giá 84 triệu.',
    'Năm 1984 cửa hàng mở cửa lần đầu.',
    'Giảm 10%, còn 100% chất lượng.',
    'Ghé thăm chúng tôi trên đường Hồ Xuân Hương nhé.',
    'Nhắn Zalo cho quán khi đến nơi (không cần ghi số).',
    'Điểm 9.5/10 từ 1200 lượt đánh giá.',
    'Tour 2 ngày 1 đêm, 15 người.',
  ]
  for (const t of negatives) {
    assert.ok(!hasPhoneNumber(t), `nhầm không phải SĐT: ${t}`)
    assert.equal(stripPhoneNumbers(t).replace(/\s+/g, ' '), t.replace(/\s+/g, ' '), `gỡ nhầm chữ trong: ${t}`)
  }

  // ── Strip keeps readable Vietnamese and drops labels next to the number ─
  const stripped = stripPhoneNumbers('Hải sản tươi. Gọi ngay 0912 345 678 để đặt bàn.')
  assert.ok(!hasPhoneNumber(stripped))
  assert.match(stripped, /Hải sản tươi/i)
  assert.match(stripped, /đặt bàn/i)
  assert.doesNotMatch(stripped, /0912/)

  const withLabel = stripPhoneNumbers('Liên hệ ngay. Hotline: 1900 123 456. Hẹn gặp lại.')
  assert.ok(!hasPhoneNumber(withLabel))
  assert.doesNotMatch(withLabel, /Hotline/i)
  assert.match(withLabel, /Hẹn gặp lại/)

  // Bare "Zalo" without a number must stay
  assert.equal(stripPhoneNumbers('Nhắn Zalo cho quán khi đến.'), 'Nhắn Zalo cho quán khi đến.')

  // ── Manual-save reject message ───────────────────────────────────────────
  assert.equal(rejectIfPhone('Gọi 0912345678 nhé'), PHONE_REJECT_MESSAGE)
  assert.equal(rejectIfPhone('Bài không có số.'), null)
  assert.match(PHONE_REJECT_MESSAGE, /Không được ghi số điện thoại/)
  assert.match(PHONE_REJECT_MESSAGE, /Nhắn tin qua Google|Liên hệ trên Google Maps/)

  // Shared with autopost helpers
  assert.equal(captionHasPhone('Gọi ngay 0912 345 678 để đặt bàn'), true)
  assert.ok(!captionHasPhone(captionStrip('Gọi ngay 0912 345 678 để đặt bàn')))

  // ── Bài viết list: hiện mọi bài từ /api/content, kể cả việc bị khoá gói miễn phí
  const contents = [
    { id: 'c-adhoc', topic: 'Ad hoc', status: 'waiting_approval', created_at: '2026-11-02T00:00:00Z' },
    { id: 'c-locked', task_id: 't-locked', topic: 'Bài việc thứ 5', status: 'waiting_approval', created_at: '2026-11-03T00:00:00Z' },
    { id: 'c-open', task_id: 't-open', topic: 'Bài việc mở', status: 'waiting_approval', channel: 'gbp_post', created_at: '2026-11-04T00:00:00Z' },
    { id: 'c-desc', task_id: 't-desc', topic: 'Mô tả', status: 'approved', channel: 'gbp_description', created_at: '2026-11-01T00:00:00Z' },
  ]
  const tasks = [
    { id: 't-open', title: 'Việc mở', task_type: 'content', created_at: '2026-11-04T00:00:00Z' },
    { id: 't-idea', title: 'Ý tưởng chưa viết', task_type: 'content', created_at: '2026-11-05T00:00:00Z' },
    { id: 't-desc', title: 'Sửa mô tả', task_type: 'description_update', created_at: '2026-11-01T00:00:00Z' },
    // t-locked KHÔNG có trong /api/tasks (gói miễn phí chỉ mở 3 việc đầu)
  ]
  const combined = combineContentsAndIdeaTasks(contents, tasks)
  const waiting = combined.filter((c) => c.status === 'waiting_approval')
  assert.equal(waiting.length, 3, '3 bài chờ duyệt từ /api/content, kể cả bài gắn việc bị khoá')
  assert.ok(waiting.some((c) => c.id === 'c-locked'))
  assert.ok(waiting.some((c) => c.id === 'c-adhoc'))
  assert.ok(waiting.some((c) => c.id === 'c-open'))
  assert.ok(combined.some((c) => c.isTaskOnly && c.status === 'idea' && c.topic === 'Ý tưởng chưa viết'))
  assert.ok(!combined.some((c) => c.isTaskOnly && c.task_id === 't-locked'), 'không tạo ý tưởng cho việc đã có bài')
  assert.ok(combined.find((c) => c.id === 'c-desc')?.isDescription)
  // Nếu ghép theo việc như trước (chỉ fromTasks + adhoc) thì bài t-locked biến mất:
  const oldStyleMissing = contents.filter((c) => c.task_id && !tasks.some((t) => t.id === c.task_id))
  assert.deepEqual(oldStyleMissing.map((c) => c.id), ['c-locked'])

  console.log('test-content-phone: OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
