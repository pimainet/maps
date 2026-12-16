// DB giả trong bộ nhớ cho test tự đăng bài: mô phỏng luật của pick_next_post / set_post_caption / release_stale_autopost
// (025, 032, 042, 043). Dùng chung cho test-autopost-day-before.ts và test-autopost-groups.ts.
import assert from 'node:assert/strict'
import type { PrepareDeps } from '../lib/autopost/prepare-run'

export const H = 3_600_000
export const D = 24 * H
const ACTIVE = ['picked', 'captioned', 'needs_review', 'posting']

// ---------- DB giả ----------
type Row = Record<string, any>
export class FakeDb {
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
        if ((['picked', 'posting'].includes(q.status) && age > args.p_minutes * 60_000) || (q.status === 'captioned' && age > (this.clients.find((c) => c.id === q.client_id)?.autopost_group ? 96 : 36) * H)) {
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
        if (args.p_group != null && c.autopost_group !== args.p_group && !((args.p_include_ungrouped ?? true) && c.autopost_group == null)) continue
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
    if (fn === 'skip_unapproved_autopost') {
      let n = 0
      for (const q of this.queue) {
        if (q.status === 'needs_review' && q.approver === 'owner' && q.slot_at && Date.parse(q.slot_at) <= this.now) {
          q.status = 'cancelled'
          q.last_error = 'skipped_unapproved'
          q.skipped_at = new Date(this.now).toISOString()
          const p = this.photos.find((x) => x.id === q.photo_id)
          if (p && p.status === 'reserved') p.status = 'ready'
          n++
        }
      }
      return { data: n, error: null }
    }
    if (fn === 'autopost_approval_outbox') {
      const rows = this.queue
        .filter((q) => q.status === 'needs_review' && q.approver === 'owner' && q.slot_at && Date.parse(q.slot_at) > this.now)
        .filter((q) =>
          args.p_kind === 'send'
            ? !q.approval_link_sent_at
            : !!q.approval_link_sent_at && !q.approval_reminded_at && Date.parse(q.approval_link_sent_at) <= this.now - args.p_remind_after_minutes * 60_000,
        )
        .slice(0, args.p_limit)
        .map((q) => ({ queue_id: q.id, client_id: q.client_id, workspace_id: q.workspace_id, client_name: this.clients.find((c) => c.id === q.client_id)?.name, slot_at: q.slot_at, approval_link_sent_at: q.approval_link_sent_at ?? null, created_at: q.created_at }))
      return { data: rows, error: null }
    }
    if (fn === 'autopost_mark_approval_message') {
      const q = this.queue.find((x) => x.id === args.p_queue_id)
      if (!q) return { data: { ok: false, reason: 'not_found' }, error: null }
      const t = new Date(this.now).toISOString()
      if (args.p_kind === 'send_failed') {
        if (q.approval_reminded_at) return { data: { ok: false, reason: 'already_reminded' }, error: null }
        q.approval_link_sent_at = null
        return { data: { ok: true }, error: null }
      }
      if (args.p_kind === 'remind_failed') {
        q.approval_reminded_at = null
        return { data: { ok: true }, error: null }
      }
      if (q.status !== 'needs_review' || q.approver !== 'owner' || !q.slot_at || Date.parse(q.slot_at) <= this.now) return { data: { ok: false, reason: 'not_pending' }, error: null }
      if (args.p_kind === 'sent') {
        if (q.approval_link_sent_at) return { data: { ok: false, reason: 'already' }, error: null }
        q.approval_link_sent_at = t
        return { data: { ok: true }, error: null }
      }
      if (!q.approval_link_sent_at) return { data: { ok: false, reason: 'not_sent' }, error: null }
      if (q.approval_reminded_at) return { data: { ok: false, reason: 'already' }, error: null }
      q.approval_reminded_at = t
      return { data: { ok: true }, error: null }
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

export function seed(db: FakeDb, id: string, opts: { reviewMode?: boolean; dfy?: boolean; lastPostAgoMs?: number; photos?: number; group?: 'A' | 'B' | 'C' | null }) {
  db.clients.push({ id, name: 'Cơ sở ' + id, workspace_id: 'ws-' + id + (opts.dfy ? '-dfy' : ''), autopost_enabled: true, autopost_every_days: 3, autopost_review_mode: opts.reviewMode ?? true, gbp_location_resource: 'accounts/1/locations/' + id, autopost_group: opts.group ?? null })
  for (let i = 0; i < (opts.photos ?? 3); i++) db.photos.push({ id: id + '-p' + i, client_id: id, status: 'ready', storage_path: id + '/p' + i + '.jpg', gbp_category: 'ADDITIONAL', used_count: 0 })
  if (opts.lastPostAgoMs !== undefined) db.log.push({ client_id: id, success: true, created_at: db.now - opts.lastPostAgoMs })
}

export function deps(db: FakeDb): PrepareDeps {
  return {
    admin: { rpc: async (fn: string, args: any) => db.rpc(fn, args), from: (t: string) => db.from(t), storage: db.storage },
    generateCaption: async (c) => ({ text: 'Bài mới của ' + c.name + ' — chăm sóc da nhẹ nhàng, không gian yên tĩnh, đặt lịch trước để được phục vụ chu đáo.', ok: true, issues: [] }),
    isStaffReviewWorkspace: async (ws) => ws.endsWith('-dfy'),
    now: () => new Date(db.now),
  }
}
