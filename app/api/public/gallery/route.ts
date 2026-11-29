import { NextResponse } from 'next/server'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { GBP_CATEGORY_LABEL } from '@/lib/photos/categories'
import {
  applyItemDecisions,
  batchByToken,
  isGalleryToken,
  itemsForBatch,
  photosByIds,
  publishApprovedItems,
  signedPhotoUrl,
} from '@/lib/photos/service'
import { itemStatusLabel } from '@/lib/photos/status'
import { isUuid } from '@/lib/autopost/secret'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function off() {
  if (!PHOTO_GALLERY_ENABLED) {
    return NextResponse.json({ error: 'Tính năng duyệt ảnh đang tắt.' }, { status: 404 })
  }
  return null
}

function tokenError(reason: 'not_found' | 'expired' | null) {
  if (reason === 'expired') {
    return NextResponse.json({ error: 'Link đã hết hạn. Nhờ người gửi tạo link mới giúp anh/chị nhé.' }, { status: 410 })
  }
  return NextResponse.json({ error: 'Link không còn dùng được.' }, { status: 404 })
}

export async function GET(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const token = new URL(req.url).searchParams.get('token')
    if (!isGalleryToken(token)) return NextResponse.json({ error: 'Link không hợp lệ.' }, { status: 400 })
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const found = await batchByToken(admin, token)
    if (!found.batch || found.reason) return tokenError(found.reason)
    const batch = found.batch
    const { data: client } = await admin.from('clients').select('id, name').eq('id', batch.client_id).maybeSingle()
    const items = await itemsForBatch(admin, batch.id)
    const photoMap = await photosByIds(admin, items.map((i: any) => i.photo_id))
    const photos = []
    for (const item of items) {
      const photo = photoMap.get(item.photo_id)
      const thumb_url = photo ? await signedPhotoUrl(admin, photo, 1800) : null
      photos.push({
        id: item.id,
        status: item.status,
        status_label: itemStatusLabel(item.status),
        category: item.gbp_category,
        category_label: GBP_CATEGORY_LABEL[item.gbp_category as keyof typeof GBP_CATEGORY_LABEL] || item.gbp_category,
        description: photo?.ai_description || null,
        thumb_url,
      })
    }
    return NextResponse.json({
      business: client?.name || '',
      expires_at: batch.token_expires_at,
      batch_status: batch.status,
      photos,
    })
  } catch (error: any) {
    return NextResponse.json({ error: 'Không mở được link.' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const stopped = off()
  if (stopped) return stopped
  try {
    const body = await req.json().catch(() => null)
    const token = typeof body?.token === 'string' ? body.token : ''
    if (!isGalleryToken(token)) return NextResponse.json({ error: 'Link không hợp lệ.' }, { status: 400 })
    const action = body?.action
    if (action !== 'approve' && action !== 'reject' && action !== 'approve_all') {
      return NextResponse.json({ error: 'Hành động không hỗ trợ.' }, { status: 400 })
    }
    const { supabaseAdmin: admin } = await import('@/lib/supabase/admin')
    const found = await batchByToken(admin, token)
    if (!found.batch || found.reason) return tokenError(found.reason)
    const ids = Array.isArray(body?.item_ids) ? body.item_ids.filter((x: unknown) => isUuid(x)) : []
    if (action !== 'approve_all' && ids.length === 0) {
      return NextResponse.json({ error: 'Chưa chọn ảnh.' }, { status: 400 })
    }
    const result = await applyItemDecisions(admin, {
      batchId: found.batch.id,
      action,
      itemIds: ids,
      via: 'owner_link',
    })
    const published = await publishApprovedItems(admin, { batchId: found.batch.id, limit: 20 })
    return NextResponse.json({
      ok: true,
      batch_status: result.batch?.status,
      published,
      photos: result.items.map((i: any) => ({ id: i.id, status: i.status, status_label: itemStatusLabel(i.status) })),
    })
  } catch (error: any) {
    return NextResponse.json({ error: 'Không thực hiện được. Thử lại giúp nhé.' }, { status: 500 })
  }
}
