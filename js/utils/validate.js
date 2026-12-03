// تحقق من المدخلات في الواجهة (للتجربة). التحقق الفعلي والملزم موجود في قاعدة البيانات.
export function cleanText(v, max = 120) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function toNumber(v, { min = -Infinity, max = Infinity } = {}) {
  const n = Number(String(v).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
export const FIELD_TYPES = ['text', 'number', 'date'];
