import type { SupabaseClient } from '@supabase/supabase-js'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { appUrl } from '@/lib/notifications'
import { clampPhotosPerWeek } from './week'
import { galleryAbsoluteUrl, isLibraryLow, tokenIsLive } from './zalo'
import { OPEN_ITEM_STATUSES, DONE_ITEM_STATUSES } from './status'

export type GalleryApprovalReminder = { client_name: string; url: string }
export type GalleryLowReminder = { client_name: string; ready_count: number; per_week: number }

export type GalleryReminderSlice = {
  approvals: GalleryApprovalReminder[]
  lowLibrary: GalleryLowReminder[]
}

function missingRelation(error: { message?: string } | null): boolean {
  return Boolean(error?.message && /does not exist|schema cache|photo_gallery/i.test(error.message))
}

/** Workspace có lô ảnh đang chờ duyệt (link còn hạn) hoặc kho sắp hết. */
export async function listGalleryReminderWorkspaceIds(admin: SupabaseClient, now = new Date()): Promise<string[]> {
  if (!PHOTO_GALLERY_ENABLED) return []
  const { data: clients, error } = await admin.from('clients').select('workspace_id').limit(3000)
  if (error) throw error
  const all = [...new Set((clients || []).map((c: any) => c.workspace_id).filter(Boolean))] as string[]
  if (!all.length) return []
  const slices = await loadGalleryReminders(admin, all, now)
  return all.filter((id) => {
    const s = slices.get(id)
    return Boolean(s && (s.approvals.length || s.lowLibrary.length))
  })
}

export async function loadGalleryReminders(
  admin: SupabaseClient,
  workspaceIds: string[],
  now = new Date(),
): Promise<Map<string, GalleryReminderSlice>> {
  const result = new Map<string, GalleryReminderSlice>()
  for (const id of workspaceIds) result.set(id, { approvals: [], lowLibrary: [] })
  if (!PHOTO_GALLERY_ENABLED || workspaceIds.length === 0) return result

  const { data: batches, error } = await admin
    .from('photo_gallery_batches')
    .select('id, workspace_id, client_id, token, token_expires_at, status')
    .in('workspace_id', workspaceIds)
    .in('status', ['pending_approval', 'partial'])
    .limit(2000)
  if (error) {
    if (missingRelation(error)) return result
    throw error
  }

  const { data: clients, error: cErr } = await admin
    .from('clients')
    .select('id, workspace_id, name, photo_gallery_per_week')
    .in('workspace_id', workspaceIds)
    .limit(2000)
  if (cErr) throw cErr
  const clientMap = new Map((clients || []).map((c: any) => [c.id, c]))
  const origin = appUrl()

  for (const b of batches || []) {
    if (!b.token || !tokenIsLive(b.token_expires_at, now)) continue
    const client = clientMap.get(b.client_id)
    const slice = result.get(b.workspace_id)
    if (!slice) continue
    slice.approvals.push({
      client_name: client?.name || 'Doanh nghiệp',
      url: galleryAbsoluteUrl(origin, b.token),
    })
  }

  const { data: photos, error: pErr } = await admin
    .from('client_photos')
    .select('id, client_id, workspace_id')
    .in('workspace_id', workspaceIds)
    .eq('status', 'ready')
    .limit(5000)
  if (pErr) throw pErr

  const { data: usedItems, error: uErr } = await admin
    .from('photo_gallery_items')
    .select('photo_id, status, workspace_id')
    .in('workspace_id', workspaceIds)
    .in('status', [...OPEN_ITEM_STATUSES, ...DONE_ITEM_STATUSES])
    .limit(5000)
  if (uErr) {
    if (!missingRelation(uErr)) throw uErr
  }
  const used = new Set((usedItems || []).map((r: any) => r.photo_id))
  const readyByClient = new Map<string, { workspace_id: string; n: number }>()
  for (const p of photos || []) {
    if (used.has(p.id)) continue
    const cur = readyByClient.get(p.client_id) || { workspace_id: p.workspace_id, n: 0 }
    cur.n += 1
    readyByClient.set(p.client_id, cur)
  }

  for (const c of clients || []) {
    const ready = readyByClient.get(c.id)?.n || 0
    const perWeek = clampPhotosPerWeek(c.photo_gallery_per_week)
    if (!isLibraryLow(ready, perWeek)) continue
    const slice = result.get(c.workspace_id)
    if (!slice) continue
    slice.lowLibrary.push({ client_name: c.name, ready_count: ready, per_week: perWeek })
  }
  return result
}
