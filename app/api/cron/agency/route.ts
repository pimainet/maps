// Cron hằng ngày (Vercel Hobby: 1 lần/ngày):
//  1) Ngày 1–7 hằng tháng (giờ VN): báo cáo giá trị tháng vừa qua cho MỌI khách gói trả phí chưa có (SML-23, không phụ thuộc cờ Làm hộ).
//     Khách Làm Hộ / Toàn Diện (khi công cụ nhân viên bật): BẢN NHÁP, nhân viên xem rồi bấm "Gửi cho khách" ở /agency.
//     Khách Tự Động: tự công bố + gửi email (chỉ khi báo cáo có ít nhất 1 khối số liệu).
//  2) Email tóm tắt việc đang chờ cho admin (bài/phản hồi chờ duyệt, việc quá hạn, báo cáo cần gửi, yêu cầu tư vấn) — chỉ gửi khi có việc.
//     Tắt bằng AGENCY_DIGEST_DISABLED=true.
// Phần tóm tắt cho nhân viên cần NEXT_PUBLIC_DONE_FOR_YOU_ENABLED=true. Bảo vệ bằng CRON_SECRET như các cron khác.
import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { DONE_FOR_YOU_ENABLED } from '@/lib/features'
import { appUrl } from '@/lib/notifications'
import { notifyAdmins } from '@/lib/billing/reconcile'
import { vnDayOfMonth } from '@/lib/agency/report'
import { agencyDigestHasWork, buildAgencyDigestEmail } from '@/lib/agency/emails'
import { loadQueue, runMonthlyReportCron } from '@/lib/agency/server'
import { AUTO_POST_ENABLED } from '@/lib/features'
import { autopostAlertMessage, evaluateAutopostHealth, loadAutopostHealth } from '@/lib/autopost/health'
import { sendOpsAlert } from '@/lib/ops-alert'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const a = Buffer.from(req.headers.get('authorization') || '')
  const b = Buffer.from(`Bearer ${secret}`)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: 'Chưa đặt CRON_SECRET nên route này đang tắt.' }, { status: 503 })
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const out: Record<string, unknown> = {}
  const now = new Date()
  const deadline = Date.now() + 100_000

  // 0) Sức khoẻ tự đăng bài (chạy ~9:30 giờ VN, sau lượt Make 9:00). Chỉ đọc; có vấn đề thì gọi móc cảnh báo
  //    (mặc định chỉ ghi log, gửi email/webhook khi đã bật bằng biến môi trường). Lỗi ở bước này không làm hỏng cron.
  if (AUTO_POST_ENABLED) {
    try {
      const report = evaluateAutopostHealth(await loadAutopostHealth(supabaseAdmin, now), now)
      out.autopost_health = { ok: report.ok, issues: report.issues.map((i) => ({ level: i.level, code: i.code, client_id: i.client_id ?? null })) }
      if (!report.ok) (out.autopost_health as any).alert = await sendOpsAlert(autopostAlertMessage(report), { admin: supabaseAdmin })
    } catch (e: any) {
      console.error('autopost health check failed:', e?.message || e)
      out.autopost_health = { error: 'Không kiểm tra được tình trạng tự đăng.' }
    }
  }

  try {
    // 1) Báo cáo giá trị tháng vừa qua (SML-23): mọi gói trả phí. Làm Hộ / Toàn Diện = bản nháp cho nhân viên; Tự Động = tự gửi.
    if (vnDayOfMonth(now) <= 7) out.reports = await runMonthlyReportCron(supabaseAdmin, now, deadline)
    else out.reports = { skipped: 'ngoài ngày 1–7' }

    // 2) Tóm tắt cho nhân viên
    if (!DONE_FOR_YOU_ENABLED) {
      out.digest = { skipped: 'DONE_FOR_YOU_ENABLED tắt' }
    } else if (process.env.AGENCY_DIGEST_DISABLED === 'true') {
      out.digest = { skipped: 'AGENCY_DIGEST_DISABLED' }
    } else {
      const q = await loadQueue(supabaseAdmin, now)
      const { count: leads } = await supabaseAdmin.from('consultation_requests').select('id', { count: 'exact', head: true }).in('status', ['new', 'contacted', 'quoted'])
      const digest = { posts: q.totals.posts, reviews: q.totals.reviews, urgentReviews: q.totals.urgentReviews, tasks: q.totals.tasksOverdue, reportsDue: q.totals.reportsDue, leads: leads || 0 }
      out.digest = { ...digest, sent: 0 }
      if (agencyDigestHasWork(digest)) (out.digest as any).sent = await notifyAdmins(supabaseAdmin, buildAgencyDigestEmail(digest, `${appUrl()}/agency`))
    }
    return NextResponse.json({ ok: true, ...out })
  } catch (e: any) {
    console.error('agency cron failed:', e?.message || e)
    return NextResponse.json({ ok: false, ...out, error: 'Lỗi khi chạy cron Làm hộ.' }, { status: 500 })
  }
}
