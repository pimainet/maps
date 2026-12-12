import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import {
  getContentById,
  getTaskById,
  updateContentStatus,
  updateTaskStatus,
  getLatestContentHistory,
  saveContentHistory,
} from '@/lib/db'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { autoWriteContentBatch } from '@/lib/write-content'
import { hasPhoneNumber, PHONE_REJECT_MESSAGE, stripPhoneNumbers } from '@/lib/content-phone'
import { isUuid } from '@/lib/autopost/secret'
import { postPhotosFor, savePostPhoto } from '@/lib/photos/post-photos'

export const maxDuration = 300
export const runtime = 'nodejs'

const ALLOWED_STATUS = ['drafted', 'waiting_approval', 'approved', 'published']

function parseEditNote(editNote: string | null | undefined) {
  if (!editNote) return { serp_analysis: '', ai_draft: '', critic_feedback: '' }
  try {
    const parsed = JSON.parse(editNote)
    return {
      serp_analysis: parsed.serp_analysis || '',
      ai_draft: parsed.ai_draft || '',
      critic_feedback: parsed.critic_feedback || '',
    }
  } catch {
    return { serp_analysis: '', ai_draft: '', critic_feedback: '' }
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const { id } = await params
    const content = await getContentById(id, workspaceId)
    const history = await getLatestContentHistory(id, workspaceId)

    const { serp_analysis, ai_draft, critic_feedback } = parseEditNote(history?.edit_note)
    const aiContent = history?.ai_version || ai_draft
    const finalContent = history?.human_edited_version || history?.ai_version || ''
    const photos = await postPhotosFor(content, { text: finalContent || aiContent || '' }, workspaceId)

    return NextResponse.json({
      ...content,
      ai_content: aiContent,
      final_content: finalContent,
      serp_analysis,
      critic_feedback,
      ...photos,
    })
  } catch (error: any) {
    const status = error.message?.includes('Unauthorized')
      ? 401
      : error.message?.includes('NoWorkspace')
        ? 409
        : 404
    return NextResponse.json({ error: publicError(error) }, { status })
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const { id } = await params
    const body = await req.json()

    let updatedStatus = null
    const hasFinalContent = typeof body.final_content === 'string'

    // Chỉ đổi ảnh đi kèm bài: không đụng nội dung / trạng thái.
    if (body.photo_id !== undefined && !hasFinalContent && body.status === undefined) {
      if (body.photo_id !== null && !isUuid(body.photo_id)) {
        return NextResponse.json({ error: 'Ảnh không hợp lệ.' }, { status: 400 })
      }
      const current = await getContentById(id, workspaceId)
      const r = await savePostPhoto(id, current.client_id, workspaceId, body.photo_id)
      if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
      return NextResponse.json({ photo_saved: r.saved, photo_id: body.photo_id })
    }

    if (hasFinalContent && hasPhoneNumber(body.final_content)) {
      return NextResponse.json({ error: PHONE_REJECT_MESSAGE }, { status: 400 })
    }

    let existingContent: any = null
    let latestHistory: any = null
    if (body.status !== undefined) {
      if (!ALLOWED_STATUS.includes(body.status)) {
        return NextResponse.json(
          { error: `status không hợp lệ. Chỉ chấp nhận: ${ALLOWED_STATUS.join(', ')}` },
          { status: 400 }
        )
      }

      // published = xác nhận đã đăng trên Google → bắt buộc có nội dung
      if (body.status === 'published') {
        existingContent = await getContentById(id, workspaceId)
        latestHistory = await getLatestContentHistory(id, workspaceId)
        const text =
          (hasFinalContent && body.final_content.trim()) ||
          latestHistory?.human_edited_version ||
          latestHistory?.ai_version ||
          ''
        if (!text.trim()) {
          return NextResponse.json(
            {
              error:
                'Chưa có nội dung bài để đánh dấu đã đăng. Hãy lưu/duyệt bài trước khi xác nhận đăng trên Google.',
            },
            { status: 400 }
          )
        }
      }

    }

    // Persist the exact text before changing the status. Otherwise a history
    // write failure could leave a stale draft marked approved/published.
    if (hasFinalContent || body.status === 'published') {
      existingContent ||= await getContentById(id, workspaceId)
      latestHistory ||= await getLatestContentHistory(id, workspaceId)
      const note =
        body.status === 'published'
          ? `Xác nhận đã đăng trên Google Maps · ${new Date().toISOString()}`
          : body.status === 'approved'
            ? 'Chỉnh sửa và duyệt bài'
            : 'Lưu chỉnh sửa thủ công'

      await saveContentHistory({
        content_id: id,
        client_id: existingContent.client_id,
        ai_version: latestHistory?.ai_version ?? '',
        human_edited_version: hasFinalContent
          ? body.final_content
          : stripPhoneNumbers(latestHistory?.human_edited_version || latestHistory?.ai_version || ''),
        edit_note: note,
        workspace_id: workspaceId,
      })
    }

    if (body.status !== undefined) {
      updatedStatus = await updateContentStatus(id, body.status, workspaceId)
    }

    // Bài đã đăng thì việc tương ứng phải xong, nếu không dashboard và "Việc cần làm" vẫn báo chưa hoàn thành.
    if (body.status === 'published') {
      try {
        const taskId = (updatedStatus || existingContent)?.task_id
        if (taskId) await updateTaskStatus(taskId, 'done', workspaceId)
      } catch (err: any) {
        console.error('Không cập nhật được việc sau khi đánh dấu đã đăng:', err?.message)
      }
    }

    if (!updatedStatus && !hasFinalContent) {
      return NextResponse.json(
        { error: 'Không có dữ liệu để cập nhật' },
        { status: 400 }
      )
    }

    // ===== KHI DUYỆT BÀI → TỰ VIẾT THÊM 1 BÀI MỚI =====
    let nextAutoWrite: any = null
    let nextAutoWriteError: string | null = null
    if (body.status === 'approved') {
      try {
        const content = updatedStatus || (await getContentById(id, workspaceId))
        // Chỉ viết tiếp trong CÙNG kế hoạch với bài vừa duyệt; không rõ kế hoạch thì không tự viết.
        const approvedTask = content.task_id
          ? await getTaskById(content.task_id, workspaceId).catch(() => null)
          : null
        if (approvedTask) {
          const results = await autoWriteContentBatch(
            content.client_id,
            workspaceId,
            1,
            approvedTask.plan_id ?? null
          )
          nextAutoWrite = results
          const failed = results.find((r: any) => r.reason === 'error')
          if (failed) nextAutoWriteError = failed.error
        }
      } catch (err: any) {
        nextAutoWriteError = err?.message || String(err)
        console.error('Auto write after approve error:', nextAutoWriteError)
      }
    }

    const finalContent = await getContentById(id, workspaceId)
    return NextResponse.json({
      ...finalContent,
      next_auto_write: nextAutoWrite,
      next_auto_write_error: nextAutoWriteError,
    })
  } catch (error: any) {
    const status = error.message?.includes('Unauthorized')
      ? 401
      : error.message?.includes('NoWorkspace')
        ? 409
        : 500
    return NextResponse.json({ error: publicError(error) }, { status })
  }
}
