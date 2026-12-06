// Fair-use (chống lạm dụng) cho gói TRẢ PHÍ. THUẦN (không đụng DB) để test được; phần đọc DB ở fair-use-server.ts.
//
// Nguyên tắc (chủ quán chốt 6/12/2026): gói trả phí KHÔNG có hạn mức số lượng cố định theo gói (bao nhiêu bài/ảnh/phản hồi
// review/lần quét mỗi tuần). Công việc chạy theo những gì hệ thống/lịch tạo ra. Thay vào đó là các TRẦN CHỐNG LẠM DỤNG đặt rất cao
// (gấp nhiều lần mức dùng bình thường của một quán), ba lớp:
//   1) Trần mỗi tháng / mỗi ngày cho hành động tốn tiền thật (AI, quét lưới, gọi API trả phí) — số ở FAIR_USE bên dưới.
//   2) Giới hạn tốc độ theo người dùng (chống bấm liên tục / vòng lặp script) — AI_BURST_LIMITS.
//   3) Cầu dao chi phí: tổng chi phí ƯỚC TÍNH của 1 workspace trong 1 ngày vượt DAILY_COST_BREAKER_VND thì tạm khoá các hành động tốn tiền
//      tới 0h (giờ VN) và ghi nhật ký cho nhân viên (agency_actions, kind = 'fair_use_trip').
// Không có con số nào trong số này hiện ra cho khách (không có "đã dùng X/Y" ở gói trả phí). Gói Miễn phí GIỮ NGUYÊN hạn mức cũ
// (RANK_GRID_LIMITS.free / REVIEW_LIMITS.free / AUDIT_QUOTA_PER_CLIENT); các trần ngày + cầu dao áp cho mọi gói vì bình thường không ai chạm tới.
// Cơ sở số liệu (đơn giá thật có trong code/docs): xem docs/PRICING.md mục "Fair-use".

/** Tỉ giá dùng để quy USD -> VND (khớp docs/AUDIT_SCORING.md). */
export const USD_VND = 26_800

/** Đơn giá ƯỚC TÍNH mỗi lượt (VND). Nguồn: docs/AUDIT_SCORING.md, lib/billing/plans.ts, README.md, lib/rankgrid/dataforseo.ts. */
export const UNIT_COST_VND = {
  /** Audit: ≤13.500đ lần đầu (Claude ≤3.400 + Outscraper ≤4.000 + review đối thủ ≤4.700 + lưới mini 1.300 + SearchApi/SerpApi ~100). */
  audit: 13_500,
  /** Lập kế hoạch AI: 1 lượt Claude Sonnet (max_tokens mặc định 2000, prompt dài) + ngữ cảnh audit. */
  plan: 3_500,
  /** Tạo việc từ kế hoạch: tương đương 1 lượt Claude. */
  'tasks-generate-from-plan': 3_500,
  /** Viết bài/nội dung: 1 lượt Claude ngắn. */
  content: 700,
  /** Tìm doanh nghiệp (Places/Outscraper ~ $0,02/lần). */
  'place-search': 700,
  /** 1 bản nháp phản hồi review (Claude Sonnet, max_tokens 700, ≤2 lần gọi). */
  reviewDraft: 170,
  /** "Kiểm tra review ngay": Outscraper ~$3/1.000 review (≤ ~100 review/lần) hoặc SearchApi/SerpApi ~$0,004–0,025. */
  reviewCheck: 2_500,
} as const

export type AiEndpoint = 'audit' | 'plan' | 'content' | 'tasks-generate-from-plan' | 'place-search'

export type BurstLimit = {
  /** Số lượt tối đa mỗi USER trong perUserWindowMinutes. */
  perUserMax: number
  perUserWindowMinutes: number
  /** Số lượt tối đa cả WORKSPACE trong perWorkspaceWindowMinutes. */
  perWorkspaceMax: number
  perWorkspaceWindowMinutes: number
}

/** Giới hạn tốc độ theo người dùng/workspace cho endpoint gọi AI (đã có từ trước; chuyển về đây để có MỘT nơi cấu hình). */
export const AI_BURST_LIMITS: Record<AiEndpoint, BurstLimit> = {
  audit: { perUserMax: 5, perUserWindowMinutes: 10, perWorkspaceMax: 20, perWorkspaceWindowMinutes: 60 },
  plan: { perUserMax: 5, perUserWindowMinutes: 10, perWorkspaceMax: 20, perWorkspaceWindowMinutes: 60 },
  content: { perUserMax: 10, perUserWindowMinutes: 10, perWorkspaceMax: 40, perWorkspaceWindowMinutes: 60 },
  'tasks-generate-from-plan': { perUserMax: 5, perUserWindowMinutes: 10, perWorkspaceMax: 15, perWorkspaceWindowMinutes: 60 },
  'place-search': { perUserMax: 20, perUserWindowMinutes: 10, perWorkspaceMax: 60, perWorkspaceWindowMinutes: 60 },
}

