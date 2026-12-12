// Server: lấy ảnh "sẵn sàng" trong kho của cơ sở, xếp theo độ hợp với bài, ký link xem có hạn.
// Mọi lỗi (chưa có bảng, chưa có ảnh, ký link thất bại) đều trả danh sách rỗng để không làm hỏng trang bài viết.
import { photosLibraryOn } from '@/lib/features'
import { GBP_CATEGORY_LABEL, normalizeGbpCategory } from './categories'
import { channelTakesPhoto, rankPhotosForPost } from './match-post'

const BUCKET = 'client-photos'
const VIEW_TTL_SEC = 3600
export const POST_PHOTO_CANDIDATES = 12

export type PostPhotoCandidate = {
  id: string
  url: string
  width: number | null
  height: number | null
  description: string | null
  category_label: string
  filename: string
  score: number
  reasons: string[]
}

export type PostPhotoPayload = {
  takes_photo: boolean
  photo_candidates: PostPhotoCandidate[]
  suggested_photo_id: string | null
  selected_photo_id: string | null
  /** Có cột contents.photo_id để lưu lựa chọn hay chưa (cần migration 040). */
  photo_persist: boolean
  /** Có trang kho ảnh để dẫn anh/chị tới thêm ảnh hay không. */
  photo_library_on: boolean
}

function fileNameFor(p: any): string {
  const base = String(p.original_filename || '').replace(/\.[a-z0-9]+$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '')
  return `${base || 'anh-co-so'}.jpg`
}

export async function postPhotosFor(content: any, post: { text: string }, workspaceId: string): Promise<PostPhotoPayload> {
  const persist = !!content && Object.prototype.hasOwnProperty.call(content, 'photo_id')
  const storedId: string | null = persist && typeof content.photo_id === 'string' ? content.photo_id : null
  const empty: PostPhotoPayload = {
    takes_photo: channelTakesPhoto(content?.channel),
    photo_candidates: [],
    suggested_photo_id: null,
    selected_photo_id: null,
    photo_persist: persist,
    photo_library_on: photosLibraryOn(),
  }
  if (!content?.client_id || !channelTakesPhoto(content.channel)) return empty
  try {
    const { supabaseAdmin } = await import('@/lib/supabase/admin')
    const { data, error } = await supabaseAdmin
      .from('client_photos')
      .select('id, storage_bucket, storage_path, original_filename, width, height, ai_description, ai_tags, gbp_category, quality_score, used_count, created_at')
      .eq('client_id', content.client_id)
      .eq('workspace_id', workspaceId)
      .eq('status', 'ready')
      .not('storage_path', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200)
    if (error || !data?.length) return empty

    const ranked = rankPhotosForPost(data as any[], { topic: content.topic, goal: content.goal, text: post.text })
    const top = ranked.slice(0, POST_PHOTO_CANDIDATES)
    const stored = storedId ? ranked.find((r) => r.photo.id === storedId) : undefined
    if (stored && !top.includes(stored)) top.unshift(stored)

    // Ký link theo từng bucket (thường chỉ một bucket).
    const urls = new Map<string, string>()
    const byBucket = new Map<string, typeof top>()
    for (const r of top) {
      const b = r.photo.storage_bucket || BUCKET
      byBucket.set(b, [...(byBucket.get(b) || []), r])
    }
    for (const [bucket, rows] of byBucket) {
      const { data: signed, error: signErr } = await supabaseAdmin.storage
        .from(bucket)
        .createSignedUrls(rows.map((r) => r.photo.storage_path), VIEW_TTL_SEC)
      if (signErr || !signed) continue
      signed.forEach((s: any, i: number) => {
        if (s?.signedUrl && !s.error) urls.set(rows[i].photo.id, s.signedUrl)
      })
    }

    const candidates: PostPhotoCandidate[] = top
      .filter((r) => urls.has(r.photo.id))
      .map((r) => ({
        id: r.photo.id,
        url: urls.get(r.photo.id)!,
        width: r.photo.width ?? null,
        height: r.photo.height ?? null,
        description: r.photo.ai_description || null,
        category_label: GBP_CATEGORY_LABEL[normalizeGbpCategory(r.photo.gbp_category)],
        filename: fileNameFor(r.photo),
        score: r.score,
        reasons: r.reasons,
      }))
    const best = ranked.find((r) => urls.has(r.photo.id))
    return {
      ...empty,
      photo_candidates: candidates,
      suggested_photo_id: best?.photo.id ?? null,
      selected_photo_id: stored && urls.has(stored.photo.id) ? stored.photo.id : null,
    }
  } catch (err: any) {
    console.error('Không tải được ảnh gợi ý cho bài:', err?.message)
    return empty
  }
}

/** Lưu ảnh đã chọn cho bài. Trả false (không ném lỗi) nếu DB chưa có cột photo_id. */
export async function savePostPhoto(contentId: string, clientId: string, workspaceId: string, photoId: string | null): Promise<{ saved: boolean; error?: string }> {
  const { supabaseAdmin } = await import('@/lib/supabase/admin')
  if (photoId) {
    const { data: photo, error } = await supabaseAdmin
      .from('client_photos')
      .select('id')
      .eq('id', photoId)
      .eq('client_id', clientId)
      .eq('workspace_id', workspaceId)
      .maybeSingle()
    if (error || !photo) return { saved: false, error: 'Ảnh không thuộc kho của cơ sở này.' }
  }
  const { error } = await supabaseAdmin
    .from('contents')
    .update({ photo_id: photoId })
    .eq('id', contentId)
    .eq('workspace_id', workspaceId)
  if (error) {
    const code = String((error as any).code || '')
    const msg = String(error.message || '')
    if (code === '42703' || code === 'PGRST204' || /photo_id/.test(msg)) return { saved: false }
    console.error('Không lưu được ảnh cho bài:', msg)
    return { saved: false }
  }
  return { saved: true }
}
