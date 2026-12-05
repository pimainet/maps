'use client'

// Khi cờ OWNER_VIEW_ENABLED bật: thành viên được mời (role member) mở trang chủ
// hoặc giao diện nhân viên sẽ được chuyển tới /clients/[id]/owner (hoặc trang chọn quán).
// Nhân viên (owner/admin/superadmin) không bị đổi đường đi.
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { OWNER_VIEW_ENABLED } from '@/lib/features'
import { isShopOwnerViewer, shopOwnerRedirect, type ClientOption } from '@/lib/owner/access'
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
        const shop = isShopOwnerViewer({ role: me?.activeRole, isSuperadmin: !!me?.profile?.is_superadmin })
        if (cancelled) return
        if (!shop) {
          setReady(true)
          return
        }
        const cRes = await dedupeFetch('/api/clients')
        const raw = cRes.ok ? await cRes.json() : []
        const clients: ClientOption[] = (Array.isArray(raw) ? raw : []).map((c: any) => ({ id: c.id, name: c.name }))
        const to = shopOwnerRedirect(pathname, clients)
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

export function useShopOwnerNav(): { ready: boolean; isShop: boolean; clients: ClientOption[] } {
  const [state, setState] = useState<{ ready: boolean; isShop: boolean; clients: ClientOption[] }>({
    ready: !OWNER_VIEW_ENABLED,
    isShop: false,
    clients: [],
  })
  useEffect(() => {
    if (!OWNER_VIEW_ENABLED) return
    let cancelled = false
    ;(async () => {
      try {
        const meRes = await dedupeFetch('/api/me')
        const me: Me | null = meRes.ok ? await meRes.json() : null
        const shop = isShopOwnerViewer({ role: me?.activeRole, isSuperadmin: !!me?.profile?.is_superadmin })
        if (!shop) {
          if (!cancelled) setState({ ready: true, isShop: false, clients: [] })
          return
        }
        const cRes = await dedupeFetch('/api/clients')
        const raw = cRes.ok ? await cRes.json() : []
        const clients: ClientOption[] = (Array.isArray(raw) ? raw : []).map((c: any) => ({ id: c.id, name: c.name }))
        if (!cancelled) setState({ ready: true, isShop: true, clients })
      } catch {
        if (!cancelled) setState({ ready: true, isShop: false, clients: [] })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return state
}

