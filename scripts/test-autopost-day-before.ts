// Soạn bài trước một ngày (migration 042 + prepare mode draft/post). Không mạng, không DB thật:
// dùng DB giả trong bộ nhớ mô phỏng đúng luật của pick_next_post / set_post_caption / release_stale_autopost (025, 032, 042).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DRAFT_DUE_AHEAD_HOURS_DEFAULT,
  DRAFT_DUE_AHEAD_HOURS_MAX,
  clampDueAheadHours,
  modePlan,
  needsHumanReview,
  parsePrepareMode,
} from '../lib/autopost/prepare-mode'
import { runPrepare, type PrepareDeps, type PrepareInput } from '../lib/autopost/prepare-run'

const H = 3_600_000
const D = 24 * H
const ACTIVE = ['picked', 'captioned', 'needs_review', 'posting']

// ---------- DB giả ----------
type Row = Record<string, any>
class FakeDb {
  now = 0
  clients: Row[] = []
  photos: Row[] = []
  queue: Row[] = []
  log: Row[] = []
  conns: Row[] = []
  rpcCalls: { fn: string; args: any }[] = []
  private seq = 0
  id(p: string) {
    return p + '-' + ++this.seq
  }
  table(name: string): Row[] {
    switch (name) {
      case 'clients':
        return this.clients
      case 'client_photos':
        return this.photos
      case 'autopost_queue':
        return this.queue
      case 'google_connections':
        return this.conns
      default:
        throw new Error('bảng lạ ' + name)
    }
  }
  rpc(fn: string, args: any) {
    this.rpcCalls.push({ fn, args })
    if (fn === 'release_stale_autopost') {
      for (const q of this.queue) {
        const age = this.now - q.locked_at
        if ((['picked', 'posting'].includes(q.status) && age > args.p_minutes * 60_000) || (q.status === 'captioned' && age > 36 * H)) {
          q.status = 'cancelled'
          q.last_error = 'timeout'
          const p = this.photos.find((x) => x.id === q.photo_id)
          if (p && p.status === 'reserved') p.status = 'ready'
        }
      }
      return { data: 0, error: null }
    }
    if (fn === 'pick_next_post') {
      const ahead = Math.min(48, Math.max(0, args.p_due_ahead_hours ?? 0)) * H
      const out: Row[] = []
      for (const c of [...this.clients].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (out.length >= args.p_limit) break
        if (!c.autopost_enabled) continue
        if (args.p_client_id && c.id !== args.p_client_id) continue
        if (this.queue.some((q) => q.client_id === c.id && ACTIVE.includes(q.status))) continue
        const since = this.now + ahead - c.autopost_every_days * D
        if (this.log.some((l) => l.client_id === c.id && l.success && l.created_at > since)) continue
        const loc = c.gbp_location_resource
        if (!loc) continue
        const ph = this.photos.find((p) => p.client_id === c.id && p.status === 'ready')
        if (!ph) continue
        const q = { id: this.id('q'), client_id: c.id, workspace_id: c.workspace_id, photo_id: ph.id, status: 'picked', locked_at: this.now, created_at: this.now, caption: null, topic: null, cta_type: 'CALL', cta_url: null }
        this.queue.push(q)
        ph.status = 'reserved'
        out.push({ queue_id: q.id, client_id: c.id, workspace_id: c.workspace_id, client_name: c.name, location_resource: loc, photo_id: ph.id, storage_bucket: 'client-photos', storage_path: ph.storage_path, ai_description: 'ảnh', ai_tags: [], cta_type: 'CALL', cta_url: null })
      }
      return { data: out, error: null }
    }
    if (fn === 'set_post_caption') {
      const q = this.queue.find((x) => x.id === args.p_queue_id)!
      q.caption = args.p_caption
      q.status = args.p_needs_review ? 'needs_review' : 'captioned'
      return { data: { ok: true, similarity: 0 }, error: null }
    }
    throw new Error('rpc lạ ' + fn)
  }
  /** approve_autopost / agency_approve_autopost: needs_review -> captioned, locked_at = lúc duyệt. */
  approve(queueId: string) {
    const q = this.queue.find((x) => x.id === queueId)!
    assert.equal(q.status, 'needs_review')
    q.status = 'captioned'
    q.locked_at = this.now
  }
  /** report_post_result thành công. */
  reportPosted(queueId: string) {
    const q = this.queue.find((x) => x.id === queueId)!
    q.status = 'posted'
    this.log.push({ client_id: q.client_id, success: true, created_at: this.now })
    const p = this.photos.find((x) => x.id === q.photo_id)!
    p.status = 'ready'
    p.used_count = (p.used_count || 0) + 1
  }
  from(name: string) {
    const db = this
    const filters: ((r: Row) => boolean)[] = []
    let patch: Row | null = null
    let lim = Infinity
    let sortKey: string | null = null
    let asc = true
    let wantRows = false
    const run = () => {
      let rows = db.table(name).filter((r) => filters.every((f) => f(r)))
      if (patch) {
        for (const r of rows) Object.assign(r, patch, patch.locked_at ? { locked_at: db.now } : {})
      }
      if (sortKey) rows = [...rows].sort((a, b) => (a[sortKey!] - b[sortKey!]) * (asc ? 1 : -1))
      return rows.slice(0, lim)
    }
    const b: any = {
      select: () => ((wantRows = true), b),
      update: (p: Row) => ((patch = p), b),
      eq: (k: string, v: any) => (filters.push((r) => r[k] === v), b),
      in: (k: string, vs: any[]) => (filters.push((r) => vs.includes(r[k])), b),
      not: (k: string, _op: string, _v: null) => (filters.push((r) => r[k] !== null && r[k] !== undefined), b),
      order: (k: string, o?: { ascending?: boolean }) => ((sortKey = k), (asc = o?.ascending !== false), b),
      limit: (n: number) => ((lim = n), b),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (res: any, rej: any) => Promise.resolve({ data: wantRows || !patch ? run() : (run(), null), error: null }).then(res, rej),
    }
    return b
  }
  storage = { from: () => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: 'https://signed/' + p }, error: null }) }) }
}

