// GENERATED from packages/core/src by scripts/copy-to-desktop.js. Edit the original, not this copy.
// =============================================================================
// Amounts in words for the official invoice ("Arrêtée la présente facture à la
// somme de ..."). Arabic and French follow the desktop's original algorithm in
// pos.js word for word; English is added. The currency comes from Settings
// (DZD by default).
//
// UMD: require('./words') in Node / React Native, or <script> in the desktop
// window (exposed as window.MoyaserWords).
// =============================================================================
(function (root) {
  'use strict';

  const CURRENCIES = {
    DZD: {
      ar: { major: 'دينار جزائري', minor: 'سنتيم' },
      fr: { major: 'dinar algérien', majorPlural: 'dinars algériens', minor: 'centimes' },
      en: { major: 'Algerian dinar', majorPlural: 'Algerian dinars', minor: 'centimes' }
    },
    EUR: {
      ar: { major: 'يورو', minor: 'سنت' },
      fr: { major: 'euro', majorPlural: 'euros', minor: 'centimes' },
      en: { major: 'euro', majorPlural: 'euros', minor: 'cents' }
    },
    USD: {
      ar: { major: 'دولار أمريكي', minor: 'سنت' },
      fr: { major: 'dollar américain', majorPlural: 'dollars américains', minor: 'cents' },
      en: { major: 'US dollar', majorPlural: 'US dollars', minor: 'cents' }
    },
    MAD: {
      ar: { major: 'درهم مغربي', minor: 'سنتيم' },
      fr: { major: 'dirham marocain', majorPlural: 'dirhams marocains', minor: 'centimes' },
      en: { major: 'Moroccan dirham', majorPlural: 'Moroccan dirhams', minor: 'centimes' }
    },
    TND: {
      ar: { major: 'دينار تونسي', minor: 'مليم' },
      fr: { major: 'dinar tunisien', majorPlural: 'dinars tunisiens', minor: 'millimes' },
      en: { major: 'Tunisian dinar', majorPlural: 'Tunisian dinars', minor: 'millimes' }
    }
  };

  function splitAmount(amount) {
    const n = Math.max(0, Number(amount) || 0);
    const intPart = Math.floor(n);
    const decPart = Math.round((n - intPart) * 100);
    return { intPart, decPart };
  }

  function currencyNames(code, lang) {
    const c = CURRENCIES[String(code || 'DZD').toUpperCase()] || CURRENCIES.DZD;
    return c[lang] || c.fr;
  }

  // ---- Arabic (same algorithm as desktop pos.js _numberToArabicWords) ----
  function toArabic(amount, code) {
    const { intPart, decPart } = splitAmount(amount);
    const names = currencyNames(code, 'ar');
    const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة',
      'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر',
      'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
    const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
    const hundreds = ['', 'مائة', 'مئتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

    function convertGroup(n) {
      if (n === 0) return '';
      const h = Math.floor(n / 100);
      const r = n % 100;
      let s = '';
      if (h > 0) s += hundreds[h];
      if (r > 0) {
        if (s) s += ' و';
        if (r < 20) {
          s += ones[r];
        } else {
          const t = Math.floor(r / 10);
          const o = r % 10;
          if (o > 0) s += ones[o] + ' و';
          s += tens[t];
        }
      }
      return s;
    }

    if (intPart === 0) {
      let res = 'صفر ' + names.major;
      if (decPart > 0) res += ' و ' + convertGroup(decPart) + ' ' + names.minor;
      return res;
    }

    const billions = Math.floor(intPart / 1000000000);
    const millions = Math.floor((intPart % 1000000000) / 1000000);
    const thousands = Math.floor((intPart % 1000000) / 1000);
    const rest = intPart % 1000;

    const parts = [];
    if (billions > 0) parts.push(convertGroup(billions) + ' مليار');
    if (millions > 0) parts.push(convertGroup(millions) + ' مليون');
    if (thousands > 0) {
      if (thousands === 1) parts.push('ألف');
      else if (thousands === 2) parts.push('ألفان');
      else if (thousands >= 3 && thousands <= 10) parts.push(convertGroup(thousands) + ' آلاف');
      else parts.push(convertGroup(thousands) + ' ألف');
    }
    if (rest > 0) parts.push(convertGroup(rest));

    let res = parts.join(' و ') + ' ' + names.major;
    if (decPart > 0) res += ' و ' + convertGroup(decPart) + ' ' + names.minor;
    return res;
  }

  // ---- French (same algorithm as desktop pos.js _numberToFrenchWords) ----
  function toFrench(amount, code) {
    const { intPart, decPart } = splitAmount(amount);
    const names = currencyNames(code, 'fr');
    const ones = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
      'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
    const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante-dix', 'quatre-vingt', 'quatre-vingt-dix'];

    function twoDigits(n) {
      if (n < 20) return ones[n];
      const t = Math.floor(n / 10);
      const o = n % 10;
      if (t === 7) return 'soixante-' + (o === 1 ? 'et-onze' : ones[10 + o]);
      if (t === 9) return 'quatre-vingt-' + ones[10 + o];
      if (o === 0) return tens[t] + (t === 8 ? 's' : '');
      if (o === 1 && t < 8) return tens[t] + '-et-un';
      return tens[t] + '-' + ones[o];
    }

    function threeDigits(n) {
      if (n === 0) return '';
      const h = Math.floor(n / 100);
      const r = n % 100;
      let s = '';
      if (h === 1) s = 'cent';
      else if (h > 1) s = ones[h] + ' cent' + (r === 0 ? 's' : '');
      if (r > 0) {
        if (s) s += ' ';
        s += twoDigits(r);
      }
      return s;
    }

    if (intPart === 0) {
      let res = 'Zéro ' + names.major;
      if (decPart > 0) res += ' et ' + twoDigits(decPart) + ' ' + names.minor;
      return res;
    }

    const millions = Math.floor(intPart / 1000000);
    const thousands = Math.floor((intPart % 1000000) / 1000);
    const rest = intPart % 1000;

    const parts = [];
    if (millions > 0) parts.push(millions === 1 ? 'un million' : threeDigits(millions) + ' millions');
    if (thousands > 0) parts.push(thousands === 1 ? 'mille' : threeDigits(thousands) + ' mille');
    if (rest > 0) parts.push(threeDigits(rest));

    let res = parts.join(' ');
    res = res.charAt(0).toUpperCase() + res.slice(1);
    res += ' ' + (intPart > 1 ? names.majorPlural : names.major);
    if (decPart > 0) res += ' et ' + twoDigits(decPart) + ' ' + names.minor;
    return res;
  }

  // ---- English ----
  function toEnglish(amount, code) {
    const { intPart, decPart } = splitAmount(amount);
    const names = currencyNames(code, 'en');
    const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
      'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    function under1000(n) {
      const h = Math.floor(n / 100);
      const r = n % 100;
      const out = [];
      if (h) out.push(ones[h] + ' hundred');
      if (r) out.push(r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? '-' + ones[r % 10] : ''));
      return out.join(' and ');
    }
    if (intPart === 0 && decPart === 0) return 'Zero ' + names.majorPlural;
    const scales = [[1000000000, 'billion'], [1000000, 'million'], [1000, 'thousand']];
    let n = intPart;
    const parts = [];
    for (const [value, word] of scales) {
      if (n >= value) {
        parts.push(under1000(Math.floor(n / value)) + ' ' + word);
        n %= value;
      }
    }
    if (n) parts.push(under1000(n));
    let res = parts.length ? parts.join(' ') : 'zero';
    res = res.charAt(0).toUpperCase() + res.slice(1);
    res += ' ' + (intPart === 1 ? names.major : names.majorPlural);
    if (decPart > 0) res += ' and ' + under1000(decPart) + ' ' + names.minor;
    return res;
  }

  /** Amount in words in the given language (ar | fr | en). */
  function amountInWords(amount, lang, currencyCode) {
    if (lang === 'ar') return toArabic(amount, currencyCode);
    if (lang === 'en') return toEnglish(amount, currencyCode);
    return toFrench(amount, currencyCode);
  }

  const api = { amountInWords, toArabic, toFrench, toEnglish, CURRENCIES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MoyaserWords = api;
})(typeof window !== 'undefined' ? window : this);
