// Trợ lý Bản đồ trên màn Tổng quan: chọn trạng thái theo thứ tự ưu tiên, câu chữ, chọn việc ưu tiên. Thuần logic.
import assert from 'node:assert/strict'
import { cleanTaskTitle, decideAssistant, greetingFor, pickPriorityTask } from '../lib/owner/assistant'
import { demoOwnerView } from '../lib/owner/demo'
import type { OwnerViewData } from '../lib/owner/types'

let n = 0
const t = (name: string, fn: () => void) => {
  fn()
  n++
}
const text = (segs: { text: string }[]) => segs.map((s) => s.text).join('')

const base = (): OwnerViewData => {
  const d = demoOwnerView('connected')
  return { ...d, demo: false, approvals: [], assistant: { reviewsToApprove: 0, priorityTask: null } }
}

t('không có gì chờ: trạng thái ổn thỏa (calm)', () => {
  const p = decideAssistant(base(), { reviewsEnabled: true })
  assert.equal(p.mood, 'calm')
  assert.match(text(p.segments), /ổn thỏa/)
})

t('có việc ưu tiên mà không chờ duyệt: action, nêu đúng tiêu đề', () => {
  const d = base()
  d.assistant = { reviewsToApprove: 0, priorityTask: { id: 'task-1', title: 'Bổ sung 3 ảnh phòng trị liệu.' } }
  const p = decideAssistant(d, { reviewsEnabled: true })
  assert.equal(p.mood, 'action')
  if (p.mood === 'action') {
    assert.equal(p.taskId, 'task-1')
    assert.equal(p.title, 'Bổ sung 3 ảnh phòng trị liệu')
    assert.equal(text(p.segments), 'Việc quan trọng nhất hôm nay: Bổ sung 3 ảnh phòng trị liệu.')
  }
})

t('chờ duyệt luôn thắng việc ưu tiên: attention', () => {
  const d = base()
  d.assistant = { reviewsToApprove: 2, priorityTask: { id: 'x', title: 'Việc khác' } }
  const p = decideAssistant(d, { reviewsEnabled: true })
  assert.equal(p.mood, 'attention')
  if (p.mood === 'attention') {
    assert.equal(p.target, 'reviews')
    assert.equal(text(p.segments), 'Có 2 phản hồi đánh giá đang chờ anh/chị duyệt.')
  }
})

t('tính năng đánh giá tắt: không đếm đánh giá', () => {
  const d = base()
  d.assistant = { reviewsToApprove: 5, priorityTask: null }
  assert.equal(decideAssistant(d, { reviewsEnabled: false }).mood, 'calm')
})

t('bài đăng và ảnh chờ duyệt: đếm đúng, cuộn tới khối duyệt', () => {
  const d = base()
  d.approvals = [
    { kind: 'post', id: 'p1', title: 'A', preview: 'B', createdAt: new Date().toISOString() },
    { kind: 'photos', batchId: 'b1', count: 3, thumbs: [], proposedAt: null },
  ]
  const p = decideAssistant(d, { reviewsEnabled: true })
  assert.equal(p.mood, 'attention')
  if (p.mood === 'attention') {
    assert.equal(p.target, 'approvals')
    assert.equal(p.posts, 1)
    assert.equal(p.photos, 3)
    assert.equal(text(p.segments), 'Có 1 bài đăng và 3 ảnh đang chờ anh/chị duyệt.')
  }
})

t('ba loại cùng chờ: liệt kê gọn có "và"', () => {
  const d = base()
  d.assistant = { reviewsToApprove: 2, priorityTask: null }
  d.approvals = [
    { kind: 'post', id: 'p1', title: 'A', preview: 'B', createdAt: new Date().toISOString() },
    { kind: 'photos', batchId: 'b1', count: 3, thumbs: [], proposedAt: null },
  ]
  const p = decideAssistant(d, { reviewsEnabled: true })
  assert.equal(text(p.segments), 'Có 2 phản hồi đánh giá, 1 bài đăng và 3 ảnh đang chờ anh/chị duyệt.')
})

t('dữ liệu cũ không có assistant: không lỗi', () => {
  const d = base()
  delete d.assistant
  assert.equal(decideAssistant(d, { reviewsEnabled: true }).mood, 'calm')
})

t('bản minh hoạ có ảnh và bài chờ duyệt: attention', () => {
  assert.equal(decideAssistant(demoOwnerView('connected'), { reviewsEnabled: true }).mood, 'attention')
})

t('chọn việc ưu tiên: cao trước, hạn gần trước, rồi việc tạo sớm', () => {
  const pick = pickPriorityTask([
    { id: 'a', title: 'Việc thường', priority: 'medium', due_date: '2026-12-01', created_at: '2026-11-01' },
    { id: 'b', title: 'Việc cao hạn xa', priority: 'high', due_date: '2026-12-20', created_at: '2026-11-02' },
    { id: 'c', title: 'Việc cao hạn gần', priority: 'high', due_date: '2026-12-10', created_at: '2026-11-03' },
    { id: 'd', title: 'Việc thấp', priority: 'low', due_date: null, created_at: '2026-10-01' },
  ])
  assert.equal(pick?.id, 'c')
  assert.equal(pickPriorityTask([])?.id, undefined)
  assert.equal(pickPriorityTask([{ id: 'z', title: '   ', priority: 'high' }]), null)
  const nodue = pickPriorityTask([
    { id: 'm', title: 'M', priority: 'medium', due_date: null, created_at: '2026-11-05' },
    { id: 'n', title: 'N', priority: 'medium', due_date: null, created_at: '2026-11-01' },
  ])
  assert.equal(nodue?.id, 'n')
})

t('tiêu đề việc: gỡ số điện thoại, dấu chấm cuối, cắt gọn', () => {
  assert.equal(cleanTaskTitle('Gọi 0901234567 xác nhận giờ mở cửa.'), 'Gọi xác nhận giờ mở cửa')
  assert.ok(cleanTaskTitle('x'.repeat(300)).length <= 90)
  assert.ok(!/!/.test(text(decideAssistant(base(), { reviewsEnabled: true }).segments)))
})

t('lời chào theo giờ Việt Nam', () => {
  assert.equal(greetingFor(new Date('2026-12-13T01:00:00Z')), 'Chào buổi sáng anh/chị') // 08:00 VN
  assert.equal(greetingFor(new Date('2026-12-13T05:30:00Z')), 'Chào buổi trưa anh/chị') // 12:30 VN
  assert.equal(greetingFor(new Date('2026-12-13T09:00:00Z')), 'Chào buổi chiều anh/chị') // 16:00 VN
  assert.equal(greetingFor(new Date('2026-12-13T14:00:00Z')), 'Chào buổi tối anh/chị') // 21:00 VN
})

console.log(`test-owner-assistant: ${n} nhóm kiểm tra đạt`)
