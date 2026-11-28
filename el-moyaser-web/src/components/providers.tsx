'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LOCALE_COOKIE, THEME_COOKIE, dirOf, translate, type Locale } from '@/lib/i18n';
import { Toaster } from './toast';

interface I18nCtx {
  locale: Locale;
  t: (key: string, vars?: Record<string, string | number>) => string;
  setLocale: (l: Locale) => void;
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
}

const Ctx = createContext<I18nCtx | null>(null);

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function Providers({ locale: initial, theme: initialTheme, children }: { locale: Locale; theme: 'light' | 'dark'; children: React.ReactNode }) {
  const router = useRouter();
  const [locale, setLocaleState] = useState<Locale>(initial);
  const [theme, setThemeState] = useState<'light' | 'dark'>(initialTheme);

  const setLocale = useCallback((l: Locale) => {
    setCookie(LOCALE_COOKIE, l);
    setLocaleState(l);
    document.documentElement.lang = l;
    document.documentElement.dir = dirOf(l);
    router.refresh();
  }, [router]);

  const setTheme = useCallback((th: 'light' | 'dark') => {
    setCookie(THEME_COOKIE, th);
    setThemeState(th);
    document.documentElement.dataset.theme = th;
  }, []);

  // Register the service worker (installable app; caches the shell only)
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  const value = useMemo<I18nCtx>(() => ({
    locale, setLocale, theme, setTheme,
    t: (key, vars) => translate(locale, key, vars)
  }), [locale, setLocale, theme, setTheme]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <Toaster />
    </Ctx.Provider>
  );
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useI18n outside Providers');
  return c;
}
