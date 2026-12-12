'use client'

// Khung thanh bên + điều hướng dùng chung cho toàn bộ khu vực dashboard.
// Đây là layout thật của route group (dashboard): Next.js tự điều hướng theo URL.
//
// Nguyên tắc ngôn ngữ: viết cho chủ doanh nghiệp, không dùng thuật ngữ của agency
// (workspace, audit, chu kỳ...). Chỉ hiện những điều khiển thực sự hoạt động.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { InfoTip } from '@/components/ui/info-tip'
import { usePathname, useRouter } from 'next/navigation'
import { BarChart3, ChevronsUpDown, ClipboardCheck, CreditCard, FileText, House, ListChecks, LogOut, MapPinned, Menu, MessageSquareReply, Plus, Settings, Sparkles, Store, X } from 'lucide-react'
import { ToastProvider } from './toast-context'
import { ConsentGate } from '@/components/legal/consent-gate'
import { Brand } from './brand'
import { ROLE_LABEL } from '@/lib/ui-constants'
import { dedupeFetch } from '@/lib/dedupe-fetch'
import { DONE_FOR_YOU_ENABLED, RANK_GRID_ENABLED, REVIEW_INBOX_ENABLED } from '@/lib/features'
import { clientIdInPath } from '@/lib/owner/access'
import { ShopOwnerGate, useShopOwnerNav } from '@/components/owner/shop-owner-gate'

function NavItem({ icon: Icon, label, active, href, count, onNavigate }: any) {
  return (
    <Link href={href} className={`nav-item ${active ? 'active' : ''}`} onClick={onNavigate} aria-current={active ? 'page' : undefined}>
      <Icon size={19} />
      <span>{label}</span>
      {count && <b>{count}</b>}
    </Link>
  )
}

type CurrentUser = {
  fullName: string
  role: string
  initials: string
  workspaceName: string
  clientLimit: { maxClients: number; clientCount: number; canAddMore: boolean } | null
  isSuperadmin: boolean
  workspaceCount: number
}

type PageInfo = { title: string; subtitle: string }

