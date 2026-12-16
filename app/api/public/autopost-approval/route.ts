// Link duyệt bài tự đăng cho chủ cơ sở (không đăng nhập): /p/<token>.
// GET  ?token=...                          -> bài đang chờ duyệt của đúng cơ sở đó (ảnh + caption)
// POST { token, action: 'approve' | 'reject', caption? }
// Token tự ký, có hạn, gắn với 1 bài + 1 cơ sở (lib/autopost/approval-token.ts). Không cần migration.
import { NextResponse } from 'next/server'
import { AUTO_POST_ENABLED } from '@/lib/features'
import {
  CAPTION_MAX,
  CAPTION_MIN,
  decideOwnerAction,
  ownerPostState,
  verifyApprovalToken,
} from '@/lib/autopost/approval-token'
import { hasPhoneNumber, PHONE_REJECT_MESSAGE } from '@/lib/content-phone'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const INVALID = { error: 'Link không hợp lệ. Nhờ người gửi gửi lại link giúp anh/chị nhé.' }
const EXPIRED = { error: 'Link đã hết hạn. Nhờ người gửi tạo link mới giúp anh/chị nhé.' }

function off() {
  if (!AUTO_POST_ENABLED) return NextResponse.json({ error: 'Tính năng duyệt bài đang tắt.' }, { status: 404 })
  return null
}

function tokenError(reason: 'invalid' | 'expired' | 'unavailable') {
  if (reason === 'expired') return NextResponse.json(EXPIRED, { status: 410 })
  if (reason === 'unavailable') return NextResponse.json({ error: 'Link duyệt đang tạm tắt.' }, { status: 503 })
  return NextResponse.json(INVALID, { status: 404 })
}

async function loadItem(token: unknown) {
  const v = verifyApprovalToken(token)
  if (!v.ok) return { error: tokenError(v.reason) }
  const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
  const { data: q, error } = await admin
    .from('autopost_queue')
    .select('id, client_id, photo_id, caption, status, created_at, last_error')
    .eq('id', v.claims.queueId)
    .eq('client_id', v.claims.clientId)
    .maybeSingle()
  if (error) throw error
  if (!q) return { error: NextResponse.json(INVALID, { status: 404 }) }
  return { admin, q: q as any, exp: v.claims.exp }
}

async function view(admin: any, q: any, exp: number) {
  const [{ data: client }, photoRes] = await Promise.all([
    admin.from('clients').select('name').eq('id', q.client_id).maybeSingle(),
    q.photo_id
      ? admin.from('client_photos').select('storage_bucket, storage_path, original_path, ai_description').eq('id', q.photo_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const photo = photoRes?.data
  let photoUrl: string | null = null
  const path = photo?.storage_path || photo?.original_path
  if (path) {
    const { data: signed } = await admin.storage.from(photo.storage_bucket || 'client-photos').createSignedUrl(path, 1800)
    photoUrl = signed?.signedUrl || null
  }
  return {
    business: client?.name || '',
    expires_at: new Date(exp * 1000).toISOString(),
    post: {
      id: q.id,
      caption: q.caption || '',
      state: ownerPostState(q.status, q.last_error),
      photo_url: photoUrl,
      photo_description: photo?.ai_description || null,
      created_at: q.created_at,
    },
  }
}

export async function GET(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const loaded = await loadItem(new URL(req.url).searchParams.get('token'))
    if ('error' in loaded) return loaded.error
    return NextResponse.json(await view(loaded.admin, loaded.q, loaded.exp))
  } catch {
    return NextResponse.json({ error: 'Không mở được link.' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const body = await req.json().catch(() => null)
    const action = body?.action
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ error: 'Hành động không hỗ trợ.' }, { status: 400 })
    }
    const loaded = await loadItem(body?.token)
    if ('error' in loaded) return loaded.error
    const { admin, q, exp } = loaded

    let caption: string | null = null
    if (action === 'approve' && body?.caption != null) {
      if (typeof body.caption !== 'string') return NextResponse.json({ error: 'Nội dung bài không hợp lệ.' }, { status: 400 })
      const trimmed = body.caption.trim()
      if (trimmed && trimmed !== (q.caption || '')) {
        if (trimmed.length < CAPTION_MIN || trimmed.length > CAPTION_MAX) {
          return NextResponse.json({ error: `Nội dung bài cần từ ${CAPTION_MIN} đến ${CAPTION_MAX} ký tự.` }, { status: 400 })
        }
        if (hasPhoneNumber(trimmed)) return NextResponse.json({ error: PHONE_REJECT_MESSAGE }, { status: 400 })
        caption = trimmed
      }
    }

    const decision = decideOwnerAction(q.status, action, q.last_error)
    if (decision === 'conflict') {
      return NextResponse.json(
        { error: 'Bài này đã được xử lý theo cách khác. Anh/chị không cần làm gì thêm.', ...(await view(admin, q, exp)) },
        { status: 409 },
      )
    }
    if (decision === 'apply') {
      // Cùng hàm nguyên tử với nút duyệt của nhân viên: chỉ đổi khi bài vẫn đang needs_review (khoá dòng FOR UPDATE).
      const rpc =
        action === 'approve'
          ? await admin.rpc('agency_approve_autopost', { p_queue_id: q.id, p_caption: caption, p_by: null })
          : await admin.rpc('agency_reject_autopost', { p_queue_id: q.id, p_by: null, p_reason: 'chu co so khong dang', p_archive_photo: false })
      if (rpc.error) throw rpc.error
      if (rpc.data && rpc.data.ok === false) {
        if (rpc.data.reason === 'length') {
          return NextResponse.json({ error: `Nội dung bài cần từ ${CAPTION_MIN} đến ${CAPTION_MAX} ký tự.` }, { status: 400 })
        }
        // Có người khác vừa xử lý: đọc lại và trả trạng thái hiện tại (idempotent nếu trùng hành động).
        const again = await loadItem(body.token)
        if ('error' in again) return again.error
        const d2 = decideOwnerAction(again.q.status, action, again.q.last_error)
        if (d2 !== 'noop') {
          return NextResponse.json({ error: 'Bài này đã được xử lý theo cách khác. Anh/chị không cần làm gì thêm.', ...(await view(again.admin, again.q, again.exp)) }, { status: 409 })
        }
        return NextResponse.json({ ok: true, already: true, ...(await view(again.admin, again.q, again.exp)) })
      }
    }
    const after = await loadItem(body.token)
    if ('error' in after) return after.error
    return NextResponse.json({ ok: true, already: decision === 'noop', ...(await view(after.admin, after.q, after.exp)) })
  } catch {
    return NextResponse.json({ error: 'Không thực hiện được. Anh/chị thử lại giúp nhé.' }, { status: 500 })
  }
}
