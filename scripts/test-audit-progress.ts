import assert from 'node:assert/strict'
import { STEP_STARTS, auditProgressPct, auditStepAt } from '../lib/audit-progress'

assert.deepEqual([...STEP_STARTS], [0, 14, 38])
// 3 giai đoạn theo thứ tự, chỉ đi tiến
assert.equal(auditStepAt(0), 0)
assert.equal(auditStepAt(13), 0)
assert.equal(auditStepAt(14), 1)
assert.equal(auditStepAt(37), 1)
assert.equal(auditStepAt(38), 2)
assert.equal(auditStepAt(600), 2)
// Tiến độ ước tính: tăng dần, không bao giờ chạm 100% khi chưa có kết quả thật
let prev = -1
for (const t of [0, 5, 15, 30, 60, 90, 300, 3600]) {
  const p = auditProgressPct(t)
  assert.ok(p >= prev, `progress must not go backwards at ${t}s`)
  assert.ok(p >= 0 && p <= 92, `progress must stay within 0..92 at ${t}s (got ${p})`)
  prev = p
}
assert.equal(auditProgressPct(-5), 0)
assert.equal(auditProgressPct(3600), 92)
console.log('test-audit-progress: OK')
