// ════════════════════════════════════════════════════════════════
// BẢNG GIÁ CỦA NHÀ VẬN HÀNH (operator price list) — màn hình chủ quán (SML-18)
//
// Đây là giá THAM KHẢO mà CHÚNG TA tự đặt để quy đổi công việc đã làm ra tiền
// ("nếu thuê người ngoài làm, khoản này đáng giá bao nhiêu"). Không phải giá
// thị trường do bên thứ ba công bố. Muốn đổi giá: sửa số ở đây rồi deploy lại.
// Đơn vị: VND, giá cho MỘT lần / MỘT mục. Nên giữ ở mức thấp-vừa để con số
// "gấp X lần" luôn bảo vệ được khi chủ quán hỏi lại.
// ════════════════════════════════════════════════════════════════

export type LedgerKey = 'photo' | 'review_reply' | 'post' | 'profile_update' | 'rank_check' | 'audit'

export type LedgerPrice = {
  label: string // tên dòng, ngôn ngữ đời thường
  unit: string // đơn vị đếm
  unitPrice: number // VND / đơn vị
  explain: string // khoản này gồm những gì
}

export const OWNER_PRICE_LIST: Record<LedgerKey, LedgerPrice> = {
  photo: {
    label: 'Ảnh mới lên Google Maps',
    unit: 'ảnh',
    unitPrice: 25_000,
    explain: 'Chọn ảnh đẹp, xếp đúng mục (món, không gian, mặt tiền…) và đăng lên hồ sơ.',
  },
  review_reply: {
    label: 'Phản hồi đánh giá của khách',
    unit: 'phản hồi',
    unitPrice: 20_000,
    explain: 'Mỗi phản hồi viết riêng theo nội dung khách góp ý, không dùng câu mẫu.',
  },
  post: {
    label: 'Bài đăng trên hồ sơ',
    unit: 'bài',
    unitPrice: 80_000,
    explain: 'Viết bài giới thiệu món, ưu đãi, sự kiện và đăng lên hồ sơ Google.',
  },
  profile_update: {
    label: 'Cập nhật thông tin cơ sở',
    unit: 'lần',
    unitPrice: 60_000,
    explain: 'Giờ mở cửa, menu, mô tả, dịch vụ… luôn đúng để khách không bị hụt.',
  },
  rank_check: {
    label: 'Khảo sát vị trí quanh cơ sở',
    unit: 'lần',
    unitPrice: 50_000,
    explain: 'Kiểm tra khách ở các con phố xung quanh tìm thấy cơ sở ở vị trí thứ mấy.',
  },
  audit: {
    label: 'Kiểm tra toàn bộ hồ sơ',
    unit: 'lần',
    unitPrice: 200_000,
    explain: 'Rà từng mục trên hồ sơ, chỉ ra chỗ đang làm mất khách và cách sửa.',
  },
}

export const LEDGER_ORDER: LedgerKey[] = ['photo', 'review_reply', 'post', 'profile_update', 'rank_check', 'audit']

// ── Giả định ước tính doanh thu (chủ quán sửa được ngay trên màn hình) ────────
// conversionRate: tỉ lệ (0–1) lượt GỌI / CHỈ ĐƯỜNG thực sự thành khách đến mua.
// avgOrderValue: giá trị TB một lượt khách (VND). Cố ý để thấp cho thận trọng.
export type RoiAssumptions = { conversionRate: number; avgOrderValue: number }

export type IndustryDefault = RoiAssumptions & { key: string; label: string; match: RegExp }

export const INDUSTRY_ROI_DEFAULTS: IndustryDefault[] = [
  { key: 'cafe', label: 'Quán cà phê, trà sữa', match: /c[aà] ph[eê]|cafe|coffee|tr[aà] s[uữ]a|tea/i, conversionRate: 0.25, avgOrderValue: 70_000 },
  { key: 'restaurant', label: 'Nhà hàng, quán ăn', match: /nh[aà] h[aà]ng|qu[aá]n [aă]n|restaurant|ẩm thực|lẩu|nướng|phở|bún|cơm|hải sản|food/i, conversionRate: 0.25, avgOrderValue: 250_000 },
  { key: 'spa', label: 'Spa, làm đẹp, tóc, nail', match: /spa|th[aẩ]m m[yỹ]|l[aà]m đ[eẹ]p|nail|t[oó]c|salon|massage|beauty/i, conversionRate: 0.2, avgOrderValue: 400_000 },
  { key: 'clinic', label: 'Nha khoa, phòng khám', match: /nha khoa|ph[oò]ng kh[aá]m|clinic|dental|b[eệ]nh vi[eệ]n/i, conversionRate: 0.1, avgOrderValue: 1_000_000 },
  { key: 'hotel', label: 'Khách sạn, homestay', match: /kh[aá]ch s[aạ]n|homestay|hotel|resort|nh[aà] ngh[iỉ]/i, conversionRate: 0.1, avgOrderValue: 700_000 },
  { key: 'retail', label: 'Cửa hàng bán lẻ', match: /c[uử]a h[aà]ng|shop|si[eê]u th[iị]|t[aạ]p h[oó]a|store/i, conversionRate: 0.2, avgOrderValue: 300_000 },
]

export const GENERIC_ROI_DEFAULT: IndustryDefault = {
  key: 'generic',
  label: 'Ngành khác',
  match: /$^/,
  conversionRate: 0.15,
  avgOrderValue: 300_000,
}

export function roiDefaultsFor(industry: string | null | undefined): IndustryDefault {
  const s = (industry || '').trim()
  if (!s) return GENERIC_ROI_DEFAULT
  return INDUSTRY_ROI_DEFAULTS.find((d) => d.match.test(s)) || GENERIC_ROI_DEFAULT
}
