/**
 * Lõi của /api/autopost/prepare, tách khỏi route để test được với DB giả hoặc Postgres thử.
 * Xem prepare-mode.ts cho ý nghĩa ba chế độ legacy / draft / post.
 */
import { claimForPosting } from './queue'
import { nextSlotAt } from './approval-schedule'
import { clampDueAheadHours, inGroupRun, modePlan, needsHumanReview, type AutopostGroup, type PrepareMode } from './prepare-mode'

const BUCKET = 'client-photos'
const SIGNED_TTL = 24 * 60 * 60

export type CaptionDraft = { text: string; ok: boolean; issues: string[] }

export type CaptionInput = {
  name: string
  industry?: string | null
  area?: string | null
  brandVoice?: string | null
  topic?: string | null
  aiDescription?: string | null
  aiTags?: string[] | null
  previousCaptions: string[]
}

export type PrepareDeps = {
  admin: any
  generateCaption: (input: CaptionInput) => Promise<CaptionDraft>
  /** true nếu workspace thuộc gói Làm hộ (nhân viên duyệt trên /agency). */
  isStaffReviewWorkspace: (workspaceId: string) => Promise<boolean>
  /** Đồng hồ (test truyền giờ giả). */
  now?: () => Date
}

export type PrepareInput = {
  mode: PrepareMode
  limit: number
  clientId: string | null
  topic: string | null
  topicTags: string[]
  dueAheadHours?: unknown
  /** Chỉ phục vụ một nhóm lịch (null = không lọc, y hệt trước đây). */
  group?: AutopostGroup | null
  /** Khi có group: có phục vụ thêm cơ sở chưa gán nhóm không (mặc định có, để cơ sở chưa gán nhóm vẫn chạy như cũ). */
  includeUngrouped?: boolean
}

export type MakeItem = {
  queue_id: string
  client_name: string | null | undefined
  location_resource: string
  title: string
  summary: string
  cta_type: string
  cta_url: string | null
  photo_url: string
  gbp_category: string
}

export type DraftResult = { queue_id: string; client_id: string; status: 'needs_review' | 'captioned' | 'not_saved' }

export type PrepareOutput = { items: MakeItem[]; drafted: DraftResult[]; skipped: number }

/** Nhóm lịch của chính cơ sở (không phải nhóm của lượt gọi). Chưa gán / giá trị lạ -> null = lượt 9:00 kế tiếp. */
export function ownGroup(v: unknown): AutopostGroup | null {
  return v === 'A' || v === 'B' || v === 'C' ? v : null
}

