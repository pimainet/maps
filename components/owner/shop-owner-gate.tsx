'use client'

// Khi cờ OWNER_VIEW_ENABLED bật (mặc định): khách hàng (thành viên được mời, hoặc chủ tài khoản
// tự đăng ký không phải superadmin) mở trang chủ hoặc giao diện nhân viên sẽ được chuyển tới
// /clients/[id]/owner, trang chọn quán, hoặc /clients/new khi chưa có quán nào.
// Nhân viên (superadmin/admin) không bị đổi đường đi.
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { OWNER_VIEW_ENABLED } from '@/lib/features'
import { customerRoleOf, shopOwnerRedirect, type ClientOption, type CustomerRole } from '@/lib/owner/access'
import { dedupeFetch } from '@/lib/dedupe-fetch'

type Me = { activeRole?: string | null; profile?: { is_superadmin?: boolean } | null }

export function ShopOwnerGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [ready, setReady] = useState(!OWNER_VIEW_ENABLED)

  useEffect(() => {
    if (!OWNER_VIEW_ENABLED) return
    let cancelled = false
    ;(async () => {
      try {
        const meRes = await dedupeFetch('/api/me')
        const me: Me | null = meRes.ok ? await meRes.json() : null
        const role = customerRoleOf({ role: me?.activeRole, isSuperadmin: !!me?.profile?.is_superadmin })
        if (cancelled) return
        if (!role) {
          setReady(true)
          return
        }
        const cRes = await dedupeFetch('/api/clients')
        const raw = cRes.ok ? await cRes.json() : []
        const clients: ClientOption[] = (Array.isArray(raw) ? raw : []).map((c: any) => ({ id: c.id, name: c.name }))
        const to = shopOwnerRedirect(pathname, clients, role)
        if (cancelled) return
        if (to && to !== pathname) {
          router.replace(to)
          return
        }
        setReady(true)
      } catch {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [pathname, router])

  if (!OWNER_VIEW_ENABLED) return <>{children}</>
  if (!ready) {
    return (
      <div className="owner-page">
        <div className="owner-skeleton hero" />
        <div className="owner-skeleton" />
      </div>
    )
  }
  return <>{children}</>
}

export type ShopNav = { ready: boolean; isShop: boolean; role: CustomerRole | null; clients: ClientOption[] }

export function useShopOwnerNav(): ShopNav {
  const [state, setState] = useState<ShopNav>({
    ready: !OWNER_VIEW_ENABLED,
    isShop: false,
    role: null,
    clients: [],
  })
  useEffect(() => {
    if (!OWNER_VIEW_ENABLED) return
    let cancelled = false
    ;(async () => {
      try {
        const meRes = await dedupeFetch('/api/me')
        const me: Me | null = meRes.ok ? await meRes.json() : null
        const role = customerRoleOf({ role: me?.activeRole, isSuperadmin: !!me?.profile?.is_superadmin })
        if (!role) {
          if (!cancelled) setState({ ready: true, isShop: false, role: null, clients: [] })
          return
        }
        const cRes = await dedupeFetch('/api/clients')
        const raw = cRes.ok ? await cRes.json() : []
        const clients: ClientOption[] = (Array.isArray(raw) ? raw : []).map((c: any) => ({ id: c.id, name: c.name }))
        if (!cancelled) setState({ ready: true, isShop: true, role, clients })
      } catch {
        if (!cancelled) setState({ ready: true, isShop: false, role: null, clients: [] })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return state
}

