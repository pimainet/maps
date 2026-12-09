// Định nghĩa gói + quyền lợi. THUẦN (không đụng DB) để test được; mọi giá tính ở server từ đây.
//
// 3 gói bán (SML-21, chốt 6/12/2026). Khoá nội bộ giữ nguyên để KHÔNG cần migration (payments/subscriptions
// đã cho phép 'basic' | 'full' | 'done_for_you' từ migration 032):
//   basic        = Gói Tự Động   1.351.000đ/tháng  (hệ thống soạn, tự đăng lên Google sau khi chủ quán duyệt)
//   done_for_you = Gói Làm Hộ    2.992.000đ/tháng  (đội ngũ làm hộ + duyệt 1 chạm qua Zalo + trợ lý fanpage)
//   full         = Gói Toàn Diện 6.290.000đ/tháng  (Làm Hộ + website + tên miền)
// Tên cũ: basic = "Khởi động" 349k, full = "Nâng cao" 799k, done_for_you = "Làm hộ" 2.490.000đ (bán qua tư vấn).
import { FAIR_USE } from './fair-use'

export type PlanKey = 'free' | 'basic' | 'full' | 'done_for_you'
export type PaidPlan = Exclude<PlanKey, 'free'>
/** Cả 3 gói đều tự mua (tạo đơn + QR trên /billing); admin vẫn tạo được đơn riêng ở /agency. */
export type SelfServePlan = PaidPlan
/** 1 = 1 tháng. 3 = ưu đãi "trả 2 tháng, dùng 3 tháng": thu 2 × giá tháng, cấp 3 tháng sử dụng. */
export type PeriodMonths = 1 | 3

export const PERIODS: PeriodMonths[] = [1, 3]

/** Thứ tự hiển thị: gói cao nhất trước (Toàn Diện → Làm Hộ → Tự Động), cả máy tính lẫn điện thoại. */
export const PLAN_ORDER: PaidPlan[] = ['full', 'done_for_you', 'basic']

export const PLAN_LABEL: Record<PlanKey, string> = { free: 'Miễn phí', basic: 'Tự Động', done_for_you: 'Làm Hộ', full: 'Toàn Diện' }

/** Giá 1 tháng (VND). Đổi giá = sửa ở đây (đơn đã tạo giữ nguyên số tiền lúc tạo). */
export const MONTHLY_PRICE_VND: Record<PaidPlan, number> = { basic: 1_351_000, done_for_you: 2_992_000, full: 6_290_000 }

/** Ưu đãi chung cho cả 3 gói: trả 2 tháng, dùng 3 tháng. */
export const PROMO_PAID_MONTHS = 2
export const PROMO_ACCESS_MONTHS = 3

/** Số tháng PHẢI TRẢ cho kỳ mua (3 tháng sử dụng = trả 2 tháng). */
export function paidMonthsFor(months: PeriodMonths): number {
  return months === PROMO_ACCESS_MONTHS ? PROMO_PAID_MONTHS : months
}

/** Số tiền (VND) của 1 đơn: 1 tháng = giá tháng; kỳ 3 tháng = 2 × giá tháng (chính xác, không làm tròn). */
export function priceFor(plan: PaidPlan, months: PeriodMonths): number {
  return MONTHLY_PRICE_VND[plan] * paidMonthsFor(months)
}

/** Giá quy ra mỗi tháng khi dùng ưu đãi, làm tròn 5.000đ để hiển thị "~" (900.000 / 1.995.000 / 4.195.000). Chỉ để HIỂN THỊ. */
export function effectiveMonthlyDisplay(plan: PaidPlan): number {
  return Math.round(priceFor(plan, 3) / PROMO_ACCESS_MONTHS / 5000) * 5000
}

/** Giá quy ra mỗi ngày (giá tháng ÷ 30), làm tròn 100đ để hiển thị "~" (45.000 / 99.700 / 209.700). Chỉ để HIỂN THỊ. */
export function dailyEquivalentDisplay(plan: PaidPlan): number {
  return Math.round(MONTHLY_PRICE_VND[plan] / 30 / 100) * 100
}

/** Số tiền mẫu dùng trong câu ROI — luôn gắn chữ "Ví dụ", không phải số liệu thống kê. */
export const EXAMPLE_CUSTOMER_VALUE_VND = 300_000

