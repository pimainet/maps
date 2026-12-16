// POST /api/autopost/approval-outbox — dành cho máy gửi tin (Zalo OA, làm sau). Xác thực: Bearer AUTOPOST_SECRET.
// Body:
//   { "action": "list", "kind": "send" | "remind", "limit"?: 50 }
//     -> { items: [{ queue_id, client_id, client_name, slot_at, url, message }] }
//   { "action": "mark", "queue_id": "...", "kind": "sent" | "reminded" | "send_failed" | "remind_failed" }
//     -> { ok: true } hoặc { ok: false, reason: "already" | "not_pending" | "not_sent" | ... }
// Quy ước chống gửi trùng: gọi mark "sent"/"reminded" TRƯỚC khi gửi, chỉ gửi khi ok = true; gửi lỗi thì mark "*_failed".
// Chỉ có bài do lượt soạn trước tạo ra (slot_at), gói chủ tự duyệt (approver = owner), chưa qua giờ đăng.
import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { autoPostFeatureOn, authorizedAutopost, isUuid } from '@/lib/autopost/secret'
import { approvalLinksAvailable, approvalPath, createApprovalToken } from '@/lib/autopost/approval-token'
import { isMarkKind, isOutboxKind, listApprovalOutbox, markApprovalMessage } from '@/lib/autopost/approval-outbox'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  if (!autoPostFeatureOn()) return NextResponse.json({ error: 'Tính năng tự đăng bài đang tắt.' }, { status: 404 })
  if (!process.env.AUTOPOST_SECRET) return NextResponse.json({ error: 'Chưa đặt AUTOPOST_SECRET nên route này đang tắt.' }, { status: 503 })
  if (!authorizedAutopost(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const body = await req.json().catch(() => ({}))
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    if (body?.action === 'list') {
      if (!isOutboxKind(body?.kind)) return NextResponse.json({ error: 'kind phải là "send" hoặc "remind".' }, { status: 400 })
      if (!approvalLinksAvailable()) return NextResponse.json({ error: 'Chưa tạo được link duyệt.' }, { status: 503 })
      const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin
      const items = await listApprovalOutbox(admin, {
        kind: body.kind,
        limit: body?.limit,
        origin,
        makePath: (q, c) => {
          const token = createApprovalToken(q, c)
          return token ? approvalPath(token) : null
        },
      })
      return NextResponse.json({ items })
    }
    if (body?.action === 'mark') {
      if (!isUuid(body?.queue_id)) return NextResponse.json({ error: 'Thiếu bài.' }, { status: 400 })
      if (!isMarkKind(body?.kind)) return NextResponse.json({ error: 'kind không hợp lệ.' }, { status: 400 })
      return NextResponse.json(await markApprovalMessage(admin, body.queue_id, body.kind))
    }
    return NextResponse.json({ error: 'action phải là "list" hoặc "mark".' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json({ error: publicError(error) }, { status: 500 })
  }
}
