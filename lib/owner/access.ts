// Phân quyền màn hình chủ quán (SML-18).
//
// Mô hình hiện có KHÔNG có membership theo từng quán (client). Chỉ có
// workspace_members.role:
//   - 'owner'  : người mở / chủ không gian làm việc (đội vận hành, hoặc chủ
//                tài khoản tự phục vụ).
//   - 'admin'  : quản trị viên được owner bổ nhiệm — cùng đội vận hành.
//   - 'member' : thành viên được mời — đây là người mà sản phẩm coi là
//                "chủ quán": họ vào để xem báo cáo, duyệt ảnh/bài, không
//                làm việc trên giao diện nhân viên.
// Superadmin nền tảng (profiles.is_superadmin) luôn được coi là nhân viên,
// không bị chuyển vào màn hình chủ quán.
//
// Khách hàng = thành viên được mời (member) HOẶC chủ workspace tự đăng ký
// (owner, không phải superadmin). Cả hai vào màn hình chủ quán mặc định; admin
// và superadmin giữ giao diện nhân viên đầy đủ. Chủ tài khoản tự đăng ký được
// thêm vài màn hình tự phục vụ (thêm quán, kiểm tra hồ sơ, đánh giá, thứ hạng,
// kế hoạch, việc, bài viết, gói dịch vụ); thành viên giữ danh sách hẹp hơn.
//
// Không mở rộng quyền dữ liệu: RLS không đổi; chỉ đổi trang mặc định và điều hướng.

export const STAFF_ROLES = ['owner', 'admin'] as const
export const SHOP_MEMBER_ROLE = 'member'
export const SELF_SERVE_OWNER_ROLE = 'owner'

export type AccessInput = { role?: string | null; isSuperadmin?: boolean }
/** Hai loại "khách hàng" thấy màn hình chủ quán: thành viên được mời, và chủ tài khoản tự đăng ký (không phải superadmin). */
export type CustomerRole = 'member' | 'owner'

/**
 * Khách hàng (không phải nhân viên nền tảng): thành viên được mời HOẶC chủ workspace tự đăng ký.
 * Superadmin luôn là nhân viên; admin (do owner bổ nhiệm) vẫn dùng giao diện nhân viên.
 */
export function customerRoleOf(input: AccessInput): CustomerRole | null {
  if (input.isSuperadmin) return null
  if (input.role === SHOP_MEMBER_ROLE) return 'member'
  if (input.role === SELF_SERVE_OWNER_ROLE) return 'owner'
  return null
}

/** Người dùng được đưa vào màn hình chủ quán (thành viên được mời hoặc chủ tài khoản tự đăng ký). */
export function isShopOwnerViewer(input: AccessInput): boolean {
  return customerRoleOf(input) !== null
}

/** Được xem giao diện nhân viên: superadmin và admin. Chủ tài khoản tự đăng ký dùng giao diện chủ quán. */
export function canSeeStaffUi(input: AccessInput): boolean {
  if (input.isSuperadmin) return true
  return input.role === 'admin'
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function clientIdInPath(pathname: string): string | null {
  const m = pathname.match(/^\/clients\/([^/]+)/)
  if (!m || !UUID.test(m[1])) return null
  return m[1]
}

/** Các màn hình chủ tài khoản tự đăng ký dùng thêm so với thành viên được mời (vòng đời tự phục vụ). */
function isSelfServeOwnerExtraPath(pathname: string): boolean {
  if (/^\/clients\/new\/?$/.test(pathname)) return true
  if (/^\/billing\/?$/.test(pathname)) return true // /billing/admin vẫn là của nhân viên
  if (/^\/tasks\/?$/.test(pathname)) return true
  if (/^\/contents\/?$/.test(pathname)) return true
  if (clientIdInPath(pathname) && /^\/clients\/[^/]+\/(audit|reviews|rank|plan)\/?$/.test(pathname)) return true
  return false
}

/** Trang khách hàng được ở lại (không bị chuyển hướng). Thành viên chặt hơn chủ tài khoản tự đăng ký. */
export function isShopOwnerAllowedPath(pathname: string, role: CustomerRole = 'member'): boolean {
  if (pathname === '/' || pathname === '') return true
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return true
  if (pathname === '/workspaces' || pathname.startsWith('/workspaces/')) return true
  const id = clientIdInPath(pathname)
  if (id && /^\/clients\/[^/]+\/owner\/?$/.test(pathname)) return true
  // "Xem / sửa trước" từ thẻ duyệt: kho ảnh và trang bài viết.
  if (id && /^\/clients\/[^/]+\/photos\/?$/.test(pathname)) return true
  // Báo cáo giá trị hằng tháng (SML-23): mở từ thẻ "Báo cáo tháng" trên màn hình chủ quán.
  if (id && /^\/clients\/[^/]+\/monthly-report\/?$/.test(pathname)) return true
  if (/^\/contents\/[^/]+\/?$/.test(pathname)) return true
  if (role === 'owner' && isSelfServeOwnerExtraPath(pathname)) return true
  return false
}

export type ClientOption = { id: string; name: string }

/**
 * Đích đến khi khách hàng mở trang chủ / bị chuyển khỏi giao diện nhân viên.
 * Một quán → vào thẳng màn hình chủ quán. Nhiều quán → về '/' để chọn (không tự lấy quán
 * mới nhất: tránh đưa nhầm vào quán không phải của họ). Chưa có quán: chủ tài khoản tự đăng ký
 * → /clients/new để thêm quán đầu tiên; thành viên được mời → '/' để hiện lời giải thích.
 */
export function shopOwnerHomePath(clients: ClientOption[], role: CustomerRole = 'member'): string {
  if (clients.length === 1) return `/clients/${clients[0].id}/owner`
  if (clients.length === 0 && role === 'owner') return '/clients/new'
  return '/'
}

/**
 * null = ở lại trang này. Ngược lại là đường dẫn cần router.replace.
 * `clients` chỉ những doanh nghiệp workspace hiện tại (đã lọc RLS).
 */
export function shopOwnerRedirect(pathname: string, clients: ClientOption[], role: CustomerRole = 'member'): string | null {
  if (isShopOwnerAllowedPath(pathname, role)) {
    if (pathname === '/' || pathname === '') {
      const home = shopOwnerHomePath(clients, role)
      return home === '/' ? null : home
    }
    return null
  }
  const fromUrl = clientIdInPath(pathname)
  if (fromUrl && clients.some((c) => c.id === fromUrl)) return `/clients/${fromUrl}/owner`
  return shopOwnerHomePath(clients, role)
}
