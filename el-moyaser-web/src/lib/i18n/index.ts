import { dict, type DictKey } from './dict';

export type Locale = 'ar' | 'fr' | 'en';
export const LOCALES: Locale[] = ['ar', 'fr', 'en'];
export const DEFAULT_LOCALE: Locale = 'ar';
export const LOCALE_COOKIE = 'em_locale';
export const THEME_COOKIE = 'em_theme';

const IDX: Record<Locale, 0 | 1 | 2> = { ar: 0, fr: 1, en: 2 };

export const isLocale = (v: unknown): v is Locale => v === 'ar' || v === 'fr' || v === 'en';
export const dirOf = (l: Locale) => (l === 'ar' ? 'rtl' : 'ltr');
export const intlLocale = (l: Locale) => (l === 'ar' ? 'ar-DZ' : l === 'fr' ? 'fr-FR' : 'en-US');

/** Translate a key and fill {placeholders}. Unknown keys fall back to Arabic, then to the key itself. */
export function translate(locale: Locale, key: DictKey | string, vars?: Record<string, string | number>): string {
  const entry = (dict as Record<string, readonly [string, string, string]>)[key];
  let s = entry ? entry[IDX[locale]] || entry[0] : key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
  return s;
}

export type { DictKey };
