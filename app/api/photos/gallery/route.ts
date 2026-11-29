import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { requireActiveWorkspaceId } from '@/lib/auth'
import { getClientById } from '@/lib/db'
import { isUuid } from '@/lib/autopost/secret'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { appUrl } from '@/lib/notifications'
import { GBP_CATEGORY_LABEL, isGbpMediaCategory } from '@/lib/photos/categories'
import {
  applyItemDecisions,
  findGoogleConnection,
  canAutoPublish,
  itemsForBatch,
  libraryReadyCount,
  markManualDone,
  openBatchForClient,
  proposeGalleryBatch,
  publishApprovedItems,
  setPhotosPerWeek,
  signedPhotoUrl,
  photosByIds,
  updateItemCategory,
  updatePhotoCategory,
  zaloMessageForBatch,
  countQuotaUsed,
} from '@/lib/photos/service'
import { clampPhotosPerWeek, ictWeekStart, weekQuotaRemaining } from '@/lib/photos/week'
import { isLibraryLow } from '@/lib/photos/zalo'
import { batchStatusLabel, itemStatusLabel } from '@/lib/photos/status'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function off() {
  if (!PHOTO_GALLERY_ENABLED) {
    return NextResponse.json({ error: 'Tính năng thư viện ảnh Maps đang tắt.' }, { status: 404 })
  }
  return null
}

function fail(error: any) {
  const m = typeof error?.message === 'string' ? error.message : ''
  if (m.includes('Unauthorized')) return NextResponse.json({ error: publicError(error) }, { status: 401 })
  if (m.includes('NoWorkspace')) return NextResponse.json({ error: publicError(error) }, { status: 409 })
  return NextResponse.json({ error: publicError(error) }, { status: 500 })
}

async function requireClient(clientId: unknown) {
  const workspaceId = await requireActiveWorkspaceId()
  if (!isUuid(clientId)) {
    const err: any = new Error('Thiếu doanh nghiệp.')
    err.status = 400
    throw err
  }
  const client = await getClientById(clientId as string, workspaceId)
  if (!client) {
    const err: any = new Error('Không tìm thấy doanh nghiệp này.')
    err.status = 404
    throw err
  }
  return { workspaceId, client }
}

export async function GET(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const clientId = new URL(req.url).searchParams.get('client_id')
    const { workspaceId, client } = await requireClient(clientId)
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const perWeek = clampPhotosPerWeek((client as any).photo_gallery_per_week)
    const weekStart = ictWeekStart()
    const [used, ready, batch, conn] = await Promise.all([
      countQuotaUsed(admin, client.id, weekStart),
      libraryReadyCount(admin, client.id),
      openBatchForClient(admin, client.id),
      findGoogleConnection(admin, client.id, workspaceId),
    ])
    const location = canAutoPublish(conn, (client as any).gbp_location_resource)
    const items = batch ? await itemsForBatch(admin, batch.id) : []
    const photoMap = await photosByIds(admin, items.map((i: any) => i.photo_id))
    const decorated = []
    for (const item of items) {
      const photo = photoMap.get(item.photo_id)
      const thumb_url = photo ? await signedPhotoUrl(admin, photo, 1800) : null
      const download_url = photo?.storage_path ? `/api/photos/${photo.id}/file` : null
      decorated.push({
        ...item,
        status_label: itemStatusLabel(item.status),
        category_label: GBP_CATEGORY_LABEL[item.gbp_category as keyof typeof GBP_CATEGORY_LABEL] || item.gbp_category,
        ai_description: photo?.ai_description || null,
        original_filename: photo?.original_filename || null,
        width: photo?.width,
        height: photo?.height,
        thumb_url,
        download_url,
      })
    }
    let zalo: { url: string; message: string; expires_at: string; photo_count: number } | null = null
    if (batch) {
      try {
        zalo = await zaloMessageForBatch(admin, batch, appUrl())
      } catch {
        zalo = null
      }
    }
    return NextResponse.json({
      per_week: perWeek,
      week_start: weekStart,
      used_this_week: used,
      remaining: weekQuotaRemaining(used, perWeek),
      ready_count: ready,
      library_low: isLibraryLow(ready, perWeek),
      auto_publish: Boolean(location),
      google_connected: Boolean(conn),
      batch: batch
        ? {
            id: batch.id,
            status: batch.status,
            status_label: batchStatusLabel(batch.status),
            week_start: batch.week_start,
            token_expires_at: batch.token_expires_at,
            proposed_at: batch.proposed_at,
          }
        : null,
      zalo,
      items: decorated,
    })
  } catch (error: any) {
    if (error?.status) return NextResponse.json({ error: error.message }, { status: error.status })
    return fail(error)
  }
}

