import { h, clear } from '../utils/dom.js';
import { t } from '../i18n.js';

// خطوة إدخال رمز التحقق بعد كلمة المرور. onVerify(code) => Promise ؛ onCancel() => Promise
export function renderMfa(root, { onVerify, onCancel }) {
  clear(root);
  const err = h('div', { class: 'err', role: 'alert' });
  const code = h('input', { class: 'input', id: 'mfa-code', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'one-time-code', maxLength: 6, dir: 'ltr', required: true, 'aria-label': t('mfa.code') });
  const btn = h('button', { class: 'btn primary', type: 'submit', text: t('mfa.verify') });
  const cancel = h('button', { class: 'btn', type: 'button', text: t('mfa.cancel') });
  let fails = 0;
  cancel.addEventListener('click', () => onCancel());
  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = code.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(v)) { err.textContent = t('mfa.invalid'); return; }
    btn.disabled = true;
    try { await onVerify(v); }
    catch (ex) {
      code.value = '';
      if (ex?.message === 'network') err.textContent = t('err.offline');
      else { fails += 1; err.textContent = t('mfa.invalid'); if (fails >= 5) { await onCancel(); return; } }
      btn.disabled = false; code.focus();
    }
  } },
  h('div', { class: 'field' }, h('label', { for: 'mfa-code', text: t('mfa.enter') }), code), err, btn, cancel);
  root.append(h('div', { class: 'login-wrap' }, h('div', { class: 'card login page-enter' },
    h('div', { class: 'brand' }, h('img', { src: 'assets/icons/icon.svg', alt: '' }), h('span', { text: t('app.name') })),
    h('p', { class: 'sub', text: t('mfa.sub') }), form)));
  code.focus();
}
