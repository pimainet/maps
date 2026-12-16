import { NextResponse, after } from 'next/server'
import { publicError } from '@/lib/api-error'
import { autoPostFeatureOn, authorizedAutopost, isUuid } from '@/lib/autopost/secret'
import { generateCaptionDraft } from '@/lib/autopost/write-caption'
import { parsePrepareMode, resolveGroup } from '@/lib/autopost/prepare-mode'
import { runPrepare } from '@/lib/autopost/prepare-run'
import { DONE_FOR_YOU_ENABLED } from '@/lib/features'
import { isDoneForYouWorkspace } from '@/lib/agency/server'
import { sendOpsAlert } from '@/lib/ops-alert'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Make gọi route này.
 * - {"limit":20} (không có mode): như cũ — tạo bài mới + giao bài đã duyệt.
 * - {"mode":"draft"}: chiều hôm trước — chỉ soạn bài cho cơ sở đến lượt trong 24 giờ tới, items luôn rỗng.
 * - {"mode":"post"}: 9:00 — chỉ giao bài đã duyệt, không tạo bài mới.
 * - thêm "group": "A"|"B"|"C"|"auto" để chỉ phục vụ một nhóm lịch (auto: draft = nhóm ngày mai, post/legacy = nhóm hôm nay).
 *   Cơ sở chưa gán nhóm vẫn được phục vụ như cũ, trừ khi gửi "include_ungrouped": false.
 */
export async function POST(req: Request) {
  if (!autoPostFeatureOn()) {
    return NextResponse.json({ error: 'Tính năng tự đăng bài đang tắt.' }, { status: 404 })
  }
  if (!process.env.AUTOPOST_SECRET) {
    return NextResponse.json({ error: 'Chưa đặt AUTOPOST_SECRET nên route này đang tắt.' }, { status: 503 })
  }
  if (!authorizedAutopost(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await req.json().catch(() => ({}))
    const parsed = parsePrepareMode(body?.mode)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const mode = parsed.mode
    const parsedGroup = resolveGroup(body?.group, mode)
    if (!parsedGroup.ok) return NextResponse.json({ error: parsedGroup.error }, { status: 400 })
    const group = parsedGroup.group
    const includeUngrouped = body?.include_ungrouped !== false
    const limit = Math.min(20, Math.max(1, Number(body?.limit) || 20))
    const onlyClient = isUuid(body?.client_id) ? body.client_id : null
    const topic = typeof body?.topic === 'string' ? body.topic : null
    const topicTags = Array.isArray(body?.topic_tags) ? body.topic_tags.filter((t: unknown) => typeof t === 'string') : []
    const { supabaseAdmin } = await import('@/lib/supabase/admin')

    const out = await runPrepare(
      {
        admin: supabaseAdmin,
        generateCaption: generateCaptionDraft,
        isStaffReviewWorkspace: async (ws) => DONE_FOR_YOU_ENABLED && (await isDoneForYouWorkspace(ws)),
      },
      { mode, limit, clientId: onlyClient, topic, topicTags, dueAheadHours: body?.due_within_hours, group, includeUngrouped },
    )

    // legacy: giữ đúng dạng trả về cũ {items} cho kịch bản Make đang chạy.
    if (mode === 'legacy') return NextResponse.json({ items: out.items })
    return NextResponse.json({ mode, group, items: out.items, drafted: out.drafted })
  } catch (error: any) {
    // Cảnh báo chạy SAU khi đã trả lời Make, không đổi phản hồi. Mặc định chỉ ghi log.
    const detail = String(error?.message || error).slice(0, 300)
    after(() => sendOpsAlert({ subject: 'Tự đăng bài: lượt chuẩn bị bài bị lỗi', lines: [detail] }).then(() => undefined))
    return NextResponse.json({ error: publicError(error) }, { status: 500 })
  }
}