function seed(db: FakeDb, id: string, opts: { reviewMode?: boolean; dfy?: boolean; lastPostAgoMs?: number; photos?: number }) {
  db.clients.push({ id, name: 'Cơ sở ' + id, workspace_id: 'ws-' + id + (opts.dfy ? '-dfy' : ''), autopost_enabled: true, autopost_every_days: 3, autopost_review_mode: opts.reviewMode ?? true, gbp_location_resource: 'accounts/1/locations/' + id })
  for (let i = 0; i < (opts.photos ?? 3); i++) db.photos.push({ id: id + '-p' + i, client_id: id, status: 'ready', storage_path: id + '/p' + i + '.jpg', gbp_category: 'ADDITIONAL', used_count: 0 })
  if (opts.lastPostAgoMs !== undefined) db.log.push({ client_id: id, success: true, created_at: db.now - opts.lastPostAgoMs })
}

function deps(db: FakeDb): PrepareDeps {
  return {
    admin: { rpc: async (fn: string, args: any) => db.rpc(fn, args), from: (t: string) => db.from(t), storage: db.storage },
    generateCaption: async (c) => ({ text: 'Bài mới của ' + c.name + ' — chăm sóc da nhẹ nhàng, không gian yên tĩnh, đặt lịch trước để được phục vụ chu đáo.', ok: true, issues: [] }),
    isStaffReviewWorkspace: async (ws) => ws.endsWith('-dfy'),
  }
}
const input = (mode: PrepareInput['mode'], extra: Partial<PrepareInput> = {}): PrepareInput => ({ mode, limit: 20, clientId: null, topic: null, topicTags: [], ...extra })
const statusOf = (db: FakeDb, client: string) => db.queue.filter((q) => q.client_id === client).map((q) => q.status)

