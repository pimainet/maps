// Dữ liệu báo cáo giá trị hằng tháng (server, service role). Gọi SAU khi đã kiểm quyền (thành viên workspace hoặc nhân viên);
// mọi truy vấn lọc theo client_id VÀ workspace_id. Không gọi API trả phí / AI: chỉ đọc DB nên không tốn chi phí biên (fair-use).
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPlanState } from '@/lib/billing/server'
import { PHOTO_GALLERY_ENABLED, RANK_GRID_ENABLED } from '@/lib/features'
import { roiDefaultsFor } from '@/lib/owner/price-list'
import { addMonths, periodMonthDate, periodStartUtc, vnPeriodOf, type RankPoint } from '@/lib/agency/report'
import { buildValueReport, isValueReport, mainKeyword, type Actions, type HeatGrid, type RankInput, type ValueReport } from './value-report'
import { newReportToken, reportShareUrl, shareExpiresAt, shareIsLive, type MetricsValues, type SettingsValues } from './input'
import { buildReportDetails, type PostRow, type ReviewRow } from './report-details'

type Admin = SupabaseClient

/** Bảng chưa có (migration 039 chưa chạy) hoặc lỗi bảng thiếu → coi như rỗng, không làm hỏng cả trang. */
export const isMissingTable = (e: any) => e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || /does not exist|schema cache/.test(String(e.message || '')))

async function rows<T = any>(q: PromiseLike<{ data: any; error: any }>): Promise<T[]> {
  const r = await q
  if (r.error) {
    if (isMissingTable(r.error)) return []
    throw r.error
  }
  return (r.data || []) as T[]
}
async function count(q: PromiseLike<{ count: number | null; error: any }>): Promise<number> {
  const r = await q
  if (r.error) {
    if (isMissingTable(r.error)) return 0
    throw r.error
  }
  return r.count || 0
}
const head = { count: 'exact' as const, head: true }

export type MetricsRow = { period: string; calls: number | null; directions: number | null; website_clicks: number | null; views: number | null; rating: number | null; review_total: number | null }
const toActions = (m: MetricsRow | null): Actions | null => (m ? { calls: m.calls, directions: m.directions, website: m.website_clicks, views: m.views } : null)

export async function getMetrics(admin: Admin, clientId: string, workspaceId: string, period: string): Promise<MetricsRow | null> {
  const r = await rows(admin.from('client_monthly_metrics').select('period_month, calls, directions, website_clicks, views, rating, review_total').eq('client_id', clientId).eq('workspace_id', workspaceId).eq('period_month', periodMonthDate(period)).limit(1))
  const x = r[0]
  if (!x) return null
  return { period, calls: x.calls, directions: x.directions, website_clicks: x.website_clicks, views: x.views, rating: x.rating != null ? Number(x.rating) : null, review_total: x.review_total }
}

export async function saveMetrics(admin: Admin, a: { clientId: string; workspaceId: string; period: string; values: MetricsValues; actor: string | null }): Promise<void> {
  const { error } = await admin
    .from('client_monthly_metrics')
    .upsert({ client_id: a.clientId, workspace_id: a.workspaceId, period_month: periodMonthDate(a.period), ...a.values, entered_by: a.actor, updated_at: new Date().toISOString() }, { onConflict: 'client_id,period_month' })
  if (error) throw error
}

export type SettingsRow = { avg_order_value_vnd: number | null; conversion_pct: number | null }
export async function getSettings(admin: Admin, clientId: string, workspaceId: string): Promise<SettingsRow | null> {
  const r = await rows(admin.from('client_report_settings').select('avg_order_value_vnd, conversion_pct').eq('client_id', clientId).eq('workspace_id', workspaceId).limit(1))
  return r[0] ? { avg_order_value_vnd: r[0].avg_order_value_vnd ?? null, conversion_pct: r[0].conversion_pct ?? null } : null
}
export async function saveSettings(admin: Admin, a: { clientId: string; workspaceId: string; values: SettingsValues; actor: string | null }): Promise<void> {
  const { error } = await admin
    .from('client_report_settings')
    .upsert({ client_id: a.clientId, workspace_id: a.workspaceId, ...a.values, updated_by: a.actor, updated_at: new Date().toISOString() }, { onConflict: 'client_id' })
  if (error) throw error
}