function pageInfo(pathname: string, clientName: string): PageInfo {
  // Tiêu đề ngắn; câu giải thích nằm sau nút "?" cạnh tiêu đề, không chiếm chỗ trên màn hình.
  if (pathname.startsWith('/clients/new')) return { title: 'Thêm cơ sở', subtitle: 'Tìm cơ sở trên Google Maps là đủ để bắt đầu.' }
  if (pathname.startsWith('/clients/')) {
    if (pathname.includes('/audit')) return { title: 'Hiện trạng', subtitle: 'Đối chiếu vị thế cơ sở với đối thủ quanh khu vực.' }
    if (pathname.includes('/plan')) return { title: 'Kế hoạch 30 ngày', subtitle: 'Từng bước giúp khách địa phương tìm thấy cơ sở dễ hơn.' }
    if (pathname.endsWith('/owner')) return { title: 'Tổng quan', subtitle: '' }
    if (pathname.includes('/monthly-report')) return { title: 'Báo cáo tháng', subtitle: 'Khách liên hệ, đánh giá, thứ hạng và việc đã làm trong tháng.' }
    if (pathname.includes('/report')) return { title: 'Kết quả', subtitle: 'So sánh trước và sau để thấy kế hoạch có hiệu quả không.' }
    if (pathname.includes('/photos')) return { title: 'Kho ảnh', subtitle: '' }
    if (pathname.includes('/reviews')) return { title: 'Uy tín thương hiệu', subtitle: 'Phản hồi chỉn chu giúp củng cố niềm tin trước khi khách đặt lịch.' }
    if (pathname.includes('/rank')) return { title: 'Độ phủ theo khu vực', subtitle: 'Khu vực khách thấy cơ sở đầu tiên và khu vực cần ưu tiên.' }
    return { title: clientName || 'Doanh nghiệp', subtitle: '' }
  }
  if (pathname.startsWith('/clients')) return { title: 'Doanh nghiệp', subtitle: '' }
  if (pathname.startsWith('/tasks')) return { title: 'Việc cần làm', subtitle: 'Làm từng việc một. Bấm “Hướng dẫn” để được chỉ từng bước.' }
  if (pathname.startsWith('/contents')) return { title: 'Bài viết', subtitle: 'Đọc, sửa và duyệt bài trước khi đăng lên Google.' }
  if (pathname.startsWith('/workspaces/new')) return { title: 'Tạo không gian làm việc', subtitle: '' }
  if (pathname.startsWith('/workspaces')) return { title: 'Không gian làm việc', subtitle: '' }
  if (pathname.startsWith('/agency')) return { title: 'Làm hộ', subtitle: 'Duyệt bài, trả lời đánh giá, việc hồ sơ và báo cáo tháng cho khách gói Làm hộ.' }
  if (pathname.startsWith('/billing')) return { title: 'Gói dịch vụ', subtitle: '' }
  if (pathname.startsWith('/settings')) return { title: 'Cài đặt', subtitle: '' }
  return { title: 'Trang chủ', subtitle: '' }
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [clientName, setClientName] = useState('')
  const [pendingCount, setPendingCount] = useState<number | null>(null)
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const shopNav = useShopOwnerNav()

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = mobileOpen ? 'hidden' : prev
    return () => {
      document.body.style.overflow = prev
    }
  }, [mobileOpen])

  useEffect(() => {
    dedupeFetch('/api/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.profile) return
        const name = data.profile.full_name || data.user?.email || 'Bạn'
        const initials =
          name
            .split(' ')
            .filter(Boolean)
            .slice(-2)
            .map((w: string) => w[0]?.toUpperCase() || '')
            .join('') || 'B'
        setCurrentUser({
          fullName: name,
          role: data.activeRole || 'member',
          initials,
          workspaceName: data.activeWorkspace?.name || 'Chưa có không gian làm việc',
          clientLimit: data.clientLimit || null,
          isSuperadmin: !!data.profile.is_superadmin,
          workspaceCount: Array.isArray(data.workspaces) ? data.workspaces.length : 1,
        })
        if (Array.isArray(data.workspaces) && data.workspaces.length === 0) {
          router.push('/workspaces/new')
        }
      })
      .catch(() => {})
  }, [router])

  useEffect(() => {
    const isClientRoute = /^\/clients\/[^/]+/.test(pathname)
    if (!isClientRoute) return
    const id = pathname.split('/clients/')[1]?.split('/')[0]
    if (!id || id === 'new') return
    dedupeFetch('/api/clients')
      .then((r) => r.json())
      .then((data) => {
        const found = (Array.isArray(data) ? data : []).find((c: any) => c.id === id)
        setClientName(found?.name || '')
      })
      .catch(() => {})
  }, [pathname])

  useEffect(() => {
    dedupeFetch('/api/content')
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data) ? data : []
        setPendingCount(list.filter((c: any) => c.status === 'waiting_approval').length)
      })
      .catch(() => setPendingCount(null))
  }, [pathname])

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    window.location.href = '/login'
  }

  const { title, subtitle } = pageInfo(pathname, clientName)
  const isHome = pathname === '/'
  const isClients = pathname === '/clients'
  const canAddMore = currentUser?.clientLimit?.canAddMore
  const roleLabel = shopNav.isShop ? 'Chủ cơ sở' : ROLE_LABEL[currentUser?.role || ''] || 'Thành viên'
  const closeMenu = () => setMobileOpen(false)
  // Chủ tài khoản tự đăng ký: lối tắt tới quán đang xem (hoặc quán duy nhất). Thành viên được mời không có các mục này.
  const selfServe = shopNav.isShop && shopNav.role === 'owner'
  const activeClientId = clientIdInPath(pathname) || (shopNav.clients.length === 1 ? shopNav.clients[0].id : null)
  // Thành viên nhiều không gian làm việc vẫn đổi được; còn lại chỉ hiện tên, không có liên kết "Không gian làm việc".
  const workspaceSwitchable = !shopNav.isShop || (currentUser?.workspaceCount ?? 1) > 1

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Menu chính">
        <div className="brand">
          <Brand className="brand-inner" />
          <button className="close-mobile" onClick={closeMenu} aria-label="Đóng menu">
            <X size={20} />
          </button>
        </div>

        {workspaceSwitchable ? (
        <Link href="/workspaces" className="workspace" onClick={closeMenu} title="Đổi không gian làm việc">
          <div className="workspace-avatar">{(currentUser?.workspaceName || 'LG').slice(0, 2).toUpperCase()}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p className="workspace-name">{currentUser?.workspaceName || 'Đang tải…'}</p>
            <p className="workspace-plan">{roleLabel}</p>
          </div>
          <ChevronsUpDown size={16} style={{ color: 'var(--muted-foreground)', flex: '0 0 auto' }} />
        </Link>
        ) : (
          <div className="workspace" style={{ cursor: 'default' }}>
          <div className="workspace-avatar">{(currentUser?.workspaceName || 'LG').slice(0, 2).toUpperCase()}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p className="workspace-name">{currentUser?.workspaceName || 'Đang tải…'}</p>
            <p className="workspace-plan">{roleLabel}</p>
          </div>
          </div>
        )}

        <nav>
          {shopNav.isShop ? (
            <>
              {shopNav.clients.length <= 1 ? (
                <NavItem
                  icon={Sparkles}
                  label="Báo cáo"
                  active={pathname.endsWith('/owner') || isHome}
                  href={shopNav.clients[0] ? `/clients/${shopNav.clients[0].id}/owner` : '/'}
                  onNavigate={closeMenu}
                />
              ) : (
                shopNav.clients.map((c) => (
                  <NavItem
                    key={c.id}
                    icon={Store}
                    label={c.name}
                    active={pathname.startsWith(`/clients/${c.id}/`)}
                    href={`/clients/${c.id}/owner`}
                    onNavigate={closeMenu}
                  />
                ))
              )}
              {selfServe && activeClientId && (
                <>
                  <NavItem icon={ClipboardCheck} label="Hiện trạng" active={pathname.includes('/audit')} href={`/clients/${activeClientId}/audit`} onNavigate={closeMenu} />
                  {REVIEW_INBOX_ENABLED && <NavItem icon={MessageSquareReply} label="Uy tín" active={pathname.includes('/reviews')} href={`/clients/${activeClientId}/reviews`} onNavigate={closeMenu} />}
                  {RANK_GRID_ENABLED && <NavItem icon={MapPinned} label="Độ phủ" active={pathname.includes('/rank')} href={`/clients/${activeClientId}/rank`} onNavigate={closeMenu} />}
                  <NavItem icon={BarChart3} label="Báo cáo tháng" active={pathname.includes('/monthly-report')} href={`/clients/${activeClientId}/monthly-report`} onNavigate={closeMenu} />
                </>
              )}
              <div className="nav-gap" />
              {selfServe && <NavItem icon={CreditCard} label="Gói dịch vụ" active={pathname.startsWith('/billing')} href="/billing" onNavigate={closeMenu} />}
              <NavItem icon={Settings} label="Cài đặt" active={pathname.startsWith('/settings')} href="/settings" onNavigate={closeMenu} />
            </>
          ) : (
            <>
              <NavItem icon={House} label="Trang chủ" active={isHome} href="/" onNavigate={closeMenu} />
              <NavItem icon={Store} label="Doanh nghiệp" active={pathname.startsWith('/clients')} href="/clients" onNavigate={closeMenu} />
              <NavItem icon={ClipboardCheck} label="Việc cần làm" active={pathname.startsWith('/tasks')} href="/tasks" onNavigate={closeMenu} />
              <NavItem
                icon={FileText}
                label="Bài viết"
                active={pathname.startsWith('/contents')}
                count={pendingCount ? String(pendingCount) : undefined}
                href="/contents"
                onNavigate={closeMenu}
              />
              {DONE_FOR_YOU_ENABLED && currentUser?.isSuperadmin && <NavItem icon={ListChecks} label="Công việc Làm hộ" active={pathname.startsWith('/agency')} href="/agency" onNavigate={closeMenu} />}
              <div className="nav-gap" />
              <NavItem icon={CreditCard} label="Gói dịch vụ" active={pathname.startsWith('/billing')} href="/billing" onNavigate={closeMenu} />
              <NavItem icon={Settings} label="Cài đặt" active={pathname.startsWith('/settings')} href="/settings" onNavigate={closeMenu} />
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="user-row">
            <div className="user-avatar">{currentUser?.initials || 'B'}</div>
            <div>
              <strong>{currentUser?.fullName || 'Bạn'}</strong>
              <span>{roleLabel}</span>
            </div>
            <button className="icon-button" onClick={handleLogout} title="Đăng xuất" aria-label="Đăng xuất">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      {mobileOpen && <div className="mobile-overlay" onClick={closeMenu} />}

      <main className="main">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Mở menu">
            <Menu size={22} />
          </button>
          <Brand />
        </header>

        <div className="content">
          {!isHome && !pathname.endsWith('/owner') && !/^\/clients\/(?!new$)[^/]+$/.test(pathname) && (
            <div className="page-heading">
              <div>
                <h1>
                  {title}
                  {subtitle && <InfoTip label="Trang này để làm gì">{subtitle}</InfoTip>}
                </h1>
              </div>
              {isClients && canAddMore !== false && (
                <Link href="/clients/new" className="primary-button">
                  <Plus size={18} />
                  Thêm doanh nghiệp
                </Link>
              )}
              {isClients && currentUser?.clientLimit && !currentUser.clientLimit.canAddMore && (
                <button className="secondary-button" disabled title="Liên hệ để nâng gói và thêm doanh nghiệp mới">
                  <Plus size={18} />
                  Đã đạt giới hạn ({currentUser.clientLimit.maxClients})
                </button>
              )}
            </div>
          )}
          {children}
        </div>
      </main>

      <nav className="bottom-nav" aria-label="Điều hướng điện thoại">
        {shopNav.isShop ? (
          <>
            <Link
              href={shopNav.clients.length === 1 ? `/clients/${shopNav.clients[0].id}/owner` : '/'}
              className={pathname.endsWith('/owner') || isHome ? 'active' : ''}
            >
              <Sparkles size={22} />
              <span>{shopNav.clients.length > 1 ? 'Cơ sở' : 'Tổng quan'}</span>
            </Link>
            {selfServe && activeClientId && (
              <Link href={`/clients/${activeClientId}/audit`} className={pathname.includes('/audit') ? 'active' : ''}>
                <ClipboardCheck size={22} />
                <span>Hiện trạng</span>
              </Link>
            )}
            {selfServe && (
              <Link href="/billing" className={pathname.startsWith('/billing') ? 'active' : ''}>
                <CreditCard size={22} />
                <span>Gói</span>
              </Link>
            )}
            <Link href="/settings" className={pathname.startsWith('/settings') ? 'active' : ''}>
              <Settings size={22} />
              <span>Cài đặt</span>
            </Link>
            <button type="button" className={mobileOpen ? 'active' : ''} onClick={() => setMobileOpen(true)}>
              <Menu size={22} />
              <span>Menu</span>
            </button>
          </>
        ) : (
          <>
            <Link href="/" className={isHome ? 'active' : ''}>
              <House size={22} />
              <span>Trang chủ</span>
            </Link>
            <Link href="/clients" className={pathname.startsWith('/clients') ? 'active' : ''}>
              <Store size={22} />
              <span>Doanh nghiệp</span>
            </Link>
            <Link href="/tasks" className={pathname.startsWith('/tasks') ? 'active' : ''}>
              <ClipboardCheck size={22} />
              <span>Việc</span>
            </Link>
            <Link href="/contents" className={pathname.startsWith('/contents') ? 'active' : ''}>
              <FileText size={22} />
              <span>Bài viết</span>
              {pendingCount ? <b>{pendingCount}</b> : null}
            </Link>
            <button type="button" className={mobileOpen ? 'active' : ''} onClick={() => setMobileOpen(true)}>
              <Menu size={22} />
              <span>Menu</span>
            </button>
          </>
        )}
      </nav>
    </div>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <AppShellInner>
        <ShopOwnerGate>{children}</ShopOwnerGate>
      </AppShellInner>
      <ConsentGate />
    </ToastProvider>
  )
}
