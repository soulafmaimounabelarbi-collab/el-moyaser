'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useI18n } from './providers';
import { useShop } from './shop';
import { Icon } from './ui';
import { PAGES, SHORTCUTS, pageForPath } from '@/lib/pages';
import { LOCALES, type Locale } from '@/lib/i18n';
import { supabaseBrowser } from '@/lib/supabase/client';
import { shopUrl } from '@/lib/tenant';

const LANG_SHORT: Record<Locale, string> = { ar: 'ع', fr: 'FR', en: 'EN' };

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale, theme, setTheme } = useI18n();
  const { shop, member, can, logoUrl, memberships, settings } = useShop();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(true);

  const visible = PAGES.filter((p) => can(p.key));
  const current = pageForPath(pathname);
  const allowed = !current || can(current.key);

  // Keyboard shortcuts: the browser default is prevented only for these keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const page = SHORTCUTS[e.key];
      if (!page || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      const def = PAGES.find((p) => p.key === page);
      if (def && can(page)) router.push(def.path);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can, router]);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    up();
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', up); };
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  const logout = async () => {
    await supabaseBrowser().auth.signOut();
    router.replace('/login');
    router.refresh();
  };

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="btn btn-primary sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50">{t('skip_to_content')}</a>

      <aside
        className={`no-print fixed inset-y-0 start-0 z-40 w-64 bg-[#0f172a] text-slate-300 transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : 'ltr:-translate-x-full rtl:translate-x-full'}`}
        aria-label={t('menu')}
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl ?? '/icons/logo-mark.svg'} alt="" className="h-9 w-9 object-contain" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-bold text-white">{settings.shop_name || shop.name}</div>
            <div className="ltr truncate text-xs text-slate-400">{shop.slug}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-1 overflow-y-auto p-3" style={{ maxHeight: 'calc(100vh - 80px)' }}>
          {visible.map((p) => {
            const active = current?.key === p.key;
            return (
              <Link key={p.key} href={p.path} aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${active ? 'bg-indigo-500/25 text-white' : 'hover:bg-white/5 hover:text-white'}`}>
                <Icon name={p.icon} />
                <span className="flex-1">{t(p.label)}</span>
                {p.shortcut && <kbd className="rounded bg-white/10 px-1.5 text-[10px] text-slate-300">{p.shortcut}</kbd>}
              </Link>
            );
          })}
        </nav>
      </aside>
      {open && <button className="fixed inset-0 z-30 bg-black/40 lg:hidden" aria-label={t('close')} onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur sm:px-5">
          <button className="btn-icon lg:hidden" onClick={() => setOpen(true)} aria-label={t('menu')}><Icon name="menu" /></button>
          {memberships.length > 1 && (
            <select className="input max-w-[180px] py-1" aria-label={t('login_shop')} value={shop.slug}
              onChange={(e) => { window.location.href = shopUrl(e.target.value); }}>
              {memberships.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}
            </select>
          )}
          <div className="ms-auto flex items-center gap-2">
            <div className="seg" role="radiogroup" aria-label={t('language')}>
              {LOCALES.map((l) => (
                <label key={l} title={l}>
                  <input type="radio" name="ui-lang" checked={locale === l} onChange={() => setLocale(l)} />
                  <span className="!px-2.5 !py-1">{LANG_SHORT[l]}</span>
                </label>
              ))}
            </div>
            <button className="btn-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? t('theme_light') : t('theme_dark')}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <div className="hidden text-end sm:block">
              <div className="text-sm font-bold leading-tight">{member.full_name}</div>
              <div className="text-xs text-subtle">{t(`role_${member.role}`)}</div>
            </div>
            <button className="btn-icon" onClick={logout} aria-label={t('logout')} title={t('logout')}><Icon name="logout" /></button>
          </div>
        </header>
        {!online && <div className="no-print bg-warning px-4 py-2 text-center text-sm font-bold text-white" role="alert">{t('offline_banner')}</div>}
        <main id="main" className="mx-auto w-full max-w-[1500px] flex-1 p-3 sm:p-5">
          {visible.length === 0 ? <p className="card p-8 text-center">{t('no_pages')}</p>
            : allowed ? children : <p className="card p-8 text-center font-semibold" role="alert">{t('no_access')}</p>}
        </main>
      </div>
    </div>
  );
}
