// تمييز أخطاء الشبكة/الجلسة (نعيد المحاولة لاحقاً) عن أخطاء العمل (مثل نقص مخزون: تُعلَّم "فشلت").
export function isNetworkError(e) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /fetch|network|load failed|timed? ?out|abort|offline|connection/i.test(String(e?.message ?? ''));
}
export function isAuthError(e) {
  return e?.status === 401 || /jwt|not_authenticated|invalid.*token|refresh token/i.test(String(e?.message ?? ''));
}
