import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { askClaude } from '@/lib/claude'
import { createTasks, getClientById, findClientInWorkspace, findPlanInWorkspace, getTasks, getActiveCycle, openCycle, updateCycle } from '@/lib/db'
import { TASKS_FROM_PLAN_PROMPT } from '@/lib/prompts'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { getEntitlements, unlockedTaskIds } from '@/lib/billing/server'
import { checkAiRateLimit, recordAiUsage } from '@/lib/rate-limit'
import { autoWriteContentBatch } from '@/lib/write-content'
import { TASK_TYPES, normalizeTaskType } from '@/lib/task-types'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { shapePlanTasks } from '@/lib/photos/plan-tasks'
import { isValidIsoDate, readJsonObject } from '@/lib/request-body'
import {
  getClientProgress,
  filterDuplicateTasks,
} from '@/lib/client-memory'

export const maxDuration = 300
export const runtime = 'nodejs'

type TaskItem = {
  title?: string
  description?: string
  task_type?: string
  priority?: string
  due_date?: string
}

function extractJsonArray(raw: string): string {
  let s = (raw || '').trim()
  if (!s) throw new Error('AI trả về chuỗi rỗng')

  s = s.replace(/^```(?:json|JSON)?\s*/i, '').replace(/\s*```$/i, '').trim()

  const start = s.indexOf('[')
  const end = s.lastIndexOf(']')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Không tìm thấy JSON array trong phản hồi AI')
  }
  s = s.slice(start, end + 1)
  s = s.replace(/,\s*([\]}])/g, '$1')
  return s
}

function parseTasksJson(raw: string): TaskItem[] {
  const cleaned = extractJsonArray(raw)
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch (e: any) {
    throw new Error(`JSON.parse thất bại: ${e?.message || e}`)
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Kết quả AI không phải là danh sách (array)')
  }
  return parsed as TaskItem[]
}

const VALID_PRIORITIES = ['low', 'medium', 'high']

const AUTO_WRITE_COUNT = 1

const REPAIR_PROMPT = `Bạn nhận được phản hồi sau đây từ một model khác. Hãy CHỈ trả về một JSON array hợp lệ chứa các task, không markdown, không giải thích.

Mỗi phần tử phải có đúng các key: title, description, task_type, priority, due_date.
task_type chỉ được: ${TASK_TYPES.join(' | ')}
priority chỉ được: low | medium | high
due_date dạng YYYY-MM-DD

Phản hồi gốc:
`

