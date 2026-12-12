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
// Không mở rộng quyền: thành viên vốn đã xem được dữ liệu workspace nhờ RLS;
// thay đổi này chỉ đổi trang mặc định và ẩn điều hướng nhân viên.

export const STAFF_ROLES = ['owner', 'admin'] as const
export const SHOP_MEMBER_ROLE = 'member'

export type AccessInput = { role?: string | null; isSuperadmin?: boolean }

/** Thành viên được mời (role member), không phải owner/admin/superadmin. */
export function isShopOwnerViewer(input: AccessInput): boolean {
  if (input.isSuperadmin) return false
  return input.role === SHOP_MEMBER_ROLE
}

/** Được xem giao diện nhân viên (và nút quay lại từ báo cáo chủ quán). */
export function canSeeStaffUi(input: AccessInput): boolean {
  if (input.isSuperadmin) return true
  return input.role === 'owner' || input.role === 'admin'
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function clientIdInPath(pathname: string): string | null {
  const m = pathname.match(/^\/clients\/([^/]+)/)
  if (!m || !UUID.test(m[1])) return null
  return m[1]
}

/** Trang thành viên được ở lại (không bị chuyển hướng). */
export function isShopOwnerAllowedPath(pathname: string): boolean {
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
  return false
}

export type ClientOption = { id: string; name: string }

/**
 * Đích đến khi thành viên mở trang chủ / bị chuyển khỏi giao diện nhân viên.
 * Một quán → vào thẳng báo cáo. Nhiều quán → về '/' để chọn (không tự lấy quán
 * mới nhất: tránh đưa nhầm vào quán không phải của họ). Chưa có quán → '/' để
 * hiện lời giải thích.
 */
export function shopOwnerHomePath(clients: ClientOption[]): string {
  if (clients.length === 1) return `/clients/${clients[0].id}/owner`
  return '/'
}

/**
 * null = ở lại trang này. Ngược lại là đường dẫn cần router.replace.
 * `clients` chỉ những doanh nghiệp workspace hiện tại (đã lọc RLS).
 */
export function shopOwnerRedirect(pathname: string, clients: ClientOption[]): string | null {
  if (isShopOwnerAllowedPath(pathname)) {
    if (pathname === '/' || pathname === '') {
      return clients.length === 1 ? `/clients/${clients[0].id}/owner` : null
    }
    return null
  }
  const fromUrl = clientIdInPath(pathname)
  if (fromUrl && clients.some((c) => c.id === fromUrl)) return `/clients/${fromUrl}/owner`
  return shopOwnerHomePath(clients)
}
