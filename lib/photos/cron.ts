import type { SupabaseClient } from '@supabase/supabase-js'
import { PHOTO_GALLERY_ENABLED } from '@/lib/features'
import { proposeGalleryBatch, publishApprovedItems } from './service'

/**
 * Gộp vào cron billing hằng ngày (không thêm cron Vercel mới).
 * Đăng các ảnh đã duyệt và đề xuất lô tuần mới. Dọn file gốc do billing cron gọi riêng (trước retention SQL).
 */
export async function runPhotoGalleryCron(
  admin: SupabaseClient,
  now = new Date(),
): Promise<Record<string, unknown>> {
  if (!PHOTO_GALLERY_ENABLED) return { skipped: true, reason: 'flag_off' }

  const published = await publishApprovedItems(admin, { now, limit: 40 })

  const { data: clients, error } = await admin
    .from('clients')
    .select('id, workspace_id')
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) throw error

  let proposed = 0
  let open = 0
  let quota = 0
  let noPhotos = 0
  const errors: string[] = []
  for (const c of clients || []) {
    try {
      const r = await proposeGalleryBatch(admin, { clientId: c.id, workspaceId: c.workspace_id, now })
      if (r.created) proposed += 1
      else if (r.reason === 'open_batch') open += 1
      else if (r.reason === 'quota') quota += 1
      else if (r.reason === 'no_photos') noPhotos += 1
    } catch (e: any) {
      errors.push(String(e?.message || e).slice(0, 160))
    }
  }

  return {
    skipped: false,
    published,
    clients: (clients || []).length,
    proposed,
    open_batches: open,
    at_quota: quota,
    no_photos: noPhotos,
    errors: errors.slice(0, 10),
  }
}
