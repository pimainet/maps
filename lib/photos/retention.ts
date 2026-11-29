import type { SupabaseClient } from '@supabase/supabase-js'

const ORIGINAL_TTL_MS = 30 * 86_400_000

/**
 * Xoá file gốc trên Storage sau 30 ngày (ảnh chuẩn hoá giữ lại để đăng).
 * Gọi TRƯỚC run_privacy_retention() — hàm SQL chỉ gỡ cột original_path.
 */
export async function purgeExpiredPhotoOriginals(
  admin: SupabaseClient,
  now = new Date(),
  limit = 500,
): Promise<{ files: number; rows: number }> {
  const cutoff = new Date(now.getTime() - ORIGINAL_TTL_MS).toISOString()
  const { data, error } = await admin
    .from('client_photos')
    .select('id, storage_bucket, original_path, storage_path')
    .not('original_path', 'is', null)
    .lt('created_at', cutoff)
    .limit(limit)
  if (error) {
    // Bảng/cột chưa có (chưa chạy 025) — bỏ qua, đừng làm hỏng cron.
    if (/does not exist|schema cache|original_path/i.test(error.message)) return { files: 0, rows: 0 }
    throw error
  }

  const byBucket = new Map<string, string[]>()
  for (const p of data || []) {
    const path = (p as any).original_path as string
    const normalized = (p as any).storage_path as string | null
    if (!path || path === normalized) continue
    const bucket = (p as any).storage_bucket || 'client-photos'
    byBucket.set(bucket, [...(byBucket.get(bucket) || []), path])
  }

  let files = 0
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100)
      const { error: rmErr } = await admin.storage.from(bucket).remove(chunk)
      if (rmErr) throw new Error(`storage: ${rmErr.message}`)
      files += chunk.length
    }
  }
  return { files, rows: (data || []).length }
}