export async function POST(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const body = await req.json().catch(() => null)
    const { workspaceId, client } = await requireClient(body?.client_id)
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const action = typeof body?.action === 'string' ? body.action : ''

    if (action === 'propose') {
      const result = await proposeGalleryBatch(admin, {
        clientId: client.id,
        workspaceId,
        force: false,
      })
      return NextResponse.json({ ok: true, created: result.created, reason: result.reason, batch_id: result.batch?.id, count: result.items.length })
    }

    if (action === 'set_per_week') {
      const row = await setPhotosPerWeek(admin, client.id, workspaceId, body?.per_week)
      return NextResponse.json({ ok: true, per_week: row.photo_gallery_per_week })
    }

    if (action === 'set_photo_category') {
      if (!isUuid(body?.photo_id) || !isGbpMediaCategory(body?.category)) {
        return NextResponse.json({ error: 'Danh mục hoặc ảnh không hợp lệ.' }, { status: 400 })
      }
      const row = await updatePhotoCategory(admin, body.photo_id, workspaceId, body.category)
      if (!row) return NextResponse.json({ error: 'Không sửa được ảnh này.' }, { status: 404 })
      return NextResponse.json({ ok: true, photo: row })
    }

    if (action === 'set_item_category') {
      if (!isUuid(body?.item_id) || !isGbpMediaCategory(body?.category)) {
        return NextResponse.json({ error: 'Danh mục hoặc ảnh không hợp lệ.' }, { status: 400 })
      }
      const row = await updateItemCategory(admin, body.item_id, workspaceId, body.category)
      if (!row) return NextResponse.json({ error: 'Không sửa được ảnh này.' }, { status: 404 })
      return NextResponse.json({ ok: true, item: row })
    }

    const open = await openBatchForClient(admin, client.id)
    if (!open && action !== 'zalo') {
      return NextResponse.json({ error: 'Chưa có lô ảnh nào đang chờ xử lý.' }, { status: 404 })
    }

    if (action === 'zalo') {
      let batch = open
      if (!batch) {
        const proposed = await proposeGalleryBatch(admin, { clientId: client.id, workspaceId })
        batch = proposed.batch
      }
      if (!batch) {
        return NextResponse.json({ error: 'Chưa có ảnh sẵn sàng để gửi duyệt.' }, { status: 400 })
      }
      if (body?.rotate === true) {
        const { rotateGalleryToken } = await import('@/lib/photos/service')
        batch = await rotateGalleryToken(admin, batch.id)
      }
      const zalo = await zaloMessageForBatch(admin, batch, appUrl())
      return NextResponse.json({ ok: true, ...zalo })
    }

    if (action === 'approve' || action === 'reject' || action === 'approve_all') {
      const ids = Array.isArray(body?.item_ids) ? body.item_ids.filter((x: unknown) => isUuid(x)) : []
      if (action !== 'approve_all' && ids.length === 0) {
        return NextResponse.json({ error: 'Chưa chọn ảnh.' }, { status: 400 })
      }
      const result = await applyItemDecisions(admin, {
        batchId: open.id,
        action,
        itemIds: ids,
        via: 'staff',
      })
      const published = await publishApprovedItems(admin, { batchId: open.id, limit: 20 })
      return NextResponse.json({ ok: true, batch: result.batch, published })
    }

    if (action === 'publish') {
      const published = await publishApprovedItems(admin, { batchId: open.id, limit: 20 })
      return NextResponse.json({ ok: true, published })
    }

    if (action === 'mark_manual') {
      const ids = Array.isArray(body?.item_ids) ? body.item_ids.filter((x: unknown) => isUuid(x)) : []
      if (!ids.length) return NextResponse.json({ error: 'Chưa chọn ảnh.' }, { status: 400 })
      const rows = await markManualDone(admin, ids, workspaceId)
      return NextResponse.json({ ok: true, updated: rows.length })
    }

    return NextResponse.json({ error: 'Hành động không hỗ trợ.' }, { status: 400 })
  } catch (error: any) {
    if (error?.status) return NextResponse.json({ error: error.message }, { status: error.status })
    return fail(error)
  }
}
