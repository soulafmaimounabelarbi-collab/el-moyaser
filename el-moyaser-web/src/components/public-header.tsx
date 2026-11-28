'use client';
import Link from 'next/link';
import { useI18n } from './providers';
import { Icon } from './ui';
import { LOCALES } from '@/lib/i18n';

const LABEL = { ar: 'العربية', fr: 'Français', en: 'English' } as const;

export function PublicHeader() {
  const { t, locale, setLocale, theme, setTheme } = useI18n();
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-4">
      <Link href="/" className="flex items-center gap-2 font-extrabold text-navy">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/logo-mark.svg" alt="" width={36} height={36} className="dark:invert" />
        <span className="text-lg">{t('app_name')}</span>
      </Link>
      <div className="ms-auto flex items-center gap-2">
        <label className="sr-only" htmlFor="pub-lang">{t('language')}</label>
        <select id="pub-lang" className="input w-auto py-1.5" value={locale} onChange={(e) => setLocale(e.target.value as typeof locale)}>
          {LOCALES.map((l) => <option key={l} value={l}>{LABEL[l]}</option>)}
        </select>
        <button className="btn-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? t('theme_light') : t('theme_dark')}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </div>
    </header>
  );
}