export const FAIR_USE = {
  /** Trần theo NGÀY (giờ VN) mỗi workspace cho endpoint gọi AI. Một quán dùng bình thường: vài lượt/ngày. */
  aiPerWorkspacePerDay: { audit: 10, plan: 10, content: 300, 'tasks-generate-from-plan': 20, 'place-search': 300 } as Record<AiEndpoint, number>,

  /** Audit mỗi doanh nghiệp: tối đa trong 30 ngày (rolling) và trong 1 ngày (giờ VN). Gói Miễn phí vẫn 3 lần/30 ngày. */
  auditPerClientPer30Days: 20,
  auditPerClientPerDay: 3,

  rank: {
    /** Từ khoá theo dõi mỗi doanh nghiệp (trần chống lạm dụng; dùng bình thường 5–10). */
    maxKeywordsPerClient: 30,
    /** Trần điểm quét mỗi tháng mỗi doanh nghiệp. Bình thường ~2.500 (10 từ khoá × 49 điểm × ~4,3 tuần + vài lần quét tay). */
    monthlyPointsPerClient: 15_000,
    /** Quét tay: trần mỗi tháng và mỗi ngày của workspace. */
    manualScansPerMonth: 120,
    manualScansPerDay: 12,
  },

  review: {
    /** Bản nháp AI: trần mỗi tháng và mỗi ngày của workspace. Bình thường 10–150/tháng. */
    draftsPerMonth: 1_500,
    draftsPerDay: 100,
    /** "Kiểm tra review ngay" (gọi nguồn trả phí): trần mỗi tháng của doanh nghiệp (đã có thêm cooldown 1 giờ giữa 2 lần). */
    manualChecksPerMonth: 100,
    /** Mỗi lượt cron: số bản nháp tự soạn cho 1 doanh nghiệp, số việc xử lý review xấu. Phần dư chuyển sang lượt cron kế tiếp. */
    autoDraftsPerClientRun: 30,
    negativeTasksPerRun: 20,
  },
} as const

/**
 * Cầu dao chi phí: chi phí ƯỚC TÍNH tối đa của 1 workspace trong 1 ngày (giờ VN).
 * Một quán bình thường tốn ~5.000–6.000đ/ngày (audit ~450 + quét lưới ~1.100 + nháp review ~850 + AI ~2.000);
 * 150.000đ = ~25 lần mức đó và ~11% giá 1 tháng gói rẻ nhất, nên chỉ chạm khi bị lạm dụng/lỗi vòng lặp.
 * Ghi đè bằng env FAIR_USE_DAILY_COST_BREAKER_VND (số nguyên 10.000 – 5.000.000).
 */
export const DAILY_COST_BREAKER_VND = 150_000

export function dailyCostBreakerVnd(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.FAIR_USE_DAILY_COST_BREAKER_VND)
  return Number.isInteger(n) && n >= 10_000 && n <= 5_000_000 ? n : DAILY_COST_BREAKER_VND
}

/** Gói Miễn phí là gói có đếm lượt hiển thị cho khách ("đã dùng X/Y"); gói trả phí thì không hiện con số nào. */
export function isMeteredPlan(plan: unknown): boolean {
  return plan === 'free' || plan == null || plan === ''
}

export type DailyUsage = {
  /** Số lượt đã chạy hôm nay theo endpoint AI (bảng ai_usage_events). */
  ai?: Partial<Record<AiEndpoint, number>>
  /** Bản nháp review đã soạn hôm nay (bảng review_draft_events). */
  reviewDrafts?: number
  /** Chi phí quét lưới hôm nay, USD (bảng rank_scans.cost_usd). */
  rankCostUsd?: number
}

/** Chi phí ước tính (VND) của một ngày dùng, làm tròn lên. Thuần. */
export function estimateDailyCostVnd(u: DailyUsage): number {
  let v = 0
  for (const [k, n] of Object.entries(u.ai || {})) v += (UNIT_COST_VND[k as AiEndpoint] ?? 0) * Math.max(0, Number(n) || 0)
  v += UNIT_COST_VND.reviewDraft * Math.max(0, u.reviewDrafts || 0)
  v += Math.max(0, u.rankCostUsd || 0) * USD_VND
  return Math.ceil(v)
}

/** Cầu dao: true = đã chạm trần (chi phí đã tốn + chi phí hành động sắp chạy > trần). */
export function breakerTripped(spentVnd: number, nextCostVnd: number, limitVnd: number = dailyCostBreakerVnd()): boolean {
  return spentVnd + Math.max(0, nextCostVnd) > limitVnd
}

/** 0h (giờ VN, UTC+7) của ngày chứa `now`, trả về mốc UTC. Thuần. */
export function vnDayStartUtc(now: Date = new Date()): Date {
  const vn = new Date(now.getTime() + 7 * 3_600_000)
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - 7 * 3_600_000)
}

/** Thông báo cho khách khi chạm trần/cầu dao: không nêu con số, không đổ lỗi. */
export const FAIR_USE_MESSAGE =
  'Hệ thống đang tạm giữ thao tác này để bảo vệ tài khoản của anh/chị (phát hiện lượng yêu cầu bất thường). Đội ngũ đã được báo và sẽ xử lý trong ngày; việc theo lịch vẫn chạy bình thường.'
