import { IS_CONFIGURED } from './config.js';
import { h, clear } from './utils/dom.js';
import { setLocale, savedLocale, t } from './i18n.js';
import { renderLogin } from './pages/login.js';
import { renderMfa } from './pages/mfa.js';
import { buildShell } from './ui/shell.js';
import { currentPath, resolve, go, runLeaves } from './router.js';
import { toast } from './ui/toast.js';
import { isAuthError } from './offline/net.js';

const app = document.getElementById('app');
const boot = document.getElementById('boot');
let api = null; // تُحمَّل فقط عند ضبط Supabase

try { const th = localStorage.getItem('theme'); if (th && th !== 'auto') document.documentElement.dataset.theme = th; } catch { /* ignore */ }

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } };

function showApp() { boot.hidden = true; app.hidden = false; }

async function renderRoute() {
  runLeaves();
  const path = currentPath();
  if (!api || !api.state.session) {
    if (path !== '/login') { go('/login'); return; }
    return showLogin();
  }
  if (path === '/login') { go('/'); return; }

  // الصفحة الرئيسية بلا لاحقة: نخفي "#/" من شريط العنوان (الهاش ضروري فقط للصفحات الأخرى لتفادي 404 في GitHub Pages)
  if (path === '/' && (location.hash === '#/' || location.hash === '#')) history.replaceState(null, '', location.pathname + location.search);
  const route = resolve(path);
  const { root, content } = buildShell(path, api.state.settings?.business_name);
  clear(app).append(root);
  content.append(api.mountStatus());
  root.querySelector('#logout')?.addEventListener('click', () => api.auth.signOut());
  showApp();
  try {
    const mod = await route.page();
    await mod.render(content, route);
    content.querySelector('#logout-more')?.addEventListener('click', () => api.auth.signOut());
  } catch (e) {
    if (isAuthError(e)) { await dropSession(); return; }
    // رسالة عامة فقط: لا نكشف تفاصيل داخلية للمستخدم
    content.append(h('div', { class: 'card err', text: t('common.error') }));
  }
}

// جلسة غير صالحة (مستخدم محذوف/رمز منتهٍ): نمسحها محلياً ونعرض الدخول، ولا نُبقي بيانات الحساب السابق
async function dropSession() {
  if (!api) return;
  await api.auth.signOutLocal();
  api.state.session = null; api.state.settings = null;
  lsSet('last_uid', null); await api.clearCache();
  go('/login'); renderRoute();
}

let pendingMfa = false; // كلمة المرور صحيحة لكن الرمز لم يُدخل بعد

function showMfa() {
  clear(app);
  renderMfa(app, {
    onVerify: async (code) => { await api.auth.mfaVerify(code); pendingMfa = false; await afterLogin(); go('/'); renderRoute(); },
    onCancel: async () => { pendingMfa = false; await api.auth.signOutLocal(); api.state.session = null; showLogin(); },
  });
  showApp();
}

function showLogin() {
  if (pendingMfa) return showMfa();
  clear(app);
  renderLogin(app, {
    configured: IS_CONFIGURED,
    onSubmit: async (email, pass) => {
      await api.auth.signIn(email, pass);
      try { await afterLogin(); }
      catch (e) { if (e?.message === 'mfa_required') { pendingMfa = true; showLogin(); return; } throw e; }
      go('/');
    },
  });
  showApp();
}

async function afterLogin() {
  let session = await api.auth.getSession().catch(() => null);
  // بدون إنترنت قد يتعذّر تجديد الجلسة: نسمح بالعمل من البيانات المحفوظة على هذا الجهاز فقط
  if (!session && !navigator.onLine && lsGet('last_uid')) session = { user: { id: lsGet('last_uid') }, offline: true };
  api.state.session = session;
  if (!session) return;
  // MFA مفعّل والجلسة بكلمة المرور فقط: لا ندخل التطبيق قبل إدخال الرمز
  if (!session.offline && navigator.onLine && await api.auth.mfaNeeded().catch(() => false)) { api.state.session = null; throw new Error('mfa_required'); }
  if (!session.offline && (await api.auth.verifyUser()) === 'invalid') { await dropSession(); return; }
  // حساب مختلف عن آخر حساب على هذا الجهاز: لا نعرض كاش الحساب السابق
  if (lsGet('last_uid') && lsGet('last_uid') !== session.user.id) await api.clearCache();
  lsSet('last_uid', session.user.id);
  const s = await api.loadSettings();
  api.applySettingsToUI(s);
  if (s.locale && s.locale !== document.documentElement.lang) await setLocale(s.locale);
  api.startSync();
}

async function onBackOnline() {
  if (!api?.state.session?.offline) return;
  const real = await api.auth.getSession().catch(() => null);
  if (real) { api.state.session = real; api.sync.syncNow().then(() => api.warm.warmCache()); }
  else { toast(t('sync.loginAgain'), 'error', 6000); api.auth.signOut(); }
}

async function start() {
  await setLocale(savedLocale());
  if (!IS_CONFIGURED) { location.hash = '#/login'; return renderRoute(); }

  const [auth, state, sync, status, cache, warm] = await Promise.all([
    import('./auth.js'), import('./state.js'), import('./offline/sync.js'), import('./ui/syncstatus.js'), import('./offline/cache.js'), import('./offline/warm.js'),
  ]);
  let syncStarted = false;
  api = {
    auth, state: state.state, loadSettings: state.loadSettings, applySettingsToUI: state.applySettingsToUI,
    sync, warm, mountStatus: status.mountStatus, clearCache: cache.clearCache,
    startSync: () => { if (!syncStarted) { syncStarted = true; sync.startAutoSync(); } warm.warmCache(); },
  };
  try { await afterLogin(); } catch (e) { if (e?.message === 'mfa_required') { pendingMfa = true; } else if (isAuthError(e)) await dropSession(); else toast(t('common.error'), 'error'); }

  auth.onAuthChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      api.state.session = null; api.state.settings = null;
      lsSet('last_uid', null); cache.clearCache(); // الفواتير المعلّقة تبقى في الطابور وتُرسل بعد الدخول التالي
      go('/login'); renderRoute();
    } else if (session) api.state.session = session;
  });
  window.addEventListener('app:rerender', renderRoute);
  window.addEventListener('online', onBackOnline);
  window.addEventListener('app:synced', (e) => toast(`${t('sync.done')}: ${e.detail}`));
  await renderRoute();
}

window.addEventListener('hashchange', renderRoute);

start().catch(() => { boot.hidden = true; app.hidden = false; app.textContent = t('common.error'); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
