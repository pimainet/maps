// Fair-use (SML-21 follow-up): gói trả phí không còn hạn mức số lượng theo gói, chỉ có trần chống lạm dụng + cầu dao chi phí.
import assert from 'node:assert/strict'
import {
  AI_BURST_LIMITS, DAILY_COST_BREAKER_VND, FAIR_USE, UNIT_COST_VND, USD_VND, breakerTripped, dailyCostBreakerVnd, estimateDailyCostVnd, isMeteredPlan, vnDayStartUtc,
} from '../lib/billing/fair-use'
import { checkDailyBudget } from '../lib/billing/fair-use-server'
import { ENTITLEMENTS, RANK_GRID_LIMITS, REVIEW_LIMITS, type PlanKey } from '../lib/billing/plans'

const PAID: PlanKey[] = ['basic', 'done_for_you', 'full']

async function main() {
  // 1) Gói Miễn phí GIỮ NGUYÊN hạn mức cũ, và vẫn có đếm lượt hiển thị.
  const rf = RANK_GRID_LIMITS.free, vf = REVIEW_LIMITS.free
  assert.deepEqual([rf.gridSizes, rf.maxKeywords, rf.frequency, rf.manualScansPerMonth, rf.trialScans, rf.monthlyPointCap, rf.metered], [[5], 1, 'none', 0, 1, 25, true])
  assert.deepEqual([vf.frequency, vf.autoDraft, vf.monthlyDrafts, vf.ownerLink, vf.postViaMake, vf.manualChecksPerMonth, vf.metered], ['none', false, 5, false, false, 0, true])
  assert.equal(ENTITLEMENTS.free.taskLimit, 3)
  assert.equal(ENTITLEMENTS.free.auditActionLimit, 3)
  assert.ok(isMeteredPlan('free') && !isMeteredPlan('basic') && !isMeteredPlan('done_for_you') && !isMeteredPlan('full'))

  // 2) Gói trả phí: cùng một bộ trần cho cả 3 gói (không khác nhau theo số lượng), không đếm lượt, không giới hạn việc/đề xuất.
  for (const k of PAID) {
    assert.deepEqual(RANK_GRID_LIMITS[k], RANK_GRID_LIMITS.basic)
    assert.equal(RANK_GRID_LIMITS[k].metered, false)
    assert.equal(REVIEW_LIMITS[k].metered, false)
    assert.equal(REVIEW_LIMITS[k].frequency, 'daily')
    assert.equal(REVIEW_LIMITS[k].monthlyDrafts, FAIR_USE.review.draftsPerMonth)
    assert.equal(REVIEW_LIMITS[k].manualChecksPerMonth, FAIR_USE.review.manualChecksPerMonth)
    assert.equal(RANK_GRID_LIMITS[k].maxKeywords, FAIR_USE.rank.maxKeywordsPerClient)
    assert.equal(RANK_GRID_LIMITS[k].monthlyPointCap, FAIR_USE.rank.monthlyPointsPerClient)
    assert.equal(ENTITLEMENTS[k].taskLimit, null)
    assert.equal(ENTITLEMENTS[k].auditActionLimit, null)
  }
  assert.equal(REVIEW_LIMITS.basic.ownerLink, true) // khác nhau chỉ ở TÍNH NĂNG, không phải số lượng
  assert.equal(REVIEW_LIMITS.done_for_you.ownerLink, false)

  // 3) Trần đủ cao so với mức dùng bình thường của 1 quán (mô hình: 10 từ khoá 7x7 hàng tuần, ~30 review/tháng, 1 audit/tháng).
  const normalPointsPerMonth = 10 * 49 * 5 + 4 * 49
  assert.ok(FAIR_USE.rank.monthlyPointsPerClient >= normalPointsPerMonth * 5, 'trần điểm quét ≥ 5× mức bình thường')
  assert.ok(FAIR_USE.rank.monthlyPointsPerClient >= 30 * 81 * 5, 'đủ cho 30 từ khoá lưới 9x9 theo lịch hàng tuần')
  assert.ok(FAIR_USE.review.draftsPerMonth >= 30 * 10 && FAIR_USE.review.draftsPerDay * 28 >= FAIR_USE.review.draftsPerMonth * 0.5)
  assert.ok(FAIR_USE.auditPerClientPer30Days >= 3 * 5, 'audit: gấp ≥ 5× mức free')
  assert.ok(FAIR_USE.review.autoDraftsPerClientRun > 6 && FAIR_USE.review.negativeTasksPerRun > 5, 'mỗi lượt cron xử lý nhiều hơn mức cũ 6/5')

  // 4) Cầu dao chi phí: 1 ngày bình thường ≪ trần; lạm dụng thì chạm.
  // Ngày bận bình thường (có 1 audit đầy đủ) và ngày trung bình (1 audit/tháng).
  const busyDay = estimateDailyCostVnd({ ai: { audit: 1, content: 3 }, reviewDrafts: 5, rankCostUsd: (10 * 49 * 0.0006) / 7 })
  const avgDay = estimateDailyCostVnd({ ai: { content: 3 }, reviewDrafts: 5, rankCostUsd: (10 * 49 * 0.0006) / 7 }) + Math.round(UNIT_COST_VND.audit / 30)
  assert.ok(busyDay < 20_000, `ngày bận ${busyDay}đ`)
  assert.ok(avgDay < 7_000, `ngày trung bình ${avgDay}đ`)
  assert.ok(DAILY_COST_BREAKER_VND >= busyDay * 8, 'cầu dao ≥ 8× ngày bận bình thường')
  assert.ok(DAILY_COST_BREAKER_VND >= avgDay * 20, 'cầu dao ≥ 20× ngày trung bình')
  assert.ok(DAILY_COST_BREAKER_VND <= 200_000, 'cầu dao ≤ ~15% giá tháng gói rẻ nhất')
  assert.equal(breakerTripped(0, 13_500), false)
  assert.equal(breakerTripped(DAILY_COST_BREAKER_VND, 1), true)
  assert.equal(breakerTripped(DAILY_COST_BREAKER_VND - 100, 100), false, 'đúng bằng trần vẫn cho chạy')
  const abuse = estimateDailyCostVnd({ ai: { audit: FAIR_USE.aiPerWorkspacePerDay.audit }, reviewDrafts: FAIR_USE.review.draftsPerDay })
  assert.equal(abuse, UNIT_COST_VND.audit * 10 + UNIT_COST_VND.reviewDraft * 100)
  assert.ok(breakerTripped(abuse, UNIT_COST_VND.plan), 'spam audit + nháp review trong 1 ngày bị cầu dao chặn')
  assert.equal(estimateDailyCostVnd({ rankCostUsd: 1 }), USD_VND)
  assert.equal(dailyCostBreakerVnd({}), DAILY_COST_BREAKER_VND)
  assert.equal(dailyCostBreakerVnd({ FAIR_USE_DAILY_COST_BREAKER_VND: '300000' }), 300_000)
  assert.equal(dailyCostBreakerVnd({ FAIR_USE_DAILY_COST_BREAKER_VND: '5' }), DAILY_COST_BREAKER_VND, 'giá trị vô lý bị bỏ qua')

  // 5) Giới hạn tốc độ theo user không đổi so với trước (burst).
  assert.deepEqual(AI_BURST_LIMITS.audit, { perUserMax: 5, perUserWindowMinutes: 10, perWorkspaceMax: 20, perWorkspaceWindowMinutes: 60 })
  assert.deepEqual(AI_BURST_LIMITS.content, { perUserMax: 10, perUserWindowMinutes: 10, perWorkspaceMax: 40, perWorkspaceWindowMinutes: 60 })

  // 6) Mốc 0h giờ VN.
  assert.equal(vnDayStartUtc(new Date('2026-12-06T20:00:00Z')).toISOString(), '2026-12-06T17:00:00.000Z', '03h07/12 VN -> 0h07/12 = 17h06/12 UTC')
  assert.equal(vnDayStartUtc(new Date('2026-12-06T10:00:00Z')).toISOString(), '2026-12-05T17:00:00.000Z')

  // 7) checkDailyBudget với DB giả: cho qua khi bình thường; chặn + ghi nhật ký 1 lần/ngày khi vượt.
  const inserts: Array<{ t: string; r: any }> = []
  const mkDb = (tables: Record<string, any[]>) =>
    ({
      from(t: string) {
        const rows = tables[t] || []
        const q: any = {
          select: () => q, eq: () => q, gte: () => q, limit: () => q, not: () => q,
          insert: (r: any) => { inserts.push({ t, r }); tables[t] = [...rows, r]; return Promise.resolve({ error: null }) },
          then: (res: any) => res({ data: rows, count: rows.length, error: null }),
        }
        return q
      },
    }) as any
  const now = new Date('2026-12-06T05:00:00Z')
  const origErr = console.error; console.error = () => {} // bỏ log cầu dao trong test
  assert.deepEqual(await checkDailyBudget('w1', 'audit', UNIT_COST_VND.audit, now, mkDb({ ai_usage_events: [{ endpoint: 'audit' }] })), { ok: true })
  assert.equal(inserts.length, 0)
  const heavy = Array.from({ length: 10 }, () => ({ endpoint: 'audit' }))
  const tables = { ai_usage_events: heavy, review_draft_events: Array.from({ length: 100 }, () => ({})) }
  const db = mkDb(tables)
  const r1 = await checkDailyBudget('w1', 'plan', UNIT_COST_VND.plan, now, db)
  assert.equal(r1.ok, false)
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].t, 'agency_actions')
  assert.deepEqual([inserts[0].r.kind, inserts[0].r.workspace_id, inserts[0].r.actor], ['fair_use_trip', 'w1', null])
  assert.equal(inserts[0].r.ref_id, '2026-12-05', 'khoá theo ngày giờ VN (0h = 17h UTC hôm trước)')
  const r2 = await checkDailyBudget('w1', 'plan', UNIT_COST_VND.plan, now, db)
  assert.equal(r2.ok, false)
  assert.equal(inserts.length, 1, 'chỉ ghi nhật ký 1 lần mỗi ngày, không spam nhân viên')
  // lỗi đọc DB -> cho qua (không chặn quán bình thường vì sự cố hạ tầng)
  const broken: any = { from: () => { throw new Error('db down') } }
  assert.deepEqual(await checkDailyBudget('w1', 'plan', 1, now, broken), { ok: true })
  console.error = origErr

  console.log('test-fair-use: OK')
}

main().catch((e) => { console.error(e); process.exit(1) })
