import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        },
      },
    },
  )

  // getClaims() làm mới phiên khi cần và xác thực JWT tại chỗ (khoá bất đối xứng) — không tốn 1 vòng gọi mạng mỗi request.
  const { data: claimsData } = await supabase.auth.getClaims()
  const user = claimsData?.claims?.sub ? { id: claimsData.claims.sub } : null

  const { pathname } = request.nextUrl
  const isPublic =
    pathname.startsWith('/login') ||
    pathname.startsWith('/signup') ||
    pathname.startsWith('/auth') ||
    // Chính sách bảo mật / Điều khoản: phải xem được trước khi đăng ký (Luật TMĐT 122/2025 Điều 11).
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname.startsWith('/api/public/') ||
    // Cron authenticates with CRON_SECRET; unsubscribe links use an HMAC signature.
    pathname.startsWith('/api/cron/') ||
    pathname.startsWith('/api/notifications/unsubscribe') ||
    pathname.startsWith('/u/') ||
    pathname.startsWith('/g/') ||
    // Link duyệt bài tự đăng cho chủ cơ sở (token tự ký, có hạn).
    pathname.startsWith('/p/') ||
    pathname.startsWith('/owner-preview') ||
    pathname.startsWith('/report-preview') ||
    // Link báo cáo tháng chia sẻ qua Zalo (token ngẫu nhiên, có hạn, chỉ đọc).
    pathname.startsWith('/m/') ||
    pathname.startsWith('/api/photos/') ||
    pathname.startsWith('/api/autopost/') ||
    // Hộp thư review: link duyệt của chủ quán (token) và các API Make gọi (Bearer AUTOPOST_SECRET).
    pathname.startsWith('/r/') ||
    pathname.startsWith('/api/reviews/prepare') ||
    pathname.startsWith('/api/reviews/sync') ||
    pathname.startsWith('/api/reviews/result') ||
    // DataForSEO pingback: xác thực bằng HMAC (RANKGRID_PINGBACK_SECRET).
    pathname.startsWith('/api/rankgrid/pingback') ||
    // Webhook ngân hàng/cổng thanh toán (SePay): tự xác thực bằng HMAC / API key trong route.
    pathname.startsWith('/api/webhooks/')

  if (!user && !isPublic) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('next', pathname)
    return NextResponse.redirect(url)
  }

  if (user && (pathname.startsWith('/login') || pathname.startsWith('/signup'))) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    // Match all routes except framework assets and static image files.
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