// ── Thứ hạng: lần quét xong gần nhất trong tháng + mốc trước (không quá 1 tháng trước) ───────────────────────────
const toPoint = (s: any): RankPoint => ({
  keyword: s.keyword,
  solv: s.solv != null ? Number(s.solv) : null,
  arp: s.arp != null ? Number(s.arp) : null,
  atrp: s.atrp != null ? Number(s.atrp) : null,
  top10: s.top10_pct != null ? Number(s.top10_pct) : null,
  centerRank: s.center_rank ?? null,
  scannedAt: s.completed_at ?? null,
})

async function loadRank(admin: Admin, clientId: string, workspaceId: string, start: Date, end: Date, prevStart: Date): Promise<{ rank: RankInput[] | null; ids: Map<string, { cur?: string; prev?: string }> }> {
  const ids = new Map<string, { cur?: string; prev?: string }>()
  if (!RANK_GRID_ENABLED) return { rank: null, ids }
  const scans = await rows(
    admin
      .from('rank_scans')
      .select('id, keyword, solv, arp, atrp, top10_pct, center_rank, completed_at')
      .eq('client_id', clientId)
      .eq('workspace_id', workspaceId)
      .in('status', ['done', 'partial'])
      .not('solv', 'is', null)
      .lt('completed_at', end.toISOString())
      .gte('completed_at', prevStart.toISOString())
      .order('completed_at', { ascending: false })
      .limit(400),
  )
  const byKw = new Map<string, { current: RankPoint | null; previous: RankPoint | null }>()
  for (const s of scans) {
    const e = byKw.get(s.keyword) || { current: null, previous: null }
    const idE = ids.get(s.keyword) || {}
    if (s.completed_at >= start.toISOString()) {
      if (!e.current) { e.current = toPoint(s); idE.cur = s.id }
    } else if (!e.previous) { e.previous = toPoint(s); idE.prev = s.id }
    byKw.set(s.keyword, e)
    ids.set(s.keyword, idE)
  }
  return { rank: [...byKw.entries()].map(([keyword, v]) => ({ keyword, ...v })), ids }
}

async function loadPointsOf(admin: Admin, scanId: string, workspaceId: string): Promise<{ size: number; ranks: (number | null)[] } | null> {
  const pts = await rows(admin.from('rank_scan_points').select('idx, rank').eq('scan_id', scanId).eq('workspace_id', workspaceId).order('idx', { ascending: true }).limit(100))
  const size = Math.round(Math.sqrt(pts.length))
  if (!pts.length || size * size !== pts.length) return null
  return { size, ranks: pts.map((p: any) => (p.rank != null ? Number(p.rank) : null)) }
}

// ── Việc đã làm trong một khoảng ─────────────────────────────────────────────
async function workCounts(admin: Admin, clientId: string, workspaceId: string, from: Date, to: Date) {
  const a = from.toISOString()
  const b = to.toISOString()
  const base = (t: string, col: string) => admin.from(t).select('id', head).eq('client_id', clientId).eq('workspace_id', workspaceId).gte(col, a).lt(col, b)
  const [contents, autopost, replies, profile, photoTasks, batches] = await Promise.all([
    count(base('contents', 'published_at').eq('status', 'published') as any),
    count(base('autopost_log', 'created_at').eq('success', true) as any),
    count(base('client_reviews', 'status_changed_at').in('status', ['posted', 'manual_copied']) as any),
    count(base('tasks', 'completed_at').eq('status', 'done').in('task_type', ['profile_update', 'description_update']) as any),
    PHOTO_GALLERY_ENABLED ? Promise.resolve(0) : count(base('tasks', 'completed_at').eq('status', 'done').eq('task_type', 'photo') as any),
    PHOTO_GALLERY_ENABLED ? rows(admin.from('photo_gallery_batches').select('id').eq('client_id', clientId).eq('workspace_id', workspaceId).limit(500)) : Promise.resolve([] as any[]),
  ])
  let photos = photoTasks
  if (batches.length) {
    photos += await count(
      admin
        .from('photo_gallery_items')
        .select('id', head)
        .eq('workspace_id', workspaceId)
        .in('batch_id', batches.map((x: any) => x.id))
        .in('status', ['published', 'manual_done'])
        .gte('published_at', a)
        .lt('published_at', b) as any,
    )
  }
  return { posts: Math.max(contents, autopost), replies, photos, profileUpdates: profile }
}

export type LoadedClient = { id: string; name: string; industry: string | null; workspace_id: string }

export async function loadClient(admin: Admin, clientId: string): Promise<LoadedClient | null> {
  const { data } = await admin.from('clients').select('id, name, industry, workspace_id').eq('id', clientId).maybeSingle()
  return (data as LoadedClient) ?? null
}

