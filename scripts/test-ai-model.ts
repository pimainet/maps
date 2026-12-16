// Tên model Claude: mặc định giữ nguyên, ANTHROPIC_MODEL ghi đè khi hợp lệ. Không mạng.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_CLAUDE_MODEL, claudeModel } from '../lib/ai-model'

assert.equal(DEFAULT_CLAUDE_MODEL, 'claude-sonnet-5-5')
assert.equal(claudeModel({}), 'claude-sonnet-5-5')
assert.equal(claudeModel({ ANTHROPIC_MODEL: '' }), 'claude-sonnet-5-5')
assert.equal(claudeModel({ ANTHROPIC_MODEL: '   ' }), 'claude-sonnet-5-5')
assert.equal(claudeModel({ ANTHROPIC_MODEL: 'claude bad name' }), 'claude-sonnet-5-5')
assert.equal(claudeModel({ ANTHROPIC_MODEL: '"claude-x"' }), 'claude-sonnet-5-5')
assert.equal(claudeModel({ ANTHROPIC_MODEL: ' claude-sonnet-6-0 ' }), 'claude-sonnet-6-0')
assert.equal(claudeModel({ ANTHROPIC_MODEL: 'claude-3-5-sonnet-20241022' }), 'claude-3-5-sonnet-20241022')

// Không còn chỗ nào ghi cứng tên model trong lời gọi API.
for (const f of ['lib/claude.ts', 'lib/autopost/vision.ts']) {
  const src = readFileSync(join(__dirname, '..', f), 'utf8')
  assert.ok(!/model:\s*'claude-/.test(src), f + ' vẫn ghi cứng model')
  assert.ok(src.includes('claudeModel()'), f + ' chưa dùng claudeModel()')
}
console.log('test-ai-model: OK')