/** Số khách mẫu (làm tròn lên) để đủ chi phí 1 tháng, dựa trên EXAMPLE_CUSTOMER_VALUE_VND. */
export function exampleCustomersToCover(plan: PaidPlan): number {
  return Math.ceil(MONTHLY_PRICE_VND[plan] / EXAMPLE_CUSTOMER_VALUE_VND)
}

/** Câu ROI một dòng. Luôn bắt đầu bằng "Ví dụ". */
export function roiLine(plan: PaidPlan): string {
  const n = exampleCustomersToCover(plan)
  const v = EXAMPLE_CUSTOMER_VALUE_VND.toLocaleString('vi-VN')
  return `Ví dụ: nếu một khách chi ${v}đ, khoảng ${n} khách/tháng là đủ chi phí gói này.`
}

export const POPULAR_PLAN: PaidPlan = 'done_for_you'
export const POPULAR_BADGE = 'Được chọn nhiều nhất'

/** Banner ưu đãi trên /billing. */
export const PROMO_BANNER = `Đăng ký ${PROMO_PAID_MONTHS} tháng, dùng ${PROMO_ACCESS_MONTHS} tháng — áp dụng cho cả 3 gói`

/** Tên miền (gói Toàn Diện): miễn phí năm đầu, khách tự trả phí gia hạn từ năm 2 (SML-23). Nguồn duy nhất cho mọi chỗ nhắc tới. */
export const DOMAIN_RENEWAL_NOTE = 'Tên miền miễn phí năm đầu; từ năm 2 anh/chị chỉ trả phí gia hạn tên miền (phí do nhà cung cấp tên miền thu).'

export type PlanGift = { badge: string; note?: string }

/** Lời bán trên thẻ gói (SML-21). Nguồn duy nhất; trang /billing chỉ hiển thị, không tự viết thêm. */
export type PlanCopy = {
  tagline: string
  bullets: string[]
  gift: PlanGift | null
}

export const PLAN_COPY: Record<PaidPlan, PlanCopy> = {
  basic: {
    tagline: 'Hệ thống soạn và đăng, anh/chị chỉ bấm duyệt.',
    bullets: [
      'Soạn bài đăng, ảnh và câu trả lời đánh giá',
      'Tự đăng lên Google sau khi anh/chị duyệt',
      'Kiểm tra hồ sơ, theo dõi thứ hạng với 3 đối thủ',
      'Báo cáo hằng tháng: khách tăng bao nhiêu, so với tháng trước',
    ],
    gift: null,
  },
  done_for_you: {
    tagline: 'Đội ngũ làm hộ, anh/chị chỉ duyệt trên Zalo.',
    bullets: [
      'Gồm toàn bộ gói Tự Động',
      'Làm hộ giờ mở cửa, menu, đánh giá khó, theo dõi thứ hạng',
      'Duyệt 1 chạm trên Zalo',
      'Màn hình chủ quán xem từng việc đã làm',
    ],
    gift: { badge: 'Tặng trợ lý AI fanpage' },
  },
  full: {
    tagline: 'Làm Hộ, thêm website và tên miền của anh/chị.',
    bullets: [
      'Gồm toàn bộ gói Làm Hộ',
      'Tặng website (hosting miễn phí), SEO và tên miền năm đầu',
      'Từ năm 2, anh/chị chỉ trả phí gia hạn tên miền',
      'Website thuộc về anh/chị, kể cả khi ngừng dùng',
    ],
    gift: { badge: 'Tặng website + tên miền năm đầu + SEO', note: 'Website thuộc về anh/chị. Tên miền miễn phí năm đầu, từ năm 2 anh/chị trả phí gia hạn.' },
  },
}

export type InvestReason = { id: 'map' | 'fanpage' | 'website' | 'together' | 'habit'; title: string; text: string }