/** Dựng báo cáo giá trị cho 1 khách 1 tháng (giờ VN). Tháng hiện tại → partial (đến hôm nay). */
export async function buildValueReportForClient(admin: Admin, client: LoadedClient, period: string, now = new Date()): Promise<ValueReport> {
  const ws = client.workspace_id
  const start = periodStartUtc(period)
  const nextStart = periodStartUtc(addMonths(period, 1))
  const prevPeriod = addMonths(period, -1)
  const prevStart = periodStartUtc(prevPeriod)
  const partial = vnPeriodOf(now) === period
  const end = partial ? now : nextStart
  const snapshotEnd = new Date(nextStart.getTime() + 3 * 86_400_000)

  const [plan, curM, prevM, settings, rk, workCur, workPrev, newCount, replied, open, snap, prevSaved] = await Promise.all([
    getPlanState(ws),
    getMetrics(admin, client.id, ws, period),
    getMetrics(admin, client.id, ws, prevPeriod),
    getSettings(admin, client.id, ws),
    loadRank(admin, client.id, ws, start, end, prevStart),
    workCounts(admin, client.id, ws, start, end),
    workCounts(admin, client.id, ws, prevStart, start),
    count(admin.from('client_reviews').select('id', head).eq('client_id', client.id).eq('workspace_id', ws).gte('first_seen_at', start.toISOString()).lt('first_seen_at', end.toISOString()) as any),
    count(admin.from('client_reviews').select('id', head).eq('client_id', client.id).eq('workspace_id', ws).in('status', ['posted', 'manual_copied']).gte('status_changed_at', start.toISOString()).lt('status_changed_at', end.toISOString()) as any),
    count(admin.from('client_reviews').select('id', head).eq('client_id', client.id).eq('workspace_id', ws).in('status', ['new', 'drafted', 'approved', 'posting', 'failed']) as any),
    rows(admin.from('gbp_snapshots').select('rating, review_count, captured_at').eq('client_id', client.id).eq('workspace_id', ws).in('status', ['ok', 'partial']).gte('captured_at', start.toISOString()).lt('captured_at', snapshotEnd.toISOString()).order('captured_at', { ascending: false }).limit(1)),
    rows(admin.from('agency_monthly_reports').select('summary').eq('client_id', client.id).eq('workspace_id', ws).eq('period_month', periodMonthDate(prevPeriod)).limit(1)),
  ])

  // Mốc tháng trước cho điểm sao / tổng đánh giá: số nhập tay, nếu không có thì số đã lưu trong báo cáo tháng trước
  const prevRaw = isValueReport(prevSaved[0]?.summary) ? (prevSaved[0].summary as ValueReport).raw : null
  const prevRating = prevM?.rating ?? prevRaw?.rating ?? null
  const prevTotal = prevM?.review_total ?? prevRaw?.reviewTotal ?? null
  const rating = curM?.rating ?? (snap[0]?.rating != null ? Number(snap[0].rating) : null)
  const total = curM?.review_total ?? (snap[0]?.review_count != null ? Number(snap[0].review_count) : null)

  // Bản đồ nhiệt mini cho từ khoá chính (trước/sau)
  let heat: HeatGrid | null = null
  if (rk.rank) {
    const m = mainKeyword(rk.rank)
    const id = m ? rk.ids.get(m.keyword) : null
    if (m && id?.cur) {
      const [after, before] = await Promise.all([loadPointsOf(admin, id.cur, ws), id.prev ? loadPointsOf(admin, id.prev, ws) : Promise.resolve(null)])
      if (after) heat = { keyword: m.keyword, size: after.size, after: after.ranks, before: before && before.size === after.size ? before.ranks : null }
    }
  }

  const roi = roiDefaultsFor(client.industry)
  const details = await loadDetails(admin, client.id, ws, start, end, rk.rank)

  return buildValueReport({
    details,
    period,
    clientName: client.name,
    now,
    partial,
    plan: plan.plan,
    actions: { cur: toActions(curM), prev: toActions(prevM) },
    reviews: { rating, total, prevRating, prevTotal, newCount, prevNewCount: null, replied, open },
    rank: rk.rank,
    heat,
    work: { ...workCur, prevTotal: workPrev.posts + workPrev.replies + workPrev.photos + workPrev.profileUpdates || null },
    roi: { avgOrderValue: settings?.avg_order_value_vnd ?? null, conversionRate: (settings?.conversion_pct ?? Math.round(roi.conversionRate * 100)) / 100 },
  })
}

