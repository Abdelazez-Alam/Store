import { supabase } from './supabase.js';

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error('auth_failed'); // رسالة عامة: لا نكشف سبب الرفض
  return data.session;
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function changePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error('password_failed');
}

export function onAuthChange(cb) {
  return supabase.auth.onAuthStateChange((event, session) => cb(event, session));
}

// getSession() محلية فقط؛ getUser() تسأل الخادم. تكشف جلسة مستخدم حُذف أو انتهت صلاحية رمزه.
// 'ok' | 'invalid' (يجب الخروج) | 'unknown' (لا اتصال: نكمل بالجلسة المحلية)
export async function verifyUser() {
  if (!navigator.onLine) return 'unknown';
  try {
    const { data, error } = await supabase.auth.getUser();
    if (data?.user) return 'ok';
    if (!error) return 'invalid';
    if ([400, 401, 403, 404].includes(error.status) || /user.*(not|found)|jwt|token|session/i.test(error.message || '')) return 'invalid';
    return 'unknown';
  } catch { return 'unknown'; }
}

// خروج محلي بدون الحاجة لاتصال (لا يلغي الجلسة على الخادم)
export async function signOutLocal() {
  try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* ignore */ }
}
