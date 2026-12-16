// Gom dữ liệu màn hình chủ quán (server). Gọi SAU khi đã kiểm tra quyền bằng JWT người dùng (getClientById + RLS);
// mọi truy vấn service role ở đây đều lọc theo client_id VÀ workspace_id của doanh nghiệp đó.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPlanState } from '@/lib/billing/server'
import { MONTHLY_PRICE_VND, PLAN_LABEL } from '@/lib/billing/plans'
import { stripPhoneNumbers } from '@/lib/content-phone'
import { AUTO_POST_ENABLED, PHOTO_GALLERY_ENABLED, RANK_GRID_ENABLED, REVIEW_INBOX_ENABLED } from '@/lib/features'
import { findGoogleConnection, itemsForBatch, openBatchForClient, photosByIds, signedPhotoUrl } from '@/lib/photos/service'
import {
  WORK_WINDOW_DAYS,
  buildValueLedger,
  computeReviewHealth,
  coverageSentence,
  standingSentence,
  type LedgerCounts,
  type ReviewRow,
} from './math'
import { fetchOwnerPerformance, periodLabels } from './performance'
import { roiDefaultsFor } from './price-list'
import { pickPriorityTask } from './assistant'
import { approvalPath, createApprovalToken } from '@/lib/autopost/approval-token'
import type { OwnerApproval, OwnerResults, OwnerStanding, OwnerViewData, TimelineItem } from './types'

type Admin = SupabaseClient
const DAY_MS = 86_400_000
/** Dữ liệu lấy từ Google (điểm, tên đối thủ…) chỉ hiển thị nếu được lấy trong vòng 30 ngày. */
const GOOGLE_CONTENT_MAX_AGE_DAYS = 30

