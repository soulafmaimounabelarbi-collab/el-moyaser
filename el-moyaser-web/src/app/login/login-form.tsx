'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PublicHeader } from '@/components/public-header';
import { useI18n } from '@/components/providers';
import { Field, errorText } from '@/components/ui';
import { supabaseBrowser } from '@/lib/supabase/client';
import { SHOP_COOKIE, SLUG_RE, staffEmail } from '@/lib/tenant';

export function LoginForm({ initialShop, next }: { initialShop: string; next?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [shop, setShop] = useState(initialShop);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const id = identifier.trim();
    const slug = shop.trim().toLowerCase();
    if (!id || !password) return setError(t('required'));
    if (!id.includes('@') && !SLUG_RE.test(slug)) return setError(t('err_invalid_slug'));
    const email = id.includes('@') ? id : staffEmail(id, slug);
    setBusy(true);
    const { error: err } = await supabaseBrowser().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (err) return setError(errorText(t, err));
    if (slug) document.cookie = `${SHOP_COOKIE}=${slug}; path=/; samesite=lax`;
    router.replace(next && next.startsWith('/app') ? next : '/app');
    router.refresh();
  };

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-md px-4 py-8">
        <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
          <h1 className="text-2xl font-extrabold">{t('login_title')}</h1>
          <Field label={t('login_shop')} hint={t('login_shop_hint')}>
            {(fid) => <input id={fid} className="input ltr" value={shop} onChange={(e) => setShop(e.target.value)} autoComplete="organization" />}
          </Field>
          <Field label={t('login_identifier')}>
            {(fid) => <input id={fid} className="input ltr" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />}
          </Field>
          <Field label={t('password')}>
            {(fid) => <input id={fid} type="password" className="input ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />}
          </Field>
          {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? t('loading') : t('login_submit')}</button>
          <p className="text-center text-sm text-muted">
            {t('login_no_account')} <Link className="font-bold text-primary underline" href="/signup">{t('landing_cta_signup')}</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
