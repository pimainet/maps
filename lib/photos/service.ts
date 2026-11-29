/**
 * Nghiệp vụ thư viện ảnh Maps: đề xuất lô, token duyệt, duyệt, đăng.
 * Chỉ chạy ở server (service_role). Không import từ client component.
 */
import crypto from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { createLocationMedia, getValidAccessToken, v4LocationResource, GbpApiError } from '@/lib/gbp-business-api'
import { normalizeGbpCategory, type GbpMediaCategory } from './categories'
import { pickGalleryBatch } from './pick'
import {
  alreadyPublished,
  canTransitionItem,
  deriveBatchStatus,
  DONE_ITEM_STATUSES,
  MAX_PUBLISH_ATTEMPTS,
  OPEN_ITEM_STATUSES,
  QUOTA_ITEM_STATUSES,
} from './status'
import { clampPhotosPerWeek, ictWeekStart, weekQuotaRemaining } from './week'
import { GALLERY_TOKEN_TTL_DAYS, galleryAbsoluteUrl, buildZaloApprovalMessage, isLibraryLow, tokenIsLive } from './zalo'

const BUCKET = 'client-photos'
const SIGNED_TTL_SEC = 3600

export function galleryFeatureOn(): boolean {
  return PHOTO_GALLERY_ENABLED
}

export function newGalleryToken(): string {
  return crypto.randomBytes(16).toString('base64url')
}

export function isGalleryToken(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v)
}

export function tokenExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + GALLERY_TOKEN_TTL_DAYS * 86_400_000)
}

type Admin = SupabaseClient

async function loadClient(admin: Admin, clientId: string, workspaceId?: string) {
  let q = admin
    .from('clients')
    .select('id, workspace_id, name, photo_gallery_per_week, gbp_location_resource')
    .eq('id', clientId)
  if (workspaceId) q = q.eq('workspace_id', workspaceId)
  const { data, error } = await q.maybeSingle()
  if (error) throw error
  return data as {
    id: string
    workspace_id: string
    name: string
    photo_gallery_per_week: number | null
    gbp_location_resource: string | null
  } | null
}

export async function usedPhotoIds(admin: Admin, clientId: string): Promise<Set<string>> {
  const { data, error } = await admin
    .from('photo_gallery_items')
    .select('photo_id, status, photo_gallery_batches!inner(client_id)')
    .eq('photo_gallery_batches.client_id', clientId)
    .in('status', [...OPEN_ITEM_STATUSES, ...DONE_ITEM_STATUSES])
  if (error) {
    // Join filter syntax can fail on older clients — fallback two-step
    const batches = await admin.from('photo_gallery_batches').select('id').eq('client_id', clientId)
    if (batches.error) throw batches.error
    const ids = (batches.data || []).map((b: any) => b.id)
    if (!ids.length) return new Set()
    const items = await admin
      .from('photo_gallery_items')
      .select('photo_id, status')
      .in('batch_id', ids)
      .in('status', [...OPEN_ITEM_STATUSES, ...DONE_ITEM_STATUSES])
    if (items.error) throw items.error
    return new Set((items.data || []).map((r: any) => r.photo_id))
  }
  return new Set((data || []).map((r: any) => r.photo_id))
}

export async function countQuotaUsed(admin: Admin, clientId: string, weekStart: string): Promise<number> {
  const { data, error } = await admin
    .from('photo_gallery_items')
    .select('id, status, photo_gallery_batches!inner(client_id, week_start)')
    .eq('photo_gallery_batches.client_id', clientId)
    .eq('photo_gallery_batches.week_start', weekStart)
    .in('status', [...QUOTA_ITEM_STATUSES])
  if (error) {
    const batches = await admin
      .from('photo_gallery_batches')
      .select('id')
      .eq('client_id', clientId)
      .eq('week_start', weekStart)
    if (batches.error) throw batches.error
    const ids = (batches.data || []).map((b: any) => b.id)
    if (!ids.length) return 0
    const items = await admin
      .from('photo_gallery_items')
      .select('id, status')
      .in('batch_id', ids)
      .in('status', [...QUOTA_ITEM_STATUSES])
    if (items.error) throw items.error
    return (items.data || []).length
  }
  return (data || []).length
}