// ── Việc 4: chi tiết bài đã đăng và đánh giá đã trả lời trong tháng ─────────
async function loadDetails(admin: Admin, clientId: string, workspaceId: string, from: Date, to: Date, rank: RankInput[] | null) {
  const a = from.toISOString()
  const b = to.toISOString()
  const [logs, contents, reviews] = await Promise.all([
    rows(admin.from('autopost_log').select('queue_id, created_at, gbp_search_url').eq('client_id', clientId).eq('workspace_id', workspaceId).eq('success', true).gte('created_at', a).lt('created_at', b).order('created_at', { ascending: true }).limit(200)),
    rows(admin.from('contents').select('published_at, topic, final_content, ai_content').eq('client_id', clientId).eq('workspace_id', workspaceId).eq('status', 'published').eq('channel', 'gbp_post').gte('published_at', a).lt('published_at', b).order('published_at', { ascending: true }).limit(200)),
    rows(admin.from('client_reviews').select('author_name, rating, review_text, final_reply, owner_reply, status_changed_at').eq('client_id', clientId).eq('workspace_id', workspaceId).in('status', ['posted', 'manual_copied']).gte('status_changed_at', a).lt('status_changed_at', b).order('status_changed_at', { ascending: true }).limit(200)),
  ])
  const queueIds = [...new Set(logs.map((l: any) => l.queue_id).filter(Boolean))]
  const captions = new Map<string, { caption: string | null; topic: string | null }>()
  if (queueIds.length) {
    for (const q of await rows(admin.from('autopost_queue').select('id, caption, topic').in('id', queueIds).eq('workspace_id', workspaceId))) captions.set(q.id, { caption: q.caption, topic: q.topic })
  }
  const posts: PostRow[] = []
  const seen = new Set<string>()
  for (const l of logs) {
    const c = l.queue_id ? captions.get(l.queue_id) : undefined
    posts.push({ at: l.created_at, text: c?.caption || c?.topic || null, url: l.gbp_search_url || null, source: 'autopost' })
    if (c?.caption) seen.add(c.caption.trim())
  }
  // Bài đăng tay qua hệ nội dung: bỏ qua nếu trùng nội dung với bài tự đăng (tránh đếm hai lần).
  for (const c of contents) {
    const text = c.final_content || c.ai_content || c.topic || null
    if (text && seen.has(String(text).trim())) continue
    posts.push({ at: c.published_at, text, url: null, source: 'content' })
  }
  const reviewRows: ReviewRow[] = reviews.map((r: any) => ({ at: r.status_changed_at, author: r.author_name, rating: r.rating, review: r.review_text, reply: r.final_reply || r.owner_reply }))
  return buildReportDetails({ posts, reviews: reviewRows, ranks: rank || [] })
}

// ── Link chia sẻ ────────────────────────────────────────────────────────────
export type ShareInfo = { token: string; url: string; expires_at: string }

/** Tạo (hoặc giữ nguyên nếu còn hạn) link chia sẻ của báo cáo ĐÃ GỬI. rotate=true: đổi link mới (thu hồi link cũ). */
export async function ensureShareLink(admin: Admin, reportId: string, origin: string, opts: { rotate?: boolean; now?: Date } = {}): Promise<ShareInfo | null> {
  const now = opts.now ?? new Date()
  const { data } = await admin.from('agency_monthly_reports').select('id, status, share_token, share_expires_at').eq('id', reportId).maybeSingle()
  const r = data as any
  if (!r || r.status !== 'sent') return null
  if (r.share_token && shareIsLive(r.share_expires_at, now) && !opts.rotate) return { token: r.share_token, url: reportShareUrl(origin, r.share_token), expires_at: r.share_expires_at }
  const token = newReportToken()
  const expires = shareExpiresAt(now).toISOString()
  const { error } = await admin.from('agency_monthly_reports').update({ share_token: token, share_expires_at: expires }).eq('id', reportId).eq('status', 'sent')
  if (error) throw error
  return { token, url: reportShareUrl(origin, token), expires_at: expires }
}

export async function currentShare(admin: Admin, reportId: string, origin: string, now = new Date()): Promise<ShareInfo | null> {
  const { data } = await admin.from('agency_monthly_reports').select('share_token, share_expires_at').eq('id', reportId).maybeSingle()
  const r = data as any
  if (!r?.share_token || !shareIsLive(r.share_expires_at, now)) return null
  return { token: r.share_token, url: reportShareUrl(origin, r.share_token), expires_at: r.share_expires_at }
}
