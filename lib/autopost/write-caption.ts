import { askClaude } from '@/lib/claude'
import { assertCaptionSafe, isCaptionTooSimilar, stripPhoneNumbers } from '@/lib/autopost/caption'
import { BRAND_VOICE_RULES, checkBrandVoice, polishCaption } from '@/lib/autopost/brand-voice'

export type CaptionContext = {
  name: string
  industry?: string | null
  area?: string | null
  brandVoice?: string | null
  topic?: string | null
  aiDescription?: string | null
  aiTags?: string[] | null
  previousCaptions?: string[]
}

export type CaptionDraft = {
  text: string
  /** false khi sau các lần viết lại vẫn còn lỗi giọng thương hiệu: bài phải chờ người duyệt xem lại. */
  ok: boolean
  issues: string[]
}

export function buildCaptionPrompt(ctx: CaptionContext, attemptNote?: string): string {
  const previous = (ctx.previousCaptions || []).slice(0, 5)
  return `Viết caption tiếng Việt cho một bài đăng Google Business Profile (topicType STANDARD).
Doanh nghiệp: ${ctx.name}
Ngành: ${ctx.industry || 'chưa rõ'}
Khu vực: ${ctx.area || 'chưa rõ'}
Giọng thương hiệu: ${ctx.brandVoice || 'điềm tĩnh, tinh tế, không khoa trương'}
Chủ đề bài: ${ctx.topic || 'cập nhật hoạt động'}
Ảnh đang đăng: ${ctx.aiDescription || 'không có mô tả'}
Nhãn ảnh: ${(ctx.aiTags || []).join(', ') || 'không có'}

${BRAND_VOICE_RULES}

Yêu cầu thêm:
- Khoảng 60 đến 120 từ, 2 đến 3 đoạn ngắn.
- Lồng dịch vụ và khu vực (nếu có) một cách tự nhiên.
- Không lặp câu mở đầu hoặc lời mời của các caption gần đây:
${previous.length ? previous.map((c, i) => `${i + 1}. ${c}`).join('\n') : '(chưa có)'}
${attemptNote || ''}
Chỉ trả về phần caption, không giải thích, không bọc markdown.`
}

export async function generateCaptionDraft(ctx: CaptionContext): Promise<CaptionDraft> {
  let note = ''
  let last: CaptionDraft = { text: '', ok: false, issues: ['chưa viết được'] }
  for (let i = 0; i < 3; i++) {
    const raw = (await askClaude(buildCaptionPrompt(ctx, note), { maxTokens: 800 })).trim()
    const text = polishCaption(stripPhoneNumbers(raw.replace(/^```(?:text)?/i, '').replace(/```$/i, '').trim()))
    const safe = assertCaptionSafe(text)
    const voice = checkBrandVoice(text)
    const clash = (ctx.previousCaptions || []).some((p) => isCaptionTooSimilar(text, p))
    last = { text, ok: safe.ok && voice.ok, issues: [...(safe.ok ? [] : [safe.reason === 'phone' ? 'có số điện thoại' : 'sai độ dài']), ...voice.issues] }
    if (last.ok && !clash) return last
    const why = [...last.issues, ...(clash ? ['quá giống caption cũ'] : [])].join('; ')
    note = `Bản trước chưa đạt (${why}). Viết lại và tuân thủ đúng toàn bộ quy tắc giọng thương hiệu.`
  }
  return last
}

/** Giữ chữ ký cũ cho nơi chỉ cần chuỗi. */
export async function generateCaption(ctx: CaptionContext): Promise<string> {
  return (await generateCaptionDraft(ctx)).text
}
