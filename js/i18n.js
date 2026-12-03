let dict = {};
let current = 'ar';

export function getLocale() { return current; }

export async function setLocale(lang) {
  if (!['ar', 'en'].includes(lang)) lang = 'ar';
  try {
    const res = await fetch(new URL(`../i18n/${lang}.json`, import.meta.url));
    dict = await res.json();
  } catch { /* بدون إنترنت وبدون كاش: نكمل بالمفاتيح */ }
  current = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('app.name');
  try { localStorage.setItem('lang', lang); } catch { /* ignore */ }
}

export function t(key) { return dict[key] ?? key; }

export function savedLocale() {
  try { return localStorage.getItem('lang') || 'ar'; } catch { return 'ar'; }
}