/** 5 lý do đầu tư — câu ngắn, không dùng số liệu thống kê. */
export const INVEST_REASONS: InvestReason[] = [
  { id: 'map', title: 'Có mặt lúc khách đang tìm', text: 'Khi cần một quán gần đây, nhiều người mở Google Maps trước. Hồ sơ có ảnh, giờ mở cửa và đánh giá giúp quán hiện ra đúng lúc đó.' },
  { id: 'fanpage', title: 'Giữ mối với khách đã biết quán', text: 'Fanpage là nơi thông báo, giải đáp và cho thấy quán vẫn đang hoạt động — không chỉ để tìm khách mới.' },
  { id: 'website', title: 'Một chỗ đứng thuộc về anh/chị', text: 'Website là mảnh đất của quán: giới thiệu dịch vụ, nhận liên hệ, không phụ thuộc thuật toán mạng xã hội.' },
  { id: 'together', title: 'Ba kênh bổ sung cho nhau', text: 'Maps đón người đang tìm, fanpage giữ người đã biết, website cho người muốn xem kỹ trước khi đến.' },
  { id: 'habit', title: 'Làm đều còn hơn làm một đợt', text: 'Ảnh mới, giờ mở cửa đúng, trả lời đánh giá — việc nhỏ mỗi tuần giúp quán trông còn sống, hơn một đợt làm rầm rộ rồi bỏ.' },
]


/** Lưới thứ hạng (bản đồ nhiệt). null = gói không có tính năng này. */
export type RankGridEntitlement = {
  /** Cỡ lưới được chọn (cạnh). */
  gridSizes: Array<3 | 5 | 7 | 9>
  defaultGridSize: 3 | 5 | 7 | 9
  maxKeywords: number
  /** Quét định kỳ; 'none' = không tự quét. */
  frequency: 'weekly' | 'biweekly' | 'none'
  /** Lần "Quét ngay" mỗi tháng (giờ VN). */
  manualScansPerMonth: number
  /** Lần quét thử trọn đời của workspace (gói Miễn phí). */
  trialScans: number
  /** Trần điểm quét mỗi tháng của workspace — chốt chặn chi phí cuối cùng (xem rankgrid_reserve_points). Gói trả phí: trần chống lạm dụng (fair-use.ts), không hiện cho khách. */
  monthlyPointCap: number
  /** true = gói có đếm lượt hiển thị cho khách (chỉ gói Miễn phí). Gói trả phí: false, UI không hiện "đã dùng X/Y". */
  metered: boolean
}

/** Hộp thư review (Review Watch + phản hồi). Xem lib/reviews/* và supabase/migrations/029_review_inbox.sql. */
export type ReviewEntitlement = {
  /** Tự lấy review mới: 'none' = không tự quét (chỉ xem review có sẵn từ lần kiểm tra hồ sơ gần nhất). */
  frequency: 'none' | 'weekly' | 'daily'
  /** Tự soạn nháp AI khi có review mới chưa được phản hồi. */
  autoDraft: boolean
  /** Trần lượt soạn nháp AI mỗi tháng của workspace (tự động + bấm tay + chủ quán xin soạn lại). */
  monthlyDrafts: number
  /** Gửi link duyệt phản hồi không cần đăng nhập cho chủ quán (/r/<token>). */
  ownerLink: boolean
  /** Cho phép đăng phản hồi lên Google qua Make (Business Profile API). Không có thì copy và dán tay. */
  postViaMake: boolean
  /** Số lần bấm "Kiểm tra review ngay" (gọi nguồn dữ liệu trả phí) mỗi tháng. */
  manualChecksPerMonth: number
  /** true = hiện đếm lượt cho khách (chỉ gói Miễn phí). Gói trả phí: false; con số chỉ là trần chống lạm dụng (fair-use.ts). */
  metered: boolean
}

export type Entitlements = {
  /** Số việc trong kế hoạch được mở (null = tất cả). */
  taskLimit: number | null
  /** Số việc "cần làm ngay" của audit được mở. */
  auditActionLimit: number | null
  /** Danh mục phụ gợi ý + mô tả mẫu. */
  advanceAdvice: boolean
  /** Cảnh báo đánh giá xấu, theo dõi thứ hạng (Làm Hộ, Toàn Diện). */
  monitoring: boolean
  maxClients: number
  rankGrid: RankGridEntitlement
  reviews: ReviewEntitlement
  /** Làm Hộ + Toàn Diện: nhân viên agency duyệt bài/phản hồi thay khách (khách không phải duyệt) và có báo cáo tháng. */
  staffManaged: boolean
  /** Báo cáo giá trị hằng tháng (SML-23): mọi gói trả phí. Tự Động tự công bố; Làm Hộ/Toàn Diện do nhân viên duyệt rồi gửi. */
  monthlyReport: boolean
  /** Gói Toàn Diện: website miễn phí (hosting miễn phí) + tên miền (miễn phí năm đầu, khách trả gia hạn từ năm 2) + SEO website, do đội ngũ dựng, bàn giao cho khách khi ngừng. */
  website: boolean
}

