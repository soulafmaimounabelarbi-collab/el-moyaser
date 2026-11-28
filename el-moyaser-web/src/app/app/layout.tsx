import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase/server';
import { SHOP_COOKIE } from '@/lib/tenant';
import { ShopProvider, type Member, type Settings } from '@/components/shop';
import { AppShell } from '@/components/app-shell';

export const dynamic = 'force-dynamic';

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const supabase = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // RLS returns only memberships of shops this user belongs to
  const { data: rows } = await supabase
    .from('shop_members')
    .select('*, shops(id, slug, name)')
    .eq('user_id', user.id)
    .eq('is_active', true);
  type Row = Member & { shops: { id: string; slug: string; name: string } | null };
  const memberships = ((rows ?? []) as Row[]).filter((r) => r.shops);
  if (!memberships.length) redirect('/signup?finish=1');

  const wanted = cookies().get(SHOP_COOKIE)?.value;
  const current = memberships.find((m) => m.shops!.slug === wanted) ?? memberships[0];
  const { data: settings } = await supabase.from('shop_settings').select('*').eq('shop_id', current.shop_id).single();
  await supabase.rpc('touch_login', { p_shop: current.shop_id });

  const { shops, ...member } = current;
  return (
    <ShopProvider
      shop={{ id: shops!.id, slug: shops!.slug, name: shops!.name }}
      member={member as Member}
      settings={settings as Settings}
      memberships={memberships.map((m) => ({ slug: m.shops!.slug, name: m.shops!.name }))}
    >
      <AppShell>{children}</AppShell>
    </ShopProvider>
  );
}