export async function runPrepare(deps: PrepareDeps, input: PrepareInput): Promise<PrepareOutput> {
  const { admin } = deps
  const { mode, limit, clientId: onlyClient, topic, topicTags } = input
  const plan = modePlan(mode)
  const group = input.group ?? null
  const includeUngrouped = input.includeUngrouped !== false
  const items: MakeItem[] = []
  const drafted: DraftResult[] = []

  await admin.rpc('release_stale_autopost', { p_minutes: 120 })

  // Việc 3 (migration 044): chỉ ở chế độ mới (draft / post). Bài chủ cơ sở chưa duyệt khi đã qua lượt đăng của nó
  // thì bỏ lượt, trả ảnh về kho để cơ sở không bị chặn. Chế độ legacy không gọi, giữ nguyên hành vi cũ.
  let skipped = 0
  if (mode !== 'legacy') {
    const { data: n, error: skipErr } = await admin.rpc('skip_unapproved_autopost', {})
    if (skipErr) throw skipErr
    skipped = Number(n) || 0
  }
  const now = deps.now ? deps.now() : new Date()

  if (plan.createDrafts) {
    const pickArgs: Record<string, unknown> = {
      p_client_id: onlyClient,
      p_limit: limit,
      p_topic: topic,
      p_topic_tags: topicTags,
    }
    // Chỉ chế độ draft mới gửi tham số mới (cần migration 042). legacy giữ đúng lời gọi cũ để chạy được cả khi chưa có 042.
    if (mode === 'draft') pickArgs.p_due_ahead_hours = clampDueAheadHours(input.dueAheadHours)
    // Chỉ gửi tham số nhóm khi có nhóm (cần migration 043). Không có nhóm thì lời gọi giữ y như cũ.
    if (group) {
      pickArgs.p_group = group
      pickArgs.p_include_ungrouped = includeUngrouped
    }

    const { data: picked, error: pickErr } = await admin.rpc('pick_next_post', pickArgs)
    if (pickErr) throw pickErr
    const rows: any[] = Array.isArray(picked) ? picked : picked ? [picked] : []

    for (const row of rows) {
      const { data: client } = await admin
        .from('clients')
        .select(mode === 'draft' ? 'id, name, industry, area, brand_voice, autopost_review_mode, workspace_id, autopost_group' : 'id, name, industry, area, brand_voice, autopost_review_mode, workspace_id')
        .eq('id', row.client_id)
        .maybeSingle()

      // Gói Làm hộ: khách không duyệt, nhưng bài VẪN phải qua tay nhân viên (hàng đợi /agency) trước khi đăng.
      const staffReview = !!client?.workspace_id && (await deps.isStaffReviewWorkspace(client.workspace_id).catch(() => false))

      const { data: recent } = await admin
        .from('autopost_queue')
        .select('caption')
        .eq('client_id', row.client_id)
        .in('status', ['posted', 'captioned', 'needs_review', 'posting'])
        .not('caption', 'is', null)
        .order('created_at', { ascending: false })
        .limit(5)

      const previousCaptions = (recent || []).map((r: any) => r.caption).filter(Boolean)
      const captionBase = {
        name: client?.name || row.client_name || 'Doanh nghiệp',
        industry: client?.industry,
        area: client?.area,
        brandVoice: client?.brand_voice,
        topic: row.topic || topic,
        aiDescription: row.ai_description,
        aiTags: row.ai_tags,
      }
      const draft = await deps.generateCaption({ ...captionBase, previousCaptions })

      let voiceOk = draft.ok
      let retryIssues: string[] = []
      const { data: setRes, error: setErr } = await admin.rpc('set_post_caption', {
        p_queue_id: row.queue_id,
        p_caption: draft.text,
        p_max_similarity: 0.55,
        p_needs_review: needsHumanReview({ reviewMode: client?.autopost_review_mode, staffReview, voiceOk: draft.ok }),
      })
      if (setErr) throw setErr

      let finalCaption = draft.text
      let captionResult = setRes
      if (setRes && setRes.ok === false && setRes.reason === 'too_similar') {
        const retryDraft = await deps.generateCaption({ ...captionBase, previousCaptions: [...previousCaptions, draft.text] })
        const { data: setRes2, error: setErr2 } = await admin.rpc('set_post_caption', {
          p_queue_id: row.queue_id,
          p_caption: retryDraft.text,
          p_max_similarity: 0.55,
          p_needs_review: needsHumanReview({ reviewMode: client?.autopost_review_mode, staffReview, voiceOk: retryDraft.ok }),
        })
        if (setErr2) throw setErr2
        captionResult = setRes2
        finalCaption = retryDraft.text
        voiceOk = retryDraft.ok
        retryIssues = retryDraft.issues
      }

      if (!captionResult || captionResult.ok === false) {
        // Không lưu được caption: bài nằm ở 'picked' và sẽ được dọn sau 120 phút như cũ — không đẩy sang Make.
        drafted.push({ queue_id: row.queue_id, client_id: row.client_id, status: 'not_saved' })
        continue
      }
      if (!voiceOk) {
        const issues = captionResult === setRes ? draft.issues : retryIssues
        await admin
          .from('autopost_queue')
          .update({ last_error: ('Giọng thương hiệu cần xem lại: ' + issues.join('; ')).slice(0, 500) })
          .eq('id', row.queue_id)
      }
      const needsReview = needsHumanReview({ reviewMode: client?.autopost_review_mode, staffReview, voiceOk })
      if (mode === 'draft') {
        // Ghi lượt đăng mà bài được soạn cho, và ai duyệt: dùng để gửi / nhắc link và bỏ lượt khi quá giờ (044).
        // Lượt đăng lấy theo nhóm của CHÍNH cơ sở: lượt soạn không lọc nhóm (hoặc có cơ sở chưa gán nhóm đi kèm)
        // thì nhóm trong yêu cầu không phải nhóm của từng cơ sở. Cơ sở chưa gán nhóm: lượt 9:00 kế tiếp.
        const { error: slotErr } = await admin
          .from('autopost_queue')
          .update({ slot_at: nextSlotAt(now, ownGroup(client?.autopost_group)).toISOString(), approver: needsReview ? (staffReview ? 'staff' : 'owner') : null })
          .eq('id', row.queue_id)
        if (slotErr) throw slotErr
      }
      drafted.push({ queue_id: row.queue_id, client_id: row.client_id, status: needsReview ? 'needs_review' : 'captioned' })

      // Bài chờ duyệt tay không vào lượt đăng này. Chế độ draft không bao giờ giao bài cho Make:
      // bài không cần duyệt nằm ở 'captioned' và lên ở lượt post sáng hôm sau.
      if (needsReview || !plan.handToMake) continue

      if (!row.storage_path) continue
      const { data: signed, error: signErr } = await admin.storage
        .from(row.storage_bucket || BUCKET)
        .createSignedUrl(row.storage_path, SIGNED_TTL)
      if (signErr || !signed?.signedUrl) continue

      // Khoá bài (captioned -> posting) ngay trước khi giao cho Make để lần chạy lại không đăng trùng.
      if (!(await claimForPosting(admin, row.queue_id))) continue

      const title = (row.topic || finalCaption).split(/[.!\n]/)[0].slice(0, 80)
      items.push({
        queue_id: row.queue_id,
        client_name: row.client_name || client?.name,
        location_resource: row.location_resource,
        title,
        summary: finalCaption,
        cta_type: row.cta_type && row.cta_type !== 'NONE' ? row.cta_type : 'CALL',
        cta_url: row.cta_url || null,
        photo_url: signed.signedUrl,
        gbp_category: 'ADDITIONAL',
      })
    }
  }

  if (!plan.handToMake) return { items: [], drafted, skipped }

  // Các bài đã duyệt (captioned) đang chờ đăng — không tạo mới.
  let waitingQuery = admin
    .from('autopost_queue')
    .select('id, client_id, photo_id, caption, topic, cta_type, cta_url, workspace_id')
    .eq('status', 'captioned')
    .order('created_at', { ascending: true })
    // Có lọc nhóm thì lấy rộng hơn rồi lọc theo nhóm, để bài của nhóm khác không chiếm hết chỗ trong limit.
    .limit(group ? 500 : limit)
  if (onlyClient) waitingQuery = waitingQuery.eq('client_id', onlyClient)
  const { data: waitingRaw } = await waitingQuery
  let waiting: any[] = waitingRaw || []
  if (group && waiting.length) {
    // Bài đã duyệt của nhóm khác (ví dụ duyệt trễ, lỡ ngày nhóm) KHÔNG đăng hôm nay: chờ đúng ngày nhóm của nó.
    const ids = [...new Set(waiting.map((q) => q.client_id))]
    const { data: groupRows, error: groupErr } = await admin.from('clients').select('id, autopost_group').in('id', ids)
    if (groupErr) throw groupErr
    const groupOf = new Map<string, string | null>((groupRows || []).map((c: any) => [c.id, c.autopost_group ?? null]))
    waiting = waiting.filter((q) => groupOf.has(q.client_id) && inGroupRun(groupOf.get(q.client_id), group, includeUngrouped))
  }

  for (const q of waiting) {
    if (items.some((i) => i.queue_id === q.id)) continue
    if (items.length >= limit) break
    const { data: photo } = await admin
      .from('client_photos')
      .select('storage_path, storage_bucket, gbp_category, ai_description')
      .eq('id', q.photo_id)
      .maybeSingle()
    if (!photo?.storage_path) continue
    const { data: client } = await admin.from('clients').select('name, gbp_location_resource').eq('id', q.client_id).maybeSingle()
    const { data: conn } = await admin
      .from('google_connections')
      .select('gbp_location_resource')
      .eq('client_id', q.client_id)
      .eq('status', 'connected')
      .maybeSingle()
    const location = client?.gbp_location_resource || conn?.gbp_location_resource
    if (!location) continue
    const { data: signed } = await admin.storage.from(photo.storage_bucket || BUCKET).createSignedUrl(photo.storage_path, SIGNED_TTL)
    if (!signed?.signedUrl) continue
    if (!(await claimForPosting(admin, q.id))) continue
    items.push({
      queue_id: q.id,
      client_name: client?.name,
      location_resource: location,
      title: (q.topic || q.caption || '').split(/[.!\n]/)[0].slice(0, 80),
      summary: q.caption,
      cta_type: q.cta_type && q.cta_type !== 'NONE' ? q.cta_type : 'CALL',
      cta_url: q.cta_url || null,
      photo_url: signed.signedUrl,
      gbp_category: photo.gbp_category || 'ADDITIONAL',
    })
  }

  return { items, drafted, skipped }
}
