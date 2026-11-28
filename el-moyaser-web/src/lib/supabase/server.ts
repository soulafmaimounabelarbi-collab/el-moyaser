import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/** Server client acting as the signed-in user (RLS applies). */
export function supabaseServer() {
  const store = cookies();
  const domain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN || undefined;
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) => store.set(name, value, { ...options, ...(domain ? { domain } : {}) }));
          } catch {
            // called from a Server Component: the middleware refreshes the session instead
          }
        }
      }
    }
  );
}
