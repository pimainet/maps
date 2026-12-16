// Tên model Claude dùng chung cho soạn bài, audit và phân tích ảnh.
// Mặc định giữ đúng model đang chạy. Khi Anthropic đổi tên / ngừng model, đặt ANTHROPIC_MODEL trên Vercel rồi redeploy,
// không cần sửa code. Giá trị rỗng hoặc có ký tự lạ thì bỏ qua và dùng mặc định.
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5'

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,99}$/

export function claudeModel(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.ANTHROPIC_MODEL || '').trim()
  return MODEL_RE.test(raw) ? raw : DEFAULT_CLAUDE_MODEL
}
