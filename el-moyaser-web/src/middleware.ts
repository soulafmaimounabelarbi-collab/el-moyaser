import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

import { SHOP_COOKIE, slugFromHost } from '@/lib/tenant';

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const domain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN || undefined;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, { ...options, ...(domain ? { domain } : {}) }));
        }
      }
    }
  );
  // Refreshes the session cookie when needed
  const { data: { user } } = await supabase.auth.getUser();

  const slug = slugFromHost(req.headers.get('host'), process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost:3000');
  if (slug && req.cookies.get(SHOP_COOKIE)?.value !== slug) {
    res.cookies.set(SHOP_COOKIE, slug, { path: '/', sameSite: 'lax' });
  }

  if (req.nextUrl.pathname.startsWith('/app') && !user) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|.*\\.(?:png|svg|jpg|webp)$).*)']
};