const excerpt = (s: string | null | undefined, n = 220) => {
  const t = stripPhoneNumbers(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}

/** Bảng chưa có (migration chưa chạy) → coi như rỗng, không làm hỏng cả trang. */
async function rows<T = any>(q: PromiseLike<{ data: any; error: any }>): Promise<T[]> {
  const r = await q
  if (r.error) {
    if (r.error.code === '42P01' || r.error.code === 'PGRST205') return []
    throw r.error
  }
  return (r.data || []) as T[]
}

export async function loadOwnerView(admin: Admin, client: any, workspaceId: string, now = new Date()): Promise<OwnerViewData> {
  const clientId: string = client.id
  const since = new Date(now.getTime() - WORK_WINDOW_DAYS * DAY_MS).toISOString()
  const googleFresh = new Date(now.getTime() - GOOGLE_CONTENT_MAX_AGE_DAYS * DAY_MS).toISOString()

  const planState = await getPlanState(workspaceId)
  const monthlyPrice = planState.plan === 'free' ? 0 : MONTHLY_PRICE_VND[planState.plan]

  const [conn, batches, replies, reviewRows, posts, autoposts, tasksDone, scans, audits, waitingPosts, snapshots, draftedReviews, openTasks] = await Promise.all([
    findGoogleConnection(admin, clientId, workspaceId).catch(() => null),
    rows(admin.from('photo_gallery_batches').select('id').eq('client_id', clientId).eq('workspace_id', workspaceId).gte('updated_at', since).limit(200)),
    rows(
      admin
        .from('client_reviews')
        .select('id, author_name, rating, final_reply, owner_reply, status_changed_at, posted_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .in('status', ['posted', 'manual_copied'])
        .gte('status_changed_at', since)
        .order('status_changed_at', { ascending: false })
        .limit(200),
    ),
    rows<ReviewRow>(
      admin
        .from('client_reviews')
        .select('rating, first_seen_at, reviewed_at, reviewed_at_exact, status, owner_reply, posted_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .gte('first_seen_at', since)
        .limit(1000),
    ),
    rows(
      admin
        .from('contents')
        .select('id, topic, final_content, ai_content, published_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'published')
        .gte('published_at', since)
        .order('published_at', { ascending: false })
        .limit(100),
    ),
    rows(
      admin
        .from('autopost_log')
        .select('id, queue_id, created_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('success', true)
        .gte('created_at', since)
        .limit(100),
    ),
    rows(
      admin
        .from('tasks')
        .select('id, title, task_type, completed_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'done')
        .in('task_type', ['profile_update', 'description_update', 'photo', 'review'])
        .gte('completed_at', since)
        .order('completed_at', { ascending: false })
        .limit(200),
    ),
    RANK_GRID_ENABLED
      ? rows(
          admin
            .from('rank_scans')
            .select('id, keyword, center_rank, solv, completed_at')
            .eq('client_id', clientId)
            .eq('workspace_id', workspaceId)
            .in('status', ['done', 'partial'])
            .gte('completed_at', since)
            .order('completed_at', { ascending: false })
            .limit(200),
        )
      : Promise.resolve([] as any[]),
    rows(
      admin
        .from('audits')
        .select('id, created_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'finalized')
        .gte('created_at', since)
        .limit(50),
    ),
    rows(
      admin
        .from('contents')
        .select('id, topic, final_content, ai_content, created_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'waiting_approval')
        .order('created_at', { ascending: true })
        .limit(5),
    ),
    rows(
      admin
        .from('gbp_snapshots')
        .select('rating, review_count, captured_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .in('status', ['ok', 'partial'])
        .gte('captured_at', googleFresh)
        .order('captured_at', { ascending: false })
        .limit(1),
    ),
    // Trợ lý Bản đồ: phản hồi đánh giá đã soạn xong, chờ chủ cơ sở duyệt
    REVIEW_INBOX_ENABLED
      ? rows(
          admin
            .from('client_reviews')
            .select('id')
            .eq('client_id', clientId)
            .eq('workspace_id', workspaceId)
            .eq('status', 'drafted')
            .limit(50),
        )
      : Promise.resolve([] as any[]),
    // Trợ lý Bản đồ: việc đang mở của cơ sở
    rows(
      admin
        .from('tasks')
        .select('id, title, priority, due_date, created_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'pending')
        .limit(60),
    ),
  ])

  // Ảnh đã lên Google (qua API hoặc nhân viên đăng tay) trong kỳ
  const batchIds = batches.map((b: any) => b.id)
  const photoItems = batchIds.length
    ? (
        await rows(
          admin
            .from('photo_gallery_items')
            .select('id, photo_id, gbp_category, published_at, status')
            .eq('workspace_id', workspaceId)
            .in('batch_id', batchIds)
            .in('status', ['published', 'manual_done'])
            .gte('published_at', since)
            .order('published_at', { ascending: false })
            .limit(300),
        )
      )
    : []
  const thumbFor = new Map<string, string | null>()
  if (photoItems.length) {
    const firstIds = photoItems.slice(0, 12).map((i: any) => i.photo_id)
    const photos = await photosByIds(admin, firstIds).catch(() => new Map())
    for (const id of firstIds) {
      const p = photos.get(id)
      thumbFor.set(id, p ? await signedPhotoUrl(admin, p, 3600).catch(() => null) : null)
    }
  }

  // Bài tự đăng không gắn với bài viết (tránh đếm trùng với contents đã đăng)
  let autopostOnly = 0
  if (autoposts.length) {
    const qids = autoposts.map((a: any) => a.queue_id).filter(Boolean)
    const queues = qids.length ? await rows(admin.from('autopost_queue').select('id, content_id').in('id', qids).eq('workspace_id', workspaceId)) : []
    const withContent = new Set(queues.filter((q: any) => q.content_id).map((q: any) => q.id))
    autopostOnly = autoposts.filter((a: any) => !withContent.has(a.queue_id)).length
  }

  const profileTasks = tasksDone.filter((t: any) => t.task_type === 'profile_update' || t.task_type === 'description_update')
  const photoTasks = PHOTO_GALLERY_ENABLED ? [] : tasksDone.filter((t: any) => t.task_type === 'photo')
  const reviewTasks = REVIEW_INBOX_ENABLED ? [] : tasksDone.filter((t: any) => t.task_type === 'review')

  const counts: LedgerCounts = {
    photo: photoItems.length + photoTasks.length,
    review_reply: replies.length + reviewTasks.length,
    post: posts.length + autopostOnly,
    profile_update: profileTasks.length,
    rank_check: scans.length,
    audit: audits.length,
  }
  const ledger = buildValueLedger(counts, monthlyPrice)

  // Dòng thời gian "Việc đã làm" có bằng chứng
  const timeline: TimelineItem[] = []
  for (const i of photoItems) {
    timeline.push({ id: `ph-${i.id}`, kind: 'photo', at: i.published_at, title: 'Đăng 1 ảnh mới lên Google Maps', thumb: thumbFor.get(i.photo_id) ?? null })
  }
  for (const t of photoTasks) timeline.push({ id: `pt-${t.id}`, kind: 'photo', at: t.completed_at, title: t.title || 'Cập nhật ảnh trên hồ sơ' })
  for (const r of replies) {
    timeline.push({
      id: `rv-${r.id}`,
      kind: 'review_reply',
      at: r.posted_at || r.status_changed_at,
      title: `Phản hồi đánh giá của ${r.author_name ? excerpt(r.author_name, 40) : 'khách'}`,
      detail: excerpt(r.final_reply || r.owner_reply) || null,
      rating: r.rating ?? null,
    })
  }
  for (const t of reviewTasks) timeline.push({ id: `rt-${t.id}`, kind: 'review_reply', at: t.completed_at, title: t.title || 'Phản hồi đánh giá' })
  for (const p of posts) {
    timeline.push({ id: `po-${p.id}`, kind: 'post', at: p.published_at, title: p.topic ? `Đăng bài: ${excerpt(p.topic, 80)}` : 'Đăng 1 bài mới lên hồ sơ', detail: excerpt(p.final_content || p.ai_content) || null })
  }
  for (const t of profileTasks) timeline.push({ id: `pu-${t.id}`, kind: 'profile_update', at: t.completed_at, title: t.title || 'Cập nhật thông tin cơ sở' })
  for (const s of scans) timeline.push({ id: `rk-${s.id}`, kind: 'rank_check', at: s.completed_at, title: `Khảo sát vị trí khi khách tìm “${excerpt(s.keyword, 60)}”` })
  for (const a of audits) timeline.push({ id: `au-${a.id}`, kind: 'audit', at: a.created_at, title: 'Kiểm tra toàn bộ hồ sơ Google' })
  timeline.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  // Chờ bạn duyệt
  const approvals: OwnerApproval[] = waitingPosts.map((p: any) => ({
    kind: 'post' as const,
    id: p.id,
    title: p.topic ? excerpt(p.topic, 90) : 'Bài đăng mới',
    preview: excerpt(p.final_content || p.ai_content, 320),
    createdAt: p.created_at,
  }))
  if (AUTO_POST_ENABLED) {
    const pendingAuto = await rows(
      admin
        .from('autopost_queue')
        .select('id, caption, photo_id, created_at')
        .eq('client_id', clientId)
        .eq('workspace_id', workspaceId)
        .eq('status', 'needs_review')
        .order('created_at', { ascending: true })
        .limit(5),
    ).catch(() => [] as any[])
    for (const q of pendingAuto) {
      let photoUrl: string | null = null
      if (q.photo_id) {
        const p = (await photosByIds(admin, [q.photo_id]).catch(() => new Map())).get(q.photo_id)
        photoUrl = p ? await signedPhotoUrl(admin, p, 3600).catch(() => null) : null
      }
      const token = createApprovalToken(q.id, clientId)
      approvals.push({
        kind: 'autopost',
        id: q.id,
        caption: q.caption || '',
        photoUrl,
        approvalPath: token ? approvalPath(token) : null,
        createdAt: q.created_at,
      })
    }
  }

  if (PHOTO_GALLERY_ENABLED) {
    const batch = await openBatchForClient(admin, clientId).catch(() => null)
    if (batch && batch.workspace_id === workspaceId) {
      const items = (await itemsForBatch(admin, batch.id).catch(() => [])).filter((i: any) => i.status === 'proposed')
      if (items.length) {
        const photos = await photosByIds(admin, items.slice(0, 4).map((i: any) => i.photo_id)).catch(() => new Map())
        const thumbs: string[] = []
        for (const i of items.slice(0, 4)) {
          const p = photos.get(i.photo_id)
          const url = p ? await signedPhotoUrl(admin, p, 3600).catch(() => null) : null
          if (url) thumbs.push(url)
        }
        approvals.unshift({ kind: 'photos', batchId: batch.id, count: items.length, thumbs, proposedAt: batch.proposed_at ?? null })
      }
    }
  }

  // Kết quả từ Google
  let results: OwnerResults = { state: 'not_connected' }
  if (conn) {
    const perf = await fetchOwnerPerformance(conn, client.gbp_location_resource || conn.gbp_location_resource, now)
    results = perf.ok
      ? { state: 'connected', current: perf.current, previous: perf.previous, daysWithData: perf.daysWithData, ...periodLabels(perf.periods) }
      : { state: 'unavailable', reason: perf.reason }
  }

  // Đánh giá
  const snap = snapshots[0] as any
  const health = computeReviewHealth(reviewRows, now)
  const reviews =
    snap || reviewRows.length
      ? { rating: snap?.rating != null ? Number(snap.rating) : null, total: snap?.review_count ?? null, ratingAsOf: snap?.captured_at ?? null, health }
      : null

  // Vị trí trên bản đồ (chỉ lần khảo sát trong 30 ngày)
  let standing: OwnerStanding[] | null = null
  if (RANK_GRID_ENABLED && scans.length) {
    const latestByKw = new Map<string, any>()
    for (const s of scans) if (s.completed_at >= googleFresh && !latestByKw.has(s.keyword)) latestByKw.set(s.keyword, s)
    const picked = [...latestByKw.values()].slice(0, 3)
    standing = []
    for (const s of picked) {
      const comps = await rows(
        admin
          .from('rank_scan_competitors')
          .select('title, rating, reviews_count, arp, solv, is_target')
          .eq('scan_id', s.id)
          .eq('workspace_id', workspaceId)
          .order('solv', { ascending: false, nullsFirst: false })
          .limit(8),
      )
      const others = comps.filter((c: any) => !c.is_target).slice(0, 3)
      const you = comps.find((c: any) => c.is_target)
      const rivals = [...others, ...(you ? [you] : [])].map((c: any) => ({
        name: c.is_target ? client.name : excerpt(c.title, 60) || 'Một cơ sở gần đây',
        rating: c.rating != null ? Number(c.rating) : null,
        reviews: c.reviews_count ?? null,
        rank: c.arp != null ? Math.max(1, Math.round(Number(c.arp))) : null,
        isYou: Boolean(c.is_target),
      }))
      standing.push({
        keyword: s.keyword,
        rank: s.center_rank ?? null,
        sentence: standingSentence(s.keyword, s.center_rank ?? null),
        coverage: coverageSentence(s.solv != null ? Number(s.solv) : null),
        scannedAt: s.completed_at,
        rivals,
      })
    }
    if (!standing.length) standing = null
  }

  const roi = roiDefaultsFor(client.industry)
  return {
    demo: false,
    generatedAt: now.toISOString(),
    client: { id: clientId, name: client.name, industry: client.industry ?? null, area: client.area ?? null },
    plan: { key: planState.plan, label: PLAN_LABEL[planState.plan], monthlyPrice },
    results,
    ledger,
    roiDefaults: { key: roi.key, label: roi.label, conversionRate: roi.conversionRate, avgOrderValue: roi.avgOrderValue },
    approvals,
    timeline: timeline.slice(0, 40),
    reviews,
    standing,
    assistant: { reviewsToApprove: draftedReviews.length, priorityTask: pickPriorityTask(openTasks) },
  }
}
