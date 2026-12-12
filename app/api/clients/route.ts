import { NextResponse } from 'next/server'
import { publicError } from '@/lib/api-error'
import { getClients, createClient, getWorkspaceClientLimit } from '@/lib/db'
import { findClientConflict } from '@/lib/clients/dedupe-server'
import { conflictResponseBody } from '@/lib/clients/dedupe'
import { requireActiveWorkspaceId } from '@/lib/auth'
import {
  canonicalizePlaceId,
  extractPlaceIdFromUrl,
  isSupportedGoogleMapsUrl,
  normalizeGbpLink,
} from '@/lib/place-identity'

export async function GET() {
  try {
    const workspaceId = await requireActiveWorkspaceId()
    const data = await getClients(workspaceId)
    return NextResponse.json(data)
  } catch (error: any) {
    const status = error.message?.includes('Unauthorized')
      ? 401
      : error.message?.includes('NoWorkspace')
        ? 409
        : 500
    return NextResponse.json({ error: publicError(error) }, { status })
  }
}

export async function POST(req: Request) {
  try {
    const workspaceId = await requireActiveWorkspaceId()

    const limit = await getWorkspaceClientLimit(workspaceId)
    if (!limit.canAddMore) {
      return NextResponse.json(
        {
          error: `Tài khoản của anh/chị đã đạt giới hạn ${limit.maxClients} cơ sở. Liên hệ nâng cấp gói để thêm doanh nghiệp mới.`,
        },
        { status: 403 }
      )
    }

    const body = await req.json()
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) {
      return NextResponse.json({ error: 'Thiếu tên doanh nghiệp' }, { status: 400 })
    }

    let gbp_link =
      typeof body.gbp_link === 'string' && body.gbp_link.trim()
        ? body.gbp_link.trim()
        : null
    if (gbp_link && !/^https?:\/\//i.test(gbp_link)) gbp_link = `https://${gbp_link}`
    if (gbp_link && !isSupportedGoogleMapsUrl(gbp_link)) {
      return NextResponse.json(
        { error: 'Link này không phải link Google Maps. Hãy dùng ô tìm doanh nghiệp, hoặc dán link “Chia sẻ” từ Google Maps.' },
        { status: 400 },
      )
    }

    let place_id = canonicalizePlaceId(body.place_id) || extractPlaceIdFromUrl(gbp_link)
    const gbp_link_normalized = normalizeGbpLink(gbp_link)

    // Chống trùng: cùng tài khoản (mở lại hồ sơ có sẵn) và khác tài khoản (không lộ thông tin tài khoản kia).
    const conflict = await findClientConflict({
      workspaceId,
      input: { name, area: typeof body.area === 'string' ? body.area : null, place_id, gbp_link, gbp_link_normalized },
    })
    if (conflict) return NextResponse.json(conflictResponseBody(conflict), { status: 409 })

    try {
      const data = await createClient({
        name,
        industry: body.industry || undefined,
        area: body.area || undefined,
        phone: body.phone || undefined,
        contact_name: body.contact_name || undefined,
        brand_voice: body.brand_voice || undefined,
        gbp_link: gbp_link || undefined,
        gbp_link_normalized,
        place_id,
        website_url: body.website_url || undefined,
        notes: body.notes || undefined,
        workspace_id: workspaceId,
      })
      return NextResponse.json(data)
    } catch (err: any) {
      // Race: unique index DB
      const msg = err?.message || String(err)
      if (/duplicate|unique|uq_clients/i.test(msg)) {
        return NextResponse.json(
          { error: 'Cơ sở này đã có trong tài khoản của anh/chị.', code: 'DUPLICATE_CLIENT_SAME_WORKSPACE' },
          { status: 409 }
        )
      }
      throw err
    }
  } catch (error: any) {
    const status = error.message?.includes('Unauthorized')
      ? 401
      : error.message?.includes('NoWorkspace')
        ? 409
        : 500
    return NextResponse.json({ error: publicError(error) }, { status })
  }
}