async function main() {
  // ---------- helper thuần ----------
  assert.deepEqual(parsePrepareMode(undefined), { ok: true, mode: 'legacy' })
  assert.deepEqual(parsePrepareMode(''), { ok: true, mode: 'legacy' })
  assert.deepEqual(parsePrepareMode('draft'), { ok: true, mode: 'draft' })
  assert.deepEqual(parsePrepareMode('post'), { ok: true, mode: 'post' })
  assert.equal(parsePrepareMode('Draft').ok, false, 'chế độ lạ phải bị từ chối, không rơi về legacy')
  assert.equal(parsePrepareMode(1).ok, false)
  assert.deepEqual(modePlan('legacy'), { createDrafts: true, handToMake: true })
  assert.deepEqual(modePlan('draft'), { createDrafts: true, handToMake: false })
  assert.deepEqual(modePlan('post'), { createDrafts: false, handToMake: true })
  assert.equal(clampDueAheadHours(undefined), DRAFT_DUE_AHEAD_HOURS_DEFAULT)
  assert.equal(clampDueAheadHours('abc'), DRAFT_DUE_AHEAD_HOURS_DEFAULT)
  assert.equal(clampDueAheadHours(-5), 0)
  assert.equal(clampDueAheadHours(999), DRAFT_DUE_AHEAD_HOURS_MAX)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: true, voiceOk: true }), true, 'gói Làm hộ luôn chờ nhân viên')
  assert.equal(needsHumanReview({ reviewMode: true, staffReview: false, voiceOk: true }), true)
  assert.equal(needsHumanReview({ reviewMode: null, staffReview: false, voiceOk: true }), true)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: false, voiceOk: false }), true)
  assert.equal(needsHumanReview({ reviewMode: false, staffReview: false, voiceOk: true }), false)

  // ---------- luồng mới: 15:00 hôm trước soạn, tối duyệt, 9:00 đăng ----------
  // Mốc: "now" = 15:00 ngày D-1. Lần đăng trước của A, B, C lúc 09:01 ngày D-3 (đến hạn 09:01 ngày D).
  const db = new FakeDb()
  db.now = 100 * D
  const lastPost = 2 * D + 6 * H - 60_000 // 15:00 D-1 trừ 09:01 D-3
  seed(db, 'A', { reviewMode: true, lastPostAgoMs: lastPost }) // gói chủ tự duyệt
  seed(db, 'B', { dfy: true, reviewMode: false, lastPostAgoMs: lastPost }) // gói Làm hộ (dù tắt duyệt tay)
  seed(db, 'C', { reviewMode: false, lastPostAgoMs: lastPost }) // không cần duyệt
  seed(db, 'E', { reviewMode: true, lastPostAgoMs: 1 * D }) // mới đăng hôm qua: chưa đến hạn ngày D

  // Lời gọi cũ lúc 15:00 KHÔNG thấy A/B/C (chưa đủ 3 ngày) -> đó là lý do bài cũ bị trễ.
  {
    const legacyDb = new FakeDb()
    legacyDb.now = db.now
    seed(legacyDb, 'A', { lastPostAgoMs: lastPost })
    const out = await runPrepare(deps(legacyDb), input('legacy'))
    assert.equal(legacyDb.queue.length, 0, 'không có lookahead thì chưa soạn được trước')
    assert.deepEqual(out.items, [])
    const pickCall = legacyDb.rpcCalls.find((c) => c.fn === 'pick_next_post')!
    assert.ok(!('p_due_ahead_hours' in pickCall.args), 'legacy giữ đúng lời gọi cũ (chạy được khi chưa có migration 042)')
  }

  const draft1 = await runPrepare(deps(db), input('draft'))
  assert.deepEqual(draft1.items, [], 'draft không bao giờ giao bài cho Make')
  assert.equal(db.rpcCalls.find((c) => c.fn === 'pick_next_post')!.args.p_due_ahead_hours, 24)
  assert.deepEqual(statusOf(db, 'A'), ['needs_review'], 'bài của A được soạn từ chiều hôm trước')
  assert.deepEqual(statusOf(db, 'B'), ['needs_review'], 'gói Làm hộ: bài chờ nhân viên duyệt trên /agency')
  assert.deepEqual(statusOf(db, 'C'), ['captioned'], 'không cần duyệt: sẵn sàng nhưng chưa giao cho Make')
  assert.deepEqual(statusOf(db, 'E'), [], 'cơ sở chưa đến hạn ngày mai thì không soạn')
  assert.ok(!db.queue.some((q) => q.status === 'posting'), 'draft không khoá bài nào sang posting')
  assert.deepEqual(draft1.drafted.map((d) => d.client_id + ':' + d.status).sort(), ['A:needs_review', 'B:needs_review', 'C:captioned'])

  // Chạy lại draft (Make chạy 2 lần / chạy lại) -> không tạo bài thứ hai cho cơ sở đang có bài chờ.
  db.now += H
  const draft2 = await runPrepare(deps(db), input('draft'))
  assert.deepEqual(draft2.drafted, [])
  assert.equal(db.queue.length, 3, 'mỗi cơ sở chỉ một bài đang chạy')

  // 20:00: chủ A duyệt qua link. B (Làm hộ) chưa được nhân viên duyệt.
  db.now = 100 * D + 5 * H
  const qA = db.queue.find((q) => q.client_id === 'A')!
  db.approve(qA.id)

  // 09:00 ngày D: lượt post.
  db.now = 100 * D + 18 * H
  const callsBefore = db.rpcCalls.length
  const post = await runPrepare(deps(db), input('post'))
  assert.ok(!db.rpcCalls.slice(callsBefore).some((c) => c.fn === 'pick_next_post'), 'post không tạo bài mới')
  const postedClients = post.items.map((i) => db.queue.find((q) => q.id === i.queue_id)!.client_id).sort()
  assert.deepEqual(postedClients, ['A', 'C'], 'bài duyệt tối hôm trước (A) và bài không cần duyệt (C) lên đúng sáng nay')
  assert.deepEqual(statusOf(db, 'A'), ['posting'])
  assert.deepEqual(statusOf(db, 'B'), ['needs_review'], 'bài chưa duyệt không được đăng và không bị huỷ')
  assert.ok(post.items.every((i) => i.photo_url.startsWith('https://signed/') && i.location_resource.startsWith('accounts/')))

  // Chạy lại post (Make retry) -> không giao trùng.
  const postAgain = await runPrepare(deps(db), input('post'))
  assert.deepEqual(postAgain.items, [])

  // Make báo đã đăng -> đúng 3 ngày sau lượt draft lại bắt được A.
  for (const i of post.items) db.reportPosted(i.queue_id)
  db.now = 100 * D + 2 * D // 15:00 ngày D+1: A chưa đến hạn (D+3)
  await runPrepare(deps(db), input('draft'))
  assert.deepEqual(statusOf(db, 'A'), ['posted'])
  db.now = 100 * D + 3 * D // 15:00 ngày D+2: đến hạn 09:0x ngày D+3 -> soạn
  await runPrepare(deps(db), input('draft'))
  assert.deepEqual(statusOf(db, 'A'), ['posted', 'needs_review'], 'nhịp 3 ngày giữ đúng ngày')

  // ---------- luật 36 giờ ----------
  {
    const t = new FakeDb()
    t.now = 200 * D // 15:00 D-1
    seed(t, 'A', { lastPostAgoMs: lastPost })
    await runPrepare(deps(t), input('draft'))
    t.approve(t.queue[0].id) // duyệt ngay 15:00 (sớm nhất có thể)
    t.now += 18 * H // 09:00 D
    const out = await runPrepare(deps(t), input('post'))
    assert.equal(out.items.length, 1, 'bài duyệt ngay khi soạn (18 giờ trước) vẫn còn hạn lúc 9:00')
  }
  {
    // Nhắc rủi ro đã biết (chưa sửa trong việc 1): lỡ hẳn một lượt 9:00 thì bài đã duyệt quá 36 giờ bị huỷ.
    const t = new FakeDb()
    t.now = 300 * D
    seed(t, 'A', { lastPostAgoMs: lastPost })
    await runPrepare(deps(t), input('draft'))
    t.now += 5 * H
    t.approve(t.queue[0].id)
    t.now += 13 * H + 24 * H // 09:00 D+1 (lượt 9:00 ngày D bị lỡ)
    const out = await runPrepare(deps(t), input('post'))
    assert.equal(out.items.length, 0)
    assert.equal(t.queue[0].status, 'cancelled')
  }

  // ---------- legacy vẫn như cũ ----------
  {
    const t = new FakeDb()
    t.now = 400 * D
    seed(t, 'A', { reviewMode: true, lastPostAgoMs: 4 * D })
    seed(t, 'C', { reviewMode: false, lastPostAgoMs: 4 * D })
    seed(t, 'B', { dfy: true, reviewMode: false, lastPostAgoMs: 4 * D })
    const out = await runPrepare(deps(t), input('legacy'))
    assert.deepEqual(out.items.map((i) => t.queue.find((q) => q.id === i.queue_id)!.client_id), ['C'], 'legacy: bài không cần duyệt đi luôn')
    assert.deepEqual(statusOf(t, 'A'), ['needs_review'])
    assert.deepEqual(statusOf(t, 'B'), ['needs_review'])
  }

  // ---------- route: giữ dạng trả về cũ cho legacy, từ chối mode lạ ----------
  const route = readFileSync(join(__dirname, '..', 'app/api/autopost/prepare/route.ts'), 'utf8')
  assert.match(route, /if \(mode === 'legacy'\) return NextResponse\.json\(\{ items: out\.items \}\)/)
  assert.match(route, /if \(!parsed\.ok\) return NextResponse\.json\(\{ error: parsed\.error \}, \{ status: 400 \}\)/)
  const mig = readFileSync(join(__dirname, '..', 'supabase/migrations/042_autopost_draft_ahead.sql'), 'utf8')
  assert.match(mig, /DROP FUNCTION IF EXISTS public\.pick_next_post\(uuid, int, text, text\[\], int, int, numeric\);/)
  assert.match(mig, /p_due_ahead_hours int DEFAULT 0/)
  assert.match(mig, /GRANT EXECUTE ON FUNCTION public\.pick_next_post\(uuid, int, text, text\[\], int, int, numeric, int\) TO service_role/)

  console.log('test-autopost-day-before: OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