export async function openBatchForClient(admin: Admin, clientId: string) {
  const { data, error } = await admin
    .from('photo_gallery_batches')
    .select('*')
    .eq('client_id', clientId)
    .in('status', ['pending_approval', 'partial', 'ready_to_publish', 'publishing'])
    .order('proposed_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as any
}

export async function proposeGalleryBatch(
  admin: Admin,
  input: { clientId: string; workspaceId?: string; now?: Date; force?: boolean },
): Promise<{ batch: any; items: any[]; created: boolean; reason?: string }> {
  const now = input.now || new Date()
  const client = await loadClient(admin, input.clientId, input.workspaceId)
  if (!client) return { batch: null, items: [], created: false, reason: 'no_client' }

  const existing = await openBatchForClient(admin, client.id)
  if (existing && !input.force) {
    const items = await itemsForBatch(admin, existing.id)
    return { batch: existing, items, created: false, reason: 'open_batch' }
  }

  const weekStart = ictWeekStart(now)
  const perWeek = clampPhotosPerWeek(client.photo_gallery_per_week)
  const used = await countQuotaUsed(admin, client.id, weekStart)
  const remaining = weekQuotaRemaining(used, perWeek)
  if (remaining <= 0) return { batch: existing, items: existing ? await itemsForBatch(admin, existing.id) : [], created: false, reason: 'quota' }

  const { data: photos, error } = await admin
    .from('client_photos')
    .select('id, gbp_category, quality_score, used_count, last_posted_at, created_at, status')
    .eq('client_id', client.id)
    .eq('status', 'ready')
    .order('created_at', { ascending: true })
    .limit(200)
  if (error) throw error

  const excluded = await usedPhotoIds(admin, client.id)
  const picked = pickGalleryBatch((photos || []) as any, { limit: remaining, excludeIds: excluded })
  if (picked.length === 0) {
    return { batch: existing, items: existing ? await itemsForBatch(admin, existing.id) : [], created: false, reason: 'no_photos' }
  }

  const token = newGalleryToken()
  const expires = tokenExpiresAt(now)
  const { data: batch, error: bErr } = await admin
    .from('photo_gallery_batches')
    .insert({
      workspace_id: client.workspace_id,
      client_id: client.id,
      token,
      token_expires_at: expires.toISOString(),
      status: 'pending_approval',
      week_start: weekStart,
      proposed_at: now.toISOString(),
    })
    .select('*')
    .single()
  if (bErr) throw bErr

  const rows = picked.map((p) => ({
    workspace_id: client.workspace_id,
    batch_id: batch.id,
    photo_id: p.id,
    gbp_category: normalizeGbpCategory(p.gbp_category),
    status: 'proposed',
  }))
  const { data: items, error: iErr } = await admin.from('photo_gallery_items').insert(rows).select('*')
  if (iErr) {
    await admin.from('photo_gallery_batches').delete().eq('id', batch.id)
    throw iErr
  }
  return { batch, items: items || [], created: true }
}

export async function itemsForBatch(admin: Admin, batchId: string) {
  const { data, error } = await admin
    .from('photo_gallery_items')
    .select('*')
    .eq('batch_id', batchId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function refreshBatchStatus(admin: Admin, batchId: string) {
  const items = await itemsForBatch(admin, batchId)
  const status = deriveBatchStatus(items.map((i: any) => i.status))
  const decided = !items.some((i: any) => i.status === 'proposed')
  const { data, error } = await admin
    .from('photo_gallery_batches')
    .update({
      status,
      decided_at: decided ? new Date().toISOString() : null,
    })
    .eq('id', batchId)
    .select('*')
    .single()
  if (error) throw error
  return { batch: data, items }
}

export async function rotateGalleryToken(admin: Admin, batchId: string, now = new Date()) {
  const token = newGalleryToken()
  const expires = tokenExpiresAt(now)
  const { data, error } = await admin
    .from('photo_gallery_batches')
    .update({ token, token_expires_at: expires.toISOString() })
    .eq('id', batchId)
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function ensureLiveToken(admin: Admin, batch: any, now = new Date()) {
  if (batch?.token && tokenIsLive(batch.token_expires_at, now)) return batch
  return rotateGalleryToken(admin, batch.id, now)
}

export async function batchByToken(admin: Admin, token: string, now = new Date()) {
  const { data, error } = await admin.from('photo_gallery_batches').select('*').eq('token', token).maybeSingle()
  if (error) throw error
  if (!data) return { batch: null, reason: 'not_found' as const }
  if (!tokenIsLive(data.token_expires_at, now)) return { batch: data, reason: 'expired' as const }
  return { batch: data, reason: null }
}

export async function zaloMessageForBatch(
  admin: Admin,
  batch: any,
  appOrigin: string,
): Promise<{ url: string; message: string; expires_at: string; photo_count: number }> {
  const live = await ensureLiveToken(admin, batch)
  const items = await itemsForBatch(admin, live.id)
  const pending = items.filter((i: any) => i.status === 'proposed' || i.status === 'approved' || i.status === 'failed')
  const client = await loadClient(admin, live.client_id)
  const url = galleryAbsoluteUrl(appOrigin, live.token)
  const message = buildZaloApprovalMessage({
    businessName: client?.name || 'doanh nghiệp',
    url,
    expiresAt: live.token_expires_at,
    photoCount: pending.length || items.length,
    categories: items.map((i: any) => ({ category: i.gbp_category })),
  })
  return { url, message, expires_at: live.token_expires_at, photo_count: pending.length || items.length }
}

export async function applyItemDecisions(
  admin: Admin,
  input: {
    batchId: string
    action: 'approve' | 'reject' | 'approve_all'
    itemIds?: string[]
    via: 'owner_link' | 'staff'
    now?: Date
  },
) {
  const items = await itemsForBatch(admin, input.batchId)
  const now = (input.now || new Date()).toISOString()
  const targets =
    input.action === 'approve_all'
      ? items.filter((i: any) => i.status === 'proposed' || i.status === 'failed' || i.status === 'approved')
      : items.filter((i: any) => (input.itemIds || []).includes(i.id))
  if (targets.length === 0) return refreshBatchStatus(admin, input.batchId)

  const nextStatus = input.action === 'reject' ? 'rejected' : 'approved'
  for (const item of targets) {
    if (item.status === nextStatus) continue
    if (!canTransitionItem(item.status, nextStatus)) continue
    const { error } = await admin
      .from('photo_gallery_items')
      .update({ status: nextStatus, decided_at: now, decided_via: input.via, last_error: nextStatus === 'approved' ? null : item.last_error })
      .eq('id', item.id)
    if (error) throw error
  }
  return refreshBatchStatus(admin, input.batchId)
}

export async function signedPhotoUrl(admin: Admin, photo: { storage_bucket?: string | null; storage_path?: string | null }, ttl = SIGNED_TTL_SEC) {
  if (!photo?.storage_path) return null
  const { data, error } = await admin.storage.from(photo.storage_bucket || BUCKET).createSignedUrl(photo.storage_path, ttl)
  if (error) return null
  return data?.signedUrl || null
}

export async function photosByIds(admin: Admin, ids: string[]) {
  if (!ids.length) return new Map<string, any>()
  const { data, error } = await admin
    .from('client_photos')
    .select('id, storage_bucket, storage_path, original_filename, width, height, ai_description, gbp_category, quality_score, status, used_count')
    .in('id', ids)
  if (error) throw error
  return new Map((data || []).map((p: any) => [p.id, p]))
}

type ConnRow = {
  id: string
  access_token_encrypted: string
  refresh_token_encrypted: string
  expires_at: string
  gbp_account_resource: string | null
  gbp_location_resource: string | null
  status: string
}

export async function findGoogleConnection(admin: Admin, clientId: string, workspaceId: string): Promise<ConnRow | null> {
  const { data, error } = await admin
    .from('google_connections')
    .select(
      'id, access_token_encrypted, refresh_token_encrypted, expires_at, gbp_account_resource, gbp_location_resource, status',
    )
    .eq('client_id', clientId)
    .eq('workspace_id', workspaceId)
    .eq('status', 'connected')
    .maybeSingle()
  if (error) throw error
  return (data as ConnRow) || null
}

export function canAutoPublish(conn: ConnRow | null, clientLocation: string | null | undefined): string | null {
  if (!conn) return null
  return v4LocationResource(conn.gbp_account_resource, clientLocation || conn.gbp_location_resource)
}

export async function publishApprovedItems(
  admin: Admin,
  input: { batchId?: string; clientId?: string; now?: Date; limit?: number },
): Promise<{ published: number; failed: number; skipped: number; manual: number; errors: string[] }> {
  const out = { published: 0, failed: 0, skipped: 0, manual: 0, errors: [] as string[] }
  let query = admin
    .from('photo_gallery_items')
    .select('*, photo_gallery_batches!inner(id, client_id, workspace_id, status)')
    .in('status', ['approved', 'failed'])
    .lt('attempts', MAX_PUBLISH_ATTEMPTS)
    .order('created_at', { ascending: true })
    .limit(input.limit ?? 20)
  if (input.batchId) query = query.eq('batch_id', input.batchId)
  if (input.clientId) query = query.eq('photo_gallery_batches.client_id', input.clientId)
  const { data, error } = await query
  if (error) throw error
  const items = data || []
  if (!items.length) return out

  const clientIds = [...new Set(items.map((i: any) => i.photo_gallery_batches.client_id))]
  const { data: clients, error: cErr } = await admin
    .from('clients')
    .select('id, workspace_id, gbp_location_resource')
    .in('id', clientIds)
  if (cErr) throw cErr
  const clientMap = new Map((clients || []).map((c: any) => [c.id, c]))

  const photoMap = await photosByIds(
    admin,
    items.map((i: any) => i.photo_id),
  )

  for (const item of items) {
    if (alreadyPublished(item)) {
      if (item.status !== 'published') {
        await admin
          .from('photo_gallery_items')
          .update({ status: 'published', published_at: item.published_at || new Date().toISOString() })
          .eq('id', item.id)
        out.published += 1
      } else {
        out.skipped += 1
      }
      continue
    }
    const batch = item.photo_gallery_batches
    const client = clientMap.get(batch.client_id)
    const conn = await findGoogleConnection(admin, batch.client_id, batch.workspace_id)
    const location = canAutoPublish(conn, client?.gbp_location_resource)
    if (!conn || !location) {
      out.manual += 1
      continue
    }
    const photo = photoMap.get(item.photo_id)
    const sourceUrl = photo ? await signedPhotoUrl(admin, photo, SIGNED_TTL_SEC) : null
    if (!sourceUrl) {
      out.failed += 1
      out.errors.push('missing_photo')
      await admin
        .from('photo_gallery_items')
        .update({ status: 'failed', attempts: (item.attempts || 0) + 1, last_error: 'Không tạo được đường dẫn ảnh để Google tải.' })
        .eq('id', item.id)
      continue
    }

    const { data: locked, error: lockErr } = await admin
      .from('photo_gallery_items')
      .update({ status: 'publishing', attempts: (item.attempts || 0) + 1 })
      .eq('id', item.id)
      .in('status', ['approved', 'failed'])
      .select('id')
      .maybeSingle()
    if (lockErr) throw lockErr
    if (!locked) {
      out.skipped += 1
      continue
    }

    try {
      const token = await getValidAccessToken(conn)
      const result = await createLocationMedia(location, token, {
        sourceUrl,
        category: normalizeGbpCategory(item.gbp_category),
      })
      await admin
        .from('photo_gallery_items')
        .update({
          status: 'published',
          gbp_media_name: result.name,
          published_at: new Date().toISOString(),
          last_error: null,
        })
        .eq('id', item.id)
      await admin
        .from('client_photos')
        .update({
          used_count: (photo?.used_count || 0) + 1,
          last_posted_at: new Date().toISOString(),
        })
        .eq('id', item.photo_id)
      await admin
        .from('photo_gallery_batches')
        .update({ last_published_at: new Date().toISOString() })
        .eq('id', item.batch_id)
      out.published += 1
    } catch (e: any) {
      const message = e instanceof GbpApiError ? e.message : String(e?.message || e).slice(0, 240)
      out.failed += 1
      out.errors.push(message)
      await admin
        .from('photo_gallery_items')
        .update({ status: 'failed', last_error: message })
        .eq('id', item.id)
    }
  }

  const batchIds = [...new Set(items.map((i: any) => i.batch_id))]
  for (const id of batchIds) {
    try {
      await refreshBatchStatus(admin, id)
    } catch {
      /* không chặn kết quả đăng */
    }
  }
  return out
}

export async function markManualDone(admin: Admin, itemIds: string[], workspaceId: string) {
  const now = new Date().toISOString()
  const { data, error } = await admin
    .from('photo_gallery_items')
    .update({ status: 'manual_done', published_at: now, decided_at: now, decided_via: 'staff', last_error: null })
    .in('id', itemIds)
    .eq('workspace_id', workspaceId)
    .in('status', ['approved', 'failed', 'publishing'])
    .select('id, batch_id, photo_id')
  if (error) throw error
  const rows = data || []
  const photoIds = [...new Set(rows.map((r: any) => r.photo_id))]
  if (photoIds.length) {
    for (const id of photoIds) {
      const { data: photo } = await admin.from('client_photos').select('used_count').eq('id', id).maybeSingle()
      await admin
        .from('client_photos')
        .update({ used_count: (photo?.used_count || 0) + 1, last_posted_at: now })
        .eq('id', id)
    }
  }
  const batchIds = [...new Set(rows.map((r: any) => r.batch_id))]
  for (const id of batchIds) await refreshBatchStatus(admin, id)
  return rows
}

export async function updateItemCategory(admin: Admin, itemId: string, workspaceId: string, category: GbpMediaCategory) {
  const { data, error } = await admin
    .from('photo_gallery_items')
    .update({ gbp_category: category })
    .eq('id', itemId)
    .eq('workspace_id', workspaceId)
    .in('status', ['proposed', 'approved', 'failed'])
    .select('id, photo_id, gbp_category')
    .maybeSingle()
  if (error) throw error
  if (data?.photo_id) {
    await admin.from('client_photos').update({ gbp_category: category }).eq('id', data.photo_id).eq('workspace_id', workspaceId)
  }
  return data
}

export async function updatePhotoCategory(admin: Admin, photoId: string, workspaceId: string, category: GbpMediaCategory) {
  const { data, error } = await admin
    .from('client_photos')
    .update({ gbp_category: category })
    .eq('id', photoId)
    .eq('workspace_id', workspaceId)
    .select('id, gbp_category')
    .maybeSingle()
  if (error) throw error
  if (data) {
    await admin
      .from('photo_gallery_items')
      .update({ gbp_category: category })
      .eq('photo_id', photoId)
      .eq('workspace_id', workspaceId)
      .in('status', ['proposed', 'approved', 'failed'])
  }
  return data
}

export async function setPhotosPerWeek(admin: Admin, clientId: string, workspaceId: string, perWeek: number) {
  const n = clampPhotosPerWeek(perWeek)
  const { data, error } = await admin
    .from('clients')
    .update({ photo_gallery_per_week: n })
    .eq('id', clientId)
    .eq('workspace_id', workspaceId)
    .select('id, photo_gallery_per_week')
    .single()
  if (error) throw error
  return data
}

export async function libraryReadyCount(admin: Admin, clientId: string): Promise<number> {
  const excluded = await usedPhotoIds(admin, clientId)
  const { data, error } = await admin.from('client_photos').select('id').eq('client_id', clientId).eq('status', 'ready')
  if (error) throw error
  return (data || []).filter((p: any) => !excluded.has(p.id)).length
}

export { isLibraryLow }
