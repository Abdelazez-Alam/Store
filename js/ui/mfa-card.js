import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { toast } from './toast.js';
import { confirmModal } from './modal.js';
import { mfaStatus, mfaEnroll, mfaConfirm, mfaDisable } from '../auth.js';

// بطاقة «التحقق بخطوتين» في صفحة الإدارة
export function mfaCard() {
  const box = h('div', { class: 'card' });
  const msg = (k) => (k === 'network' ? t('err.offline') : t('mfa.invalid'));

  async function draw() {
    box.replaceChildren(h('h2', { text: t('mfa.title') }), h('div', { class: 'muted small', role: 'status', text: t('common.loading') }));
    try {
      const s = await mfaStatus();
      if (s.factors.length) return drawEnabled(s.factors[0], s.current === 'aal2');
      drawDisabled();
    } catch { box.replaceChildren(h('h2', { text: t('mfa.title') }), h('div', { class: 'err', text: navigator.onLine ? t('common.error') : t('err.offline') })); }
  }
  function drawEnabled(factor, aal2) {
    const off = h('button', { class: 'btn danger', type: 'button', text: t('mfa.disable'), disabled: !aal2 });
    off.addEventListener('click', async () => {
      if (!await confirmModal(t('mfa.disableConfirm'), t('mfa.disable'), t('common.cancel'))) return;
      off.disabled = true;
      try { await mfaDisable(factor.id); toast(t('mfa.disabled')); await draw(); } catch (e) { toast(msg(e.message), 'error'); off.disabled = false; }
    });
    box.replaceChildren(h('h2', { text: t('mfa.title') }), h('div', { class: 'pos', text: `✓ ${t('mfa.on')}` }),
      h('p', { class: 'muted small', text: t('mfa.onHint') }), off);
  }
  function drawDisabled() {
    const start = h('button', { class: 'btn primary', type: 'button', text: t('mfa.enable') });
    start.addEventListener('click', async () => {
      start.disabled = true;
      try { drawEnroll(await mfaEnroll()); } catch (e) { toast(msg(e.message), 'error'); start.disabled = false; }
    });
    box.replaceChildren(h('h2', { text: t('mfa.title') }), h('p', { class: 'muted small', text: t('mfa.offHint') }), start);
  }
  function drawEnroll({ id, qr, secret }) {
    const err = h('div', { class: 'err', role: 'alert' });
    const code = h('input', { class: 'input', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'one-time-code', maxLength: 6, dir: 'ltr', 'aria-label': t('mfa.code') });
    const ok = h('button', { class: 'btn primary', type: 'button', text: t('mfa.confirm') });
    ok.addEventListener('click', async () => {
      err.textContent = ''; ok.disabled = true;
      try { await mfaConfirm(id, code.value.replace(/\s/g, '')); toast(t('mfa.enabled')); await draw(); }
      catch (e) { err.textContent = msg(e.message); ok.disabled = false; }
    });
    box.replaceChildren(h('h2', { text: t('mfa.title') }),
      h('ol', { class: 'small', style: 'padding-inline-start:18px' }, [t('mfa.s1'), t('mfa.s2'), t('mfa.s3')].map((x) => h('li', { text: x }))),
      h('img', { src: qr, alt: t('mfa.qrAlt'), width: 200, height: 200, style: 'background:#fff;padding:8px;border-radius:8px;display:block;margin:8px 0' }),
      h('div', { class: 'small muted', text: t('mfa.manual') }), h('code', { dir: 'ltr', style: 'word-break:break-all;display:block;margin:4px 0 10px', text: secret }),
      h('div', { class: 'field' }, h('label', { text: t('mfa.enter') }), code), err, h('div', { class: 'row' }, ok,
        h('button', { class: 'btn', type: 'button', text: t('common.cancel'), onclick: () => draw() })));
  }
  draw();
  return box;
}
