import 'server-only';
import { supabaseServer } from './supabase/server';
import { canSee } from './pages';

/**
 * Server-side permission check for API routes: the caller must be an active member of the shop
 * with access to one of the pages. Same rule as app.can() in the database.
 */
export async function requireMember(shopId: unknown, pages: string[]) {
  if (typeof shopId !== 'string' || !/^[0-9a-f-]{36}$/i.test(shopId)) return { error: 'not_member', status: 403 } as const;
  const supabase = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'not_authenticated', status: 401 } as const;
  const { data: m } = await supabase.from('shop_members').select('*').eq('shop_id', shopId).eq('user_id', user.id).eq('is_active', true).maybeSingle();
  if (!m) return { error: 'not_member', status: 403 } as const;
  if (!pages.some((p) => canSee(m.role, m.pages, p))) return { error: 'forbidden', status: 403 } as const;
  return { supabase, user, member: m } as const;
}
