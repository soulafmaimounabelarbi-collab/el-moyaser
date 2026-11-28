// =============================================================================
// Interface languages: Arabic (right-to-left), French, English.
// Texts = the desktop's own dictionary (generated from its i18n.js) + the
// phone-only texts in ./mobile.js. Customer messages (receipts, repair notices,
// reminders) are built separately in each customer's language (messaging.js),
// so changing the interface language never changes what customers receive.
// =============================================================================
import { I18nManager } from 'react-native';
import * as Updates from 'expo-updates';
import desktop from '../generated/desktopLocales.json';
import mobile from './mobile';

export const LANGUAGES = ['ar', 'fr', 'en'];
export const LANGUAGE_LABELS = { ar: 'العربية', fr: 'Français', en: 'English' };

const locales = {
  ar: { ...desktop.ar, ...mobile.ar },
  fr: { ...desktop.fr, ...mobile.fr },
  en: { ...desktop.en, ...mobile.en }
};

let current = 'ar';
const subscribers = new Set();

export function getLanguage() { return current; }
export function isRTL(lang = current) { return lang === 'ar'; }

/** t('key') or t('key', { name: 'x' }) / t('key', ['a', 'b']) for {name} / {0} placeholders */
export function t(key, vars) {
  const s = locales[current][key] ?? locales.ar[key] ?? locales.en[key] ?? key;
  if (!vars) return s;
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
}

export function onLanguageChange(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

/**
 * Switch language. Arabic needs the whole layout mirrored, which React Native only
 * applies after a reload; returns true when the app is reloading.
 */
export async function setLanguage(lang) {
  if (!LANGUAGES.includes(lang)) lang = 'ar';
  current = lang;
  subscribers.forEach((fn) => fn(lang));
  const wantRTL = isRTL(lang);
  if (I18nManager.isRTL !== wantRTL) {
    I18nManager.allowRTL(wantRTL);
    I18nManager.forceRTL(wantRTL);
    try { await Updates.reloadAsync(); return true; } catch (_) { /* dev client: reload manually */ }
  }
  return false;
}

/** Apply the saved language at startup without reloading (direction was set last time). */
export function initLanguage(lang) {
  current = LANGUAGES.includes(lang) ? lang : 'ar';
  const wantRTL = isRTL(current);
  if (I18nManager.isRTL !== wantRTL) {
    I18nManager.allowRTL(wantRTL);
    I18nManager.forceRTL(wantRTL);
    return true; // takes effect on next start
  }
  return false;
}

// ---- Arabic messages coming from the shared controllers (same method as the desktop's I18n.trData) ----
const AR = /[؀-ۿ]/;
let exact = null;
let patterns = null;
function build() {
  exact = new Map();
  patterns = [];
  for (const [key, val] of Object.entries(desktop.ar)) {
    if (typeof val !== 'string' || !AR.test(val)) continue;
    const v = val.replace(/\s+/g, ' ').trim();
    if (/\{\d+\}/.test(v)) {
      const literal = v.replace(/\{\d+\}/g, '').replace(/\s+/g, '');
      if (literal.length < 3) continue;
      const order = [];
      const re = v.split(/(\{\d+\})/).map((p) => {
        const m = p.match(/^\{(\d+)\}$/);
        if (m) { order.push(Number(m[1])); return '([\\s\\S]+?)'; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }).join('');
      patterns.push({ key, re: new RegExp(`^${re}$`), order, weight: literal.length });
    } else if (!exact.has(v)) exact.set(v, key);
  }
  patterns.sort((a, b) => b.weight - a.weight);
}

export function trData(text, minLiteral) {
  if (text === null || text === undefined || current === 'ar') return text;
  const s = String(text).replace(/\s+/g, ' ').trim();
  if (!AR.test(s)) return text;
  if (!exact) build();
  const key = exact.get(s);
  if (key) return locales[current][key] ?? text;
  for (const p of patterns) {
    if (p.weight < minLiteral) break;
    const m = s.match(p.re);
    if (!m) continue;
    const args = [];
    p.order.forEach((n, i) => { args[n] = trData(m[i + 1], minLiteral); });
    return String(locales[current][p.key] ?? text).replace(/\{(\d+)\}/g, (x, n) => args[n] ?? '');
  }
  return text;
}

/** Error / status text from a controller, in the interface language when known. */
export function trMessage(msg) {
  if (msg === null || msg === undefined) return '';
  const s = String(msg && msg.message ? msg.message : msg);
  const first = s.search(AR);
  if (first <= 0) return trData(s, 3);
  return s.slice(0, first) + trData(s.slice(first), 3);
}
