import { getLocale } from '../i18n.js';

// أرقام لاتينية (0-9) حتى مع العربية: أوضح في الأسعار والفواتير.
function loc() { return getLocale() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'; }

export function money(n, currency = 'EGP') {
  const v = Number(n) || 0;
  try { return new Intl.NumberFormat(loc(), { style: 'currency', currency, maximumFractionDigits: 2 }).format(v); }
  catch { return `${v.toFixed(2)} ${currency}`; } // رمز عملة غير معروف
}

export function num(n, max = 3) {
  return new Intl.NumberFormat(loc(), { maximumFractionDigits: max }).format(Number(n) || 0);
}

export function pct(n) { return `${num(n, 1)}%`; }

export function compact(n) {
  return new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0);
}
