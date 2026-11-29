/** Danh mục ảnh Google Business Profile (Media API locationAssociation.category). */
export const GBP_MEDIA_CATEGORIES = [
  'COVER',
  'PROFILE',
  'LOGO',
  'EXTERIOR',
  'INTERIOR',
  'PRODUCT',
  'AT_WORK',
  'FOOD_AND_DRINK',
  'MENU',
  'COMMON_AREA',
  'ROOMS',
  'TEAMS',
  'ADDITIONAL',
] as const

export type GbpMediaCategory = (typeof GBP_MEDIA_CATEGORIES)[number]

export const GBP_CATEGORY_LABEL: Record<GbpMediaCategory, string> = {
  COVER: 'Ảnh bìa',
  PROFILE: 'Ảnh đại diện',
  LOGO: 'Logo',
  EXTERIOR: 'Mặt tiền',
  INTERIOR: 'Không gian bên trong',
  PRODUCT: 'Sản phẩm',
  AT_WORK: 'Đang làm việc',
  FOOD_AND_DRINK: 'Món ăn / đồ uống',
  MENU: 'Thực đơn',
  COMMON_AREA: 'Khu vực chung',
  ROOMS: 'Phòng',
  TEAMS: 'Đội ngũ',
  ADDITIONAL: 'Ảnh khác',
}

/** Ảnh bìa / đại diện / logo chỉ nên có 1 tấm — không ưu tiên khi chọn lô đăng định kỳ. */
export const SPECIAL_GBP_CATEGORIES: ReadonlySet<string> = new Set(['COVER', 'PROFILE', 'LOGO'])

export function isGbpMediaCategory(v: unknown): v is GbpMediaCategory {
  return typeof v === 'string' && (GBP_MEDIA_CATEGORIES as readonly string[]).includes(v)
}

export function normalizeGbpCategory(v: unknown): GbpMediaCategory {
  return isGbpMediaCategory(v) ? v : 'ADDITIONAL'
}
