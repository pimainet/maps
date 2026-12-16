// Migration 045: bài 'posting' quá hạn không báo kết quả -> 'posting_unconfirmed', ảnh bị coi như vừa đăng (chặn đăng trùng).
// Không DB thật: kiểm tra nội dung migration. Hành vi đã chạy thử trên Postgres (PGlite) ngoài repo.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UNCONFIRMED_POSTING_REASON, shouldApplyResult } from '../lib/autopost/queue'

const mig = readFileSync(join(__dirname, '..', 'supabase/migrations/045_autopost_unconfirmed_posting.sql'), 'utf8')
const body = mig.replace(/--.*$/gm, '')

assert.equal(UNCONFIRMED_POSTING_REASON, 'posting_unconfirmed')
// Giữ chữ ký hàm (prepare gọi release_stale_autopost({ p_minutes: 120 })).
assert.ok(/CREATE OR REPLACE FUNCTION public\.release_stale_autopost\(p_minutes integer DEFAULT 120\)/.test(body))
assert.ok(/RETURNS integer/.test(body))
// Nhánh posting: lý do riêng + last_posted_at = now(), không tăng used_count.
assert.ok(/aq\.status = 'posting' AND aq\.locked_at < now\(\) - make_interval\(mins => p_minutes\)/.test(body))
assert.ok(/last_error = 'posting_unconfirmed'/.test(body))
assert.ok(/SET status = 'ready', last_posted_at = now\(\)/.test(body))
assert.ok(!/used_count/.test(body), 'không được tăng used_count khi chưa chắc đã đăng')
// Nhánh cũ giữ nguyên: picked 120 phút, captioned 36h / 96h, lý do 'timeout'.
assert.ok(/aq\.status = 'picked' AND aq\.locked_at < now\(\) - make_interval\(mins => p_minutes\)/.test(body))
assert.ok(/interval '96 hours' ELSE interval '36 hours'/.test(body))
assert.ok(/last_error = 'timeout'/.test(body))
// Không đụng bài needs_review / posted.
assert.ok(!/'needs_review'/.test(body))
// Quyền: chỉ service_role.
assert.ok(/REVOKE ALL ON FUNCTION public\.release_stale_autopost\(integer\) FROM PUBLIC, anon, authenticated/.test(body))
assert.ok(/GRANT EXECUTE ON FUNCTION public\.release_stale_autopost\(integer\) TO service_role/.test(body))
assert.ok(/^BEGIN;/m.test(body) && /^COMMIT;/m.test(body))

// Báo thành công muộn cho bài đã bị huỷ vẫn được ghi (route không đổi); báo lỗi muộn thì bỏ qua.
assert.equal(shouldApplyResult('cancelled', true), true)
assert.equal(shouldApplyResult('cancelled', false), false)
assert.equal(shouldApplyResult('posted', true), false)

console.log('test-autopost-unconfirmed: OK')