/**
 * Lưới thứ hạng. Chi phí dữ liệu DataForSEO ~16đ/điểm (Standard), ~32đ/điểm (Priority).
 *  - Miễn phí (GIỮ NGUYÊN): 1 lần quét thử 5x5, 1 từ khoá, không quét định kỳ (~800đ trọn đời).
 *  - Gói trả phí (SML-21, 6/12/2026 — bỏ hạn mức số lượng theo gói): cùng một cấu hình cho cả 3 gói, quét hàng tuần, cho chọn lưới 5/7/9,
 *    số từ khoá, điểm và lần quét tay lấy từ TRẦN CHỐNG LẠM DỤNG ở fair-use.ts (rất cao so với mức dùng bình thường, không hiện cho khách).
 */
const PAID_RANK_GRID: RankGridEntitlement = {
  gridSizes: [5, 7, 9],
  defaultGridSize: 7,
  maxKeywords: FAIR_USE.rank.maxKeywordsPerClient,
  frequency: 'weekly',
  manualScansPerMonth: FAIR_USE.rank.manualScansPerMonth,
  trialScans: 0,
  monthlyPointCap: FAIR_USE.rank.monthlyPointsPerClient,
  metered: false,
}
export const RANK_GRID_LIMITS: Record<PlanKey, RankGridEntitlement> = {
  free: { gridSizes: [5], defaultGridSize: 5, maxKeywords: 1, frequency: 'none', manualScansPerMonth: 0, trialScans: 1, monthlyPointCap: 25, metered: true },
  basic: PAID_RANK_GRID,
  done_for_you: PAID_RANK_GRID,
  full: PAID_RANK_GRID,
}

/**
 * Hộp thư review.
 * Chi phí (ước tính, 26.800đ/USD): Outscraper ~$3/1.000 review (500 review đầu mỗi 30 ngày miễn phí cho cả tài khoản),
 * Claude Sonnet ~170đ/bản nháp. Hồ sơ nhỏ ở VN thường có 5–30 review mới/tháng.
 *  - Miễn phí (GIỮ NGUYÊN): không tự quét; xem review lấy được từ lần kiểm tra hồ sơ gần nhất, 5 bản nháp AI bấm tay/tháng, copy và dán.
 *  - Gói trả phí (SML-21, 6/12/2026 — bỏ hạn mức số lượng theo gói): quét hàng ngày, tự soạn nháp cho MỌI review mới, đăng qua Make,
 *    số nháp/tháng và lần "Kiểm tra ngay" lấy từ TRẦN CHỐNG LẠM DỤNG ở fair-use.ts (không hiện cho khách).
 *    Khác nhau giữa các gói chỉ là tính năng: Tự Động có link duyệt cho chủ quán; Làm Hộ / Toàn Diện do nhân viên duyệt thay.
 * Có thể ghi đè trần nháp bằng env REVIEW_DRAFTS_FREE / REVIEW_DRAFTS_BASIC / REVIEW_DRAFTS_DONE_FOR_YOU / REVIEW_DRAFTS_FULL (xem reviewEntitlement()).
 */
const PAID_REVIEWS = {
  frequency: 'daily' as const,
  autoDraft: true,
  monthlyDrafts: FAIR_USE.review.draftsPerMonth,
  postViaMake: true,
  manualChecksPerMonth: FAIR_USE.review.manualChecksPerMonth,
  metered: false,
}
export const REVIEW_LIMITS: Record<PlanKey, ReviewEntitlement> = {
  free: { frequency: 'none', autoDraft: false, monthlyDrafts: 5, ownerLink: false, postViaMake: false, manualChecksPerMonth: 0, metered: true },
  basic: { ...PAID_REVIEWS, ownerLink: true },
  // Làm Hộ / Toàn Diện: nhân viên duyệt thay, không gửi link duyệt cho chủ quán.
  done_for_you: { ...PAID_REVIEWS, ownerLink: false },
  full: { ...PAID_REVIEWS, ownerLink: false },
}

