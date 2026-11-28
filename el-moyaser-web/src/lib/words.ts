// Amount in words for the official invoice — ported unchanged from the desktop app
// (POSModule._numberToArabicWords / _numberToFrenchWords).

export function numberToArabicWords(amount: number): string {
  const intPart = Math.floor(amount);
  const decPart = Math.round((amount - intPart) * 100);
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة',
    'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر',
    'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مئتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

  const group = (n: number): string => {
    if (n === 0) return '';
    const h = Math.floor(n / 100);
    const r = n % 100;
    let s = '';
    if (h > 0) s += hundreds[h];
    if (r > 0) {
      if (s) s += ' و';
      if (r < 20) s += ones[r];
      else {
        const t = Math.floor(r / 10);
        const o = r % 10;
        if (o > 0) s += ones[o] + ' و';
        s += tens[t];
      }
    }
    return s;
  };

  if (intPart === 0) {
    let res = 'صفر دينار جزائري';
    if (decPart > 0) res += ' و ' + group(decPart) + ' سنتيم';
    return res;
  }
  const billions = Math.floor(intPart / 1e9);
  const millions = Math.floor((intPart % 1e9) / 1e6);
  const thousands = Math.floor((intPart % 1e6) / 1000);
  const rest = intPart % 1000;
  const parts: string[] = [];
  if (billions > 0) parts.push(group(billions) + ' مليار');
  if (millions > 0) parts.push(group(millions) + ' مليون');
  if (thousands > 0) {
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands >= 3 && thousands <= 10) parts.push(group(thousands) + ' آلاف');
    else parts.push(group(thousands) + ' ألف');
  }
  if (rest > 0) parts.push(group(rest));
  let res = parts.join(' و ') + ' دينار جزائري';
  if (decPart > 0) res += ' و ' + group(decPart) + ' سنتيم';
  return res;
}

export function numberToFrenchWords(amount: number): string {
  const intPart = Math.floor(amount);
  const decPart = Math.round((amount - intPart) * 100);
  const ones = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
    'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante-dix', 'quatre-vingt', 'quatre-vingt-dix'];

  const two = (n: number): string => {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    if (t === 7) return 'soixante-' + (o === 1 ? 'et-onze' : ones[10 + o]);
    if (t === 9) return 'quatre-vingt-' + ones[10 + o];
    if (o === 0) return tens[t] + (t === 8 ? 's' : '');
    if (o === 1 && t < 8) return tens[t] + '-et-un';
    return tens[t] + '-' + ones[o];
  };
  const three = (n: number): string => {
    if (n === 0) return '';
    const h = Math.floor(n / 100);
    const r = n % 100;
    let s = '';
    if (h === 1) s = 'cent';
    else if (h > 1) s = ones[h] + ' cent' + (r === 0 ? 's' : '');
    if (r > 0) {
      if (s) s += ' ';
      s += two(r);
    }
    return s;
  };

  if (intPart === 0) {
    let res = 'Zéro dinar algérien';
    if (decPart > 0) res += ' et ' + two(decPart) + ' centimes';
    return res;
  }
  const millions = Math.floor(intPart / 1e6);
  const thousands = Math.floor((intPart % 1e6) / 1000);
  const rest = intPart % 1000;
  const parts: string[] = [];
  if (millions > 0) parts.push(millions === 1 ? 'un million' : three(millions) + ' millions');
  if (thousands > 0) parts.push(thousands === 1 ? 'mille' : three(thousands) + ' mille');
  if (rest > 0) parts.push(three(rest));
  let res = parts.join(' ');
  res = res.charAt(0).toUpperCase() + res.slice(1);
  res += ' dinars algériens';
  if (decPart > 0) res += ' et ' + two(decPart) + ' centimes';
  return res;
}
