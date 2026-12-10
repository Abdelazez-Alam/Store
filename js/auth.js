import { supabase } from './supabase.js';

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // نميّز فقط حالات لا تكشف معلومة حساسة: بريد غير مؤكَّد (لا يُذكر إلا بعد كلمة مرور صحيحة)، أو انقطاع الشبكة
    if (error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message || '')) throw new Error('email_not_confirmed');
    if (error.status === 401 || /api key|apikey|invalid.*key/i.test(error.message || '')) throw new Error('bad_config');
    if (!navigator.onLine || error.status === 0 || /fetch|network/i.test(error.message || '')) throw new Error('network');
    throw new Error('auth_failed'); // غير ذلك: رسالة عامة (لا نكشف هل البريد موجود)
  }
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

// ---------- التحقق بخطوتين (TOTP) ----------
const mfaErr = (error) => {
  if (!navigator.onLine || error?.status === 0 || /fetch|network/i.test(error?.message || '')) return new Error('network');
  return new Error('mfa_invalid'); // لا نكشف تفاصيل: الرمز خاطئ أو منتهٍ
};
const verifiedFactors = (data) => (data?.totp ?? []).filter((f) => f.status === 'verified');

export async function mfaStatus() {
  const [a, f] = await Promise.all([supabase.auth.mfa.getAuthenticatorAssuranceLevel(), supabase.auth.mfa.listFactors()]);
  if (a.error || f.error) throw mfaErr(a.error || f.error);
  return { current: a.data?.currentLevel, next: a.data?.nextLevel, factors: verifiedFactors(f.data) };
}
// true: المستخدم فعّل MFA وجلسته الحالية بكلمة المرور فقط (aal1) ويلزمه إدخال الرمز
export async function mfaNeeded() {
  const s = await mfaStatus();
  return s.next === 'aal2' && s.current !== 'aal2';
}
export async function mfaVerify(code) {
  const { factors } = await mfaStatus();
  if (!factors.length || !/^\d{6}$/.test(String(code))) throw new Error('mfa_invalid');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factors[0].id, code: String(code) });
  if (error) throw mfaErr(error);
}
// بدء التفعيل: نحذف أي محاولة سابقة لم تكتمل ثم نُنشئ عاملاً جديداً
export async function mfaEnroll() {
  const { data: all, error: e0 } = await supabase.auth.mfa.listFactors();
  if (e0) throw mfaErr(e0);
  for (const f of (all?.all ?? []).filter((x) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `store-${Date.now()}` });
  if (error) throw mfaErr(error);
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}
export async function mfaConfirm(factorId, code) {
  if (!/^\d{6}$/.test(String(code))) throw new Error('mfa_invalid');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: String(code) });
  if (error) throw mfaErr(error);
}
export async function mfaDisable(factorId) {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw mfaErr(error);
}
