'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { PublicHeader } from '@/components/public-header';
import { useI18n } from '@/components/providers';
import { Field, errorText } from '@/components/ui';
import { supabaseBrowser } from '@/lib/supabase/client';
import { SHOP_COOKIE, SLUG_RE, shopUrl } from '@/lib/tenant';

export default function SignupPage() {
  return <Suspense><Signup /></Suspense>;
}

function Signup() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const [finishing, setFinishing] = useState(params.get('finish') === '1');
  const [f, setF] = useState({ full_name: '', email: '', password: '', shop_name: '', slug: '', username: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  // Signed in but without a shop (e.g. after confirming the email): only the shop part is asked
  useEffect(() => {
    supabaseBrowser().auth.getUser().then(({ data }) => { if (data.user) setFinishing(true); });
  }, []);

  const createShop = async () => {
    const db = supabaseBrowser();
    const slug = f.slug.trim().toLowerCase();
    const { error: err } = await db.rpc('create_shop', {
      p_slug: slug, p_name: f.shop_name.trim(), p_full_name: f.full_name.trim() || f.shop_name.trim(),
      p_username: f.username.trim().toLowerCase()
    });
    if (err) throw err;
    document.cookie = `${SHOP_COOKIE}=${slug}; path=/; samesite=lax`;
    // On the hosted platform each shop has its own address; locally /app is enough
    if (process.env.NEXT_PUBLIC_COOKIE_DOMAIN) window.location.href = shopUrl(slug);
    else { router.replace('/app'); router.refresh(); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const slug = f.slug.trim().toLowerCase();
    if (!f.shop_name.trim()) return setError(t('err_shop_name_required'));
    if (!SLUG_RE.test(slug)) return setError(t('err_invalid_slug'));
    if (!/^[a-z0-9_.-]{3,32}$/.test(f.username.trim().toLowerCase())) return setError(t('err_invalid_username'));
    setBusy(true);
    try {
      if (!finishing) {
        if (!f.email.includes('@')) throw new Error(t('required'));
        if (f.password.length < 8) throw new Error(t('err_weak_password'));
        const { data, error: err } = await supabaseBrowser().auth.signUp({
          email: f.email.trim(), password: f.password, options: { data: { full_name: f.full_name.trim() } }
        });
        if (err) throw err;
        if (!data.session) { setNotice(t('signup_check_email')); return; }
      }
      await createShop();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const preview = shopUrl(f.slug.trim().toLowerCase() || 'myshop', '');
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-lg px-4 py-8">
        <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
          <h1 className="text-2xl font-extrabold">{finishing ? t('signup_finish_title') : t('signup_title')}</h1>
          {notice ? <p role="status" className="rounded-xl bg-info/10 px-3 py-3 font-semibold text-info">{notice}</p> : <>
            <Field label={t('signup_owner')}>
              {(id) => <input id={id} className="input" value={f.full_name} onChange={set('full_name')} autoComplete="name" />}
            </Field>
            {!finishing && <>
              <Field label={t('email')}>
                {(id) => <input id={id} type="email" className="input ltr" value={f.email} onChange={set('email')} autoComplete="email" required />}
              </Field>
              <Field label={t('password')} hint={t('err_weak_password')}>
                {(id) => <input id={id} type="password" className="input ltr" value={f.password} onChange={set('password')} autoComplete="new-password" required minLength={8} />}
              </Field>
            </>}
            <Field label={t('signup_shop_name')}>
              {(id) => <input id={id} className="input" value={f.shop_name} onChange={set('shop_name')} required />}
            </Field>
            <Field label={t('signup_slug')} hint={t('signup_slug_hint', { url: preview })}>
              {(id) => <input id={id} className="input ltr" value={f.slug} onChange={set('slug')} required pattern="[a-z0-9-]{3,32}" />}
            </Field>
            <Field label={t('signup_username')} hint={t('err_invalid_username')}>
              {(id) => <input id={id} className="input ltr" value={f.username} onChange={set('username')} required autoComplete="username" />}
            </Field>
            {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{error}</p>}
            <button className="btn btn-primary w-full" disabled={busy}>{busy ? t('loading') : t('signup_submit')}</button>
          </>}
          {!finishing && <p className="text-center text-sm text-muted">
            {t('signup_have_account')} <Link className="font-bold text-primary underline" href="/login">{t('login_submit')}</Link>
          </p>}
        </form>
      </main>
    </div>
  );
}