/** Hạn mức review sau khi áp env ghi đè (số không hợp lệ thì bỏ qua). Thuần, test được (truyền env giả). */
export function reviewEntitlement(plan: PlanKey, env: Record<string, string | undefined> = process.env): ReviewEntitlement {
  const base = REVIEW_LIMITS[plan]
  const raw = env[`REVIEW_DRAFTS_${plan.toUpperCase()}`]
  const n = raw != null && raw !== '' ? Number(raw) : NaN
  return Number.isInteger(n) && n >= 0 && n <= 10_000 ? { ...base, monthlyDrafts: n } : base
}

export const ENTITLEMENTS: Record<PlanKey, Entitlements> = {
  free: { taskLimit: 3, auditActionLimit: 3, advanceAdvice: false, monitoring: false, maxClients: 1, rankGrid: RANK_GRID_LIMITS.free, reviews: REVIEW_LIMITS.free, staffManaged: false, monthlyReport: false, website: false },
  basic: { taskLimit: null, auditActionLimit: null, advanceAdvice: true, monitoring: false, maxClients: 1, rankGrid: RANK_GRID_LIMITS.basic, reviews: REVIEW_LIMITS.basic, staffManaged: false, monthlyReport: true, website: false },
  done_for_you: { taskLimit: null, auditActionLimit: null, advanceAdvice: true, monitoring: true, maxClients: 1, rankGrid: RANK_GRID_LIMITS.done_for_you, reviews: REVIEW_LIMITS.done_for_you, staffManaged: true, monthlyReport: true, website: false },
  // Toàn Diện = Làm Hộ + website/tên miền (quyền lợi phần mềm giống hệt Làm Hộ).
  full: { taskLimit: null, auditActionLimit: null, advanceAdvice: true, monitoring: true, maxClients: 1, rankGrid: RANK_GRID_LIMITS.full, reviews: REVIEW_LIMITS.full, staffManaged: true, monthlyReport: true, website: true },
}

export function normalizePlan(v: unknown): PlanKey {
  return v === 'basic' || v === 'full' || v === 'done_for_you' ? v : 'free'
}

/** Gói do nhân viên agency vận hành (duyệt thay khách). */
export function isStaffManaged(plan: unknown): boolean {
  return ENTITLEMENTS[normalizePlan(plan)].staffManaged
}

/** Quá hạn bao nhiêu ngày (sau khi kỳ hết) thì hạ về gói miễn phí nếu cron chưa kịp hạ. */
export const PLAN_GRACE_DAYS = 3

/**
 * Gói hiệu lực của workspace: `workspaces.plan`, nhưng nếu kỳ đang hoạt động đã hết hạn quá ân hạn
 * mà cron chưa kịp hạ thì vẫn tính là miễn phí. Gói thủ công do superadmin đặt (vd 'agency') không có kỳ
 * và được coi là gói đầy đủ. Thuần logic, dùng chung cho getPlanState và cron.
 */
export function resolveEffectivePlan(
  wsPlan: unknown,
  active: { current_period_end: string } | null | undefined,
  now: number = Date.now()
): PlanKey {
  let plan = normalizePlan(wsPlan)
  if (plan !== 'free' && active) {
    if (new Date(active.current_period_end).getTime() + PLAN_GRACE_DAYS * 86_400_000 < now) plan = 'free'
  }
  if (plan === 'free' && wsPlan && !['free', 'basic', 'full', 'done_for_you'].includes(String(wsPlan))) plan = 'full'
  return plan
}

export function isPaidPlan(v: unknown): v is PaidPlan {
  return v === 'basic' || v === 'full' || v === 'done_for_you'
}
/** Gói khách tự mua trên /billing (cả 3 gói). */
export function isSelfServePlan(v: unknown): v is SelfServePlan {
  return isPaidPlan(v)
}
export function isPeriod(v: unknown): v is PeriodMonths {
  return v === 1 || v === 3
}

/** Mã chuyển khoản: ngắn, không dấu, ngân hàng nào cũng giữ nguyên. */
export function transferContent(orderCode: number): string {
  return `LGOS${orderCode}`
}

/** Số đơn nhập từ nội dung chuyển khoản (chịu được khoảng trắng/chữ thường). */
export function parseOrderCode(content: string): number | null {
  const m = /LGOS\s*(\d{6,12})/i.exec(content || '')
  return m ? Number(m[1]) : null
}