export async function POST(req: Request) {
  try {
    const workspaceId = await requireActiveWorkspaceId()
    // "tasks-generate-from-plan" dùng limit riêng, rộng hơn 1 chút vì
    // endpoint này còn tự động viết bài (auto-write) sau khi sinh task
    // — tức có thể kéo theo thêm nhiều lượt gọi Claude nữa.
    const { userId } = await checkAiRateLimit(workspaceId, 'tasks-generate-from-plan')
    const parsedBody = await readJsonObject(req)
    if (!parsedBody.ok) {
      return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status })
    }
    const body = parsedBody.value
    const client_id = body.client_id
    const plan_id = typeof body.plan_id === 'string' ? body.plan_id : undefined
    const business_name = typeof body.business_name === 'string' ? body.business_name : ''
    const industry = typeof body.industry === 'string' ? body.industry : ''
    const area = typeof body.area === 'string' ? body.area : ''
    const plan_result = body.plan_result
    const start_date = body.start_date

    if (typeof client_id !== 'string' || !client_id.trim() ||
        typeof plan_result !== 'string' || !plan_result.trim()) {
      return NextResponse.json(
        { error: 'Thiếu client_id hoặc plan_result' },
        { status: 400 }
      )
    }
    if (plan_result.length > 50_000) {
      return NextResponse.json({ error: 'Nội dung kế hoạch quá dài.' }, { status: 400 })
    }
    if (plan_id !== undefined && plan_id !== null && typeof plan_id !== 'string') {
      return NextResponse.json({ error: 'plan_id không hợp lệ.' }, { status: 400 })
    }
    if (body.force_new_cycle !== undefined && typeof body.force_new_cycle !== 'boolean') {
      return NextResponse.json({ error: 'force_new_cycle phải là boolean.' }, { status: 400 })
    }
    if (start_date !== undefined && start_date !== null && !isValidIsoDate(start_date)) {
      return NextResponse.json({ error: 'start_date không hợp lệ.' }, { status: 400 })
    }

    const clientExists = await findClientInWorkspace(client_id, workspaceId)
    if (!clientExists) {
      return NextResponse.json({ error: 'Không tìm thấy khách hàng trong workspace hiện tại.' }, { status: 404 })
    }
    let planText = plan_result as string
    if (plan_id) {
      const plan = await findPlanInWorkspace(plan_id, client_id, workspaceId)
      if (!plan) {
        return NextResponse.json({ error: 'Không tìm thấy kế hoạch của khách hàng trong workspace hiện tại.' }, { status: 404 })
      }
      // Luôn dùng bản kế hoạch ĐẦY ĐỦ đã lưu (client chỉ nhận bản đã cắt theo gói, không được dùng bản đó để chia việc).
      const { data: full } = await supabaseAdmin.from('plans').select('plan_result').eq('id', plan_id).eq('workspace_id', workspaceId).maybeSingle()
      if (full?.plan_result) planText = full.plan_result
    }

    const forceNewCycle = body.force_new_cycle === true
    let cycle = await getActiveCycle(client_id, workspaceId)
    if (cycle && plan_id && cycle.plan_id && cycle.plan_id !== plan_id && !forceNewCycle) {
      // Sinh task từ plan khác trong khi cycle đang gắn plan cũ
      return NextResponse.json(
        {
          error:
            'Đang có chu kỳ active gắn lộ trình khác. Dùng lộ trình của chu kỳ hiện tại, hoặc mở chu kỳ mới (force_new_cycle) trước.',
          code: 'CYCLE_PLAN_MISMATCH',
          active_cycle: cycle,
        },
        { status: 409 }
      )
    }

    const effectiveStartDate =
      typeof start_date === 'string' ? start_date : new Date().toISOString().slice(0, 10)

    // Bộ nhớ vận hành
    let progress_context = ''
    let progress: Awaited<ReturnType<typeof getClientProgress>> | null = null
    try {
      progress = await getClientProgress(client_id, workspaceId)
      progress_context = progress.summary_text
    } catch (e: any) {
      console.error('getClientProgress tasks:', e?.message)
      progress_context =
        '### Tiến độ đã ghi nhận trong hệ thống\n- Không lấy được tiến độ.'
    }

    const photoGuidance = PHOTO_GALLERY_ENABLED
      ? 'Kho ảnh Maps đang bật: KHÔNG tạo việc loại "photo". Việc gửi ảnh, duyệt và đăng lên thư viện Google Maps do hệ thống lo (link gửi ảnh + duyệt Zalo). Tập trung các loại việc khác.'
      : ''
    const prompt = TASKS_FROM_PLAN_PROMPT.replaceAll(
      '{{business_name}}',
      business_name || ''
    )
      .replaceAll('{{industry}}', industry || '')
      .replaceAll('{{area}}', area || '')
      .replaceAll('{{start_date}}', effectiveStartDate)
      .replaceAll('{{plan_result}}', planText)
      .replaceAll('{{progress_context}}', progress_context)
      .replaceAll('{{photo_gallery_guidance}}', photoGuidance)

    let raw = await askClaude(prompt, { maxTokens: 4096, temperature: 0.2 })
    // Count the paid AI attempt even when the response cannot be parsed. If this
    // is delayed until after parsing, malformed responses bypass the quota.
    await recordAiUsage(workspaceId, 'tasks-generate-from-plan', userId)

    let tasks: TaskItem[]
    let parseError: string | null = null
    try {
      tasks = parseTasksJson(raw)
    } catch (err: any) {
      parseError = err?.message || String(err)
      try {
        const repaired = await askClaude(REPAIR_PROMPT + raw, {
          maxTokens: 4096,
          temperature: 0,
        })
        raw = repaired
        tasks = parseTasksJson(repaired)
        parseError = null
      } catch (err2: any) {
        return NextResponse.json(
          {
            error:
              'AI trả về dữ liệu không đúng định dạng JSON, không thể tạo danh sách việc tự động.',
            detail: parseError,
            repair_error: err2?.message || String(err2),
            raw_output: raw,
          },
          { status: 502 }
        )
      }
    }

    const normalized = tasks
      .filter((t) => t && typeof t.title === 'string' && t.title.trim())
      .map((t) => ({
        title: t.title!.trim(),
        description: typeof t.description === 'string' ? t.description.trim() : undefined,
        task_type: normalizeTaskType(t.task_type),
        priority: VALID_PRIORITIES.includes(t.priority || '')
          ? t.priority!
          : 'medium',
        due_date: isValidIsoDate(t.due_date) ? t.due_date : undefined,
      }))

    // Dedup với task đã có trong DB (mọi status)
    const existingTasks = (await getTasks({ clientId: client_id, workspaceId })) || []
    const existingForDedup = existingTasks.map((t: any) => ({
      title: t.title || '',
      task_type: t.task_type,
      status: t.status,
    }))
    // Cũng coi chủ đề content đã có như "đã có việc content"
    if (progress?.contents_done?.length) {
      for (const c of progress.contents_done) {
        existingForDedup.push({
          title: c.topic,
          task_type: 'content',
          status: c.status,
        })
      }
    }

    const { kept: afterDedup, skipped } = filterDuplicateTasks(normalized, existingForDedup)
    const shaped = shapePlanTasks(afterDedup, { photoGalleryOn: PHOTO_GALLERY_ENABLED })
    const kept = shaped.kept

    if (kept.length === 0) {
      return NextResponse.json({
        items: [],
        skipped_duplicates: skipped.length,
        auto_written: 0,
        message:
          skipped.length > 0
            ? `AI đề xuất ${skipped.length} việc nhưng tất cả đều trùng việc/bài đã có — không tạo thêm.`
            : 'AI không sinh ra việc nào hợp lệ',
        error:
          skipped.length === 0
            ? 'AI không sinh ra việc nào hợp lệ'
            : undefined,
      }, { status: skipped.length > 0 ? 200 : 502 })
    }

    const created = await createTasks(
      kept.map((t) => ({
        client_id,
        plan_id,
        title: t.title,
        description: t.description,
        task_type: t.task_type,
        priority: t.priority,
        due_date: t.due_date,
        workspace_id: workspaceId,
      }))
    )

    // Do not leave an empty active cycle behind if AI generation or parsing fails.
    if (!cycle) {
      cycle = await openCycle({
        client_id,
        workspace_id: workspaceId,
        plan_id: plan_id || null,
      })
    }

    let autoWritten: any[] = []
    let autoWriteError: string | null = null
    try {
      const client = await getClientById(client_id, workspaceId)
      const clientInfo = {
        name: client?.name || business_name,
        industry: client?.industry || industry,
        area: client?.area || area,
        brand_voice: client?.brand_voice,
        phone: client?.phone,
        notes: client?.notes,
      }

      autoWritten = await autoWriteContentBatch(
        client_id,
        workspaceId,
        AUTO_WRITE_COUNT,
        plan_id ?? null,
        // chỉ viết cho các việc vừa tạo ở lần này, không đụng việc tồn đọng cũ
        { clientInfo, onlyTaskIds: (created || []).map((t: any) => t.id) }
      )
    } catch (err: any) {
      autoWriteError = err?.message || String(err)
      console.error('Auto write content error:', autoWriteError)
    }

    const writtenCount = autoWritten.filter((r) => !r.skipped).length
    const writeErrors = autoWritten
      .filter((r) => r.reason === 'error')
      .map((r) => ({ task_id: r.task_id, title: r.title, error: r.error }))

    if (writeErrors.length && !autoWriteError) {
      autoWriteError = writeErrors.map((e) => e.error).join('; ')
    }

    const parts = [`Đã tạo ${created.length} việc mới`]
    if (skipped.length > 0) {
      parts.push(`bỏ qua ${skipped.length} việc trùng lịch sử`)
    }
    if (writtenCount > 0) {
      parts.push(`tự viết ${writtenCount} bài vào Chờ duyệt`)
    } else if (autoWriteError) {
      parts.push(`tự viết bài lỗi: ${autoWriteError}`)
    }

    if (cycle?.id && plan_id) {
      try {
        await updateCycle(cycle.id, workspaceId, { plan_id })
      } catch {
        /* ignore */
      }
    }

    // Gói miễn phí: chỉ trả các việc được mở; phần còn lại vẫn lưu, mở ra khi nâng cấp.
    const entT = await getEntitlements(workspaceId)
    const openT = await unlockedTaskIds(workspaceId, plan_id ?? null, entT.taskLimit)
    const visibleItems = openT ? (created as any[]).filter((t) => openT.has(t.id)) : created
    return NextResponse.json({
      items: visibleItems,
      locked_count: (created as any[]).length - (visibleItems as any[]).length,
      skipped_duplicates: skipped.length,
      skipped_titles: skipped.map((s) => s.title),
      auto_written: writtenCount,
      auto_write_error: autoWriteError,
      auto_write_details: autoWritten,
      cycle,
      message: parts.join('; '),
    })
  } catch (error: any) {
    const status = error.message?.includes('Unauthorized')
      ? 401
      : error.message?.includes('NoWorkspace')
        ? 409
        : error.message?.includes('RateLimited')
          ? 429
          : 500
    return NextResponse.json({ error: publicError(error) }, { status })
  }
}
