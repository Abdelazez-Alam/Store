import { h, clear } from '../utils/dom.js';
import { t } from '../i18n.js';

// onSubmit(email, password) => Promise ; configured=false يعرض تنبيه إعداد Supabase
export function renderLogin(root, { configured, onSubmit }) {
  clear(root);
  const err = h('div', { class: 'err', role: 'alert' });
  const email = h('input', { class: 'input', id: 'email', type: 'email', autocomplete: 'username', required: true, maxLength: 254, dir: 'ltr' });
  const pass = h('input', { class: 'input', id: 'password', type: 'password', autocomplete: 'current-password', required: true, maxLength: 200, dir: 'ltr' });
  const btn = h('button', { class: 'btn primary', type: 'submit', text: t('auth.login'), disabled: !configured });

  // قفل مؤقت بعد 5 محاولات فاشلة (طبقة إضافية فوق حدود Supabase): 30ث ثم يتضاعف حتى 10 دقائق
  let fails = 0; let lockUntil = 0; let tick = null;
  try { const st = JSON.parse(sessionStorage.getItem('login_lock') || '{}'); fails = st.fails || 0; lockUntil = st.until || 0; } catch { /* ignore */ }
  const saveLock = () => { try { sessionStorage.setItem('login_lock', JSON.stringify({ fails, until: lockUntil })); } catch { /* ignore */ } };
  const showLock = () => {
    const left = Math.ceil((lockUntil - Date.now()) / 1000);
    if (left > 0) { btn.disabled = true; err.textContent = `${t('auth.locked')} ${left}s`; return true; }
    clearInterval(tick); tick = null; btn.disabled = !configured; return false;
  };
  if (Date.now() < lockUntil) { showLock(); tick = setInterval(() => { if (!showLock()) err.textContent = ''; }, 1000); }

  const form = h('form', {
    novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (Date.now() < lockUntil) { showLock(); return; }
      if (!email.value.trim() || !pass.value) { err.textContent = t('auth.failed'); return; }
      btn.disabled = true;
      try { await onSubmit(email.value.trim(), pass.value); fails = 0; saveLock(); }
      catch (ex) {
        pass.value = '';
        if (ex?.message === 'email_not_confirmed') { err.textContent = t('auth.notConfirmed'); btn.disabled = !configured; return; }
        if (ex?.message === 'bad_config') { err.textContent = t('auth.badConfig'); btn.disabled = !configured; return; }
        if (ex?.message === 'network') { err.textContent = t('err.offline'); btn.disabled = !configured; return; }
        err.textContent = t('auth.failed'); fails += 1;
        if (fails >= 5) {
          lockUntil = Date.now() + Math.min(600, 30 * 2 ** (fails - 5)) * 1000; saveLock(); showLock();
          clearInterval(tick); tick = setInterval(() => { if (!showLock()) err.textContent = ''; }, 1000); return;
        }
        saveLock();
      }
      btn.disabled = !configured;
    },
  },
    h('div', { class: 'field' }, h('label', { for: 'email', text: t('auth.email') }), email),
    h('div', { class: 'field' }, h('label', { for: 'password', text: t('auth.password') }), pass),
    err, btn,
  );

  root.append(h('div', { class: 'login-wrap' },
    h('div', { class: 'card login page-enter' },
      h('div', { class: 'brand' }, h('img', { src: 'assets/icons/icon.svg', alt: '' }), h('span', { text: t('app.name') })),
      h('p', { class: 'sub', text: t('auth.sub') }),
      configured ? null : h('div', { class: 'setup-note', text: t('auth.notConfigured') }),
      form,
    ),
  ));
}
