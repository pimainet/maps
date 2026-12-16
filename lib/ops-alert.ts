/**
 * Móc cảnh báo vận hành. Mặc định CHỈ ghi log (console.error, xem trong Vercel Logs) — không gửi gì ra ngoài.
 * Bật thêm kênh bằng biến môi trường, do chủ hệ thống tự chọn:
 *  - OPS_ALERT_WEBHOOK_URL=https://...  POST JSON { text, subject, lines } (ví dụ webhook Make chuyển sang Telegram/Zalo).
 *  - AUTOPOST_ALERT_EMAIL=true          gửi email cho admin qua kênh email sẵn có (notifyAdmins / Resend).
 * Không bao giờ throw: cảnh báo hỏng không được làm hỏng luồng chính.
 */
export type OpsAlert = { subject: string; lines: string[] }
export type OpsAlertResult = { logged: true; webhook: 'sent' | 'skipped' | 'failed'; email: number | 'skipped' | 'failed' }

type Env = Record<string, string | undefined>

export function alertWebhookUrl(env: Env = process.env): string | null {
  const raw = (env.OPS_ALERT_WEBHOOK_URL || '').trim()
  if (!raw) return null
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

export function alertEmailEnabled(env: Env = process.env): boolean {
  return env.AUTOPOST_ALERT_EMAIL === 'true'
}

export async function sendOpsAlert(
  alert: OpsAlert,
  opts: { env?: Env; fetchImpl?: typeof fetch; admin?: any; sendEmailToAdmins?: (admin: any, msg: { subject: string; html: string; text: string }) => Promise<number> } = {},
): Promise<OpsAlertResult> {
  const env = opts.env ?? process.env
  const text = [alert.subject, ...alert.lines].join('\n')
  const out: OpsAlertResult = { logged: true, webhook: 'skipped', email: 'skipped' }
  try {
    console.error('[ops-alert]', text.slice(0, 2000))
  } catch {}

  const url = alertWebhookUrl(env)
  if (url) {
    try {
      const f = opts.fetchImpl ?? fetch
      const res = await f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, subject: alert.subject, lines: alert.lines }),
        signal: AbortSignal.timeout(5000),
      })
      out.webhook = res.ok ? 'sent' : 'failed'
    } catch {
      out.webhook = 'failed'
    }
  }

  if (alertEmailEnabled(env)) {
    try {
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const msg = { subject: alert.subject, text, html: `<p><b>${esc(alert.subject)}</b></p><pre>${esc(alert.lines.join('\n'))}</pre>` }
      let admin = opts.admin
      if (!admin) admin = (await import('@/lib/supabase/admin')).supabaseAdmin
      const send = opts.sendEmailToAdmins ?? (await import('@/lib/billing/reconcile')).notifyAdmins
      out.email = await send(admin, msg)
    } catch {
      out.email = 'failed'
    }
  }
  return out
}
