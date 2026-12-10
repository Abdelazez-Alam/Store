import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { toast } from './toast.js';
import { confirmModal } from './modal.js';
import { purgeHistory } from '../db/history.js';

// بطاقة «مسح السجلات (خطر)»: تُستخدم في صفحة الإدارة.
export function purgeCard() {
  const purgeErr = h('div', { class: 'err', role: 'alert' });
  const purgeProgress = h('div', { class: 'muted small', role: 'status' });
  const chk = (key) => { const el = h('input', { type: 'checkbox', id: `pg-${key}` }); return el; };
  const cb = { sales: chk('sales'), purchases: chk('purchases'), stock: chk('stock'), zero: chk('zero') };
  const purgeWord = h('input', { class: 'input', autocomplete: 'off', placeholder: t('bak.purgeWord'), 'aria-label': t('bak.purgeWord') });
  const purgeBtn = h('button', { class: 'btn danger', type: 'button', text: t('bak.purgeBtn'), disabled: true });
  const syncPurge = () => {
    cb.zero.disabled = !cb.stock.checked; if (!cb.stock.checked) cb.zero.checked = false;
    purgeBtn.disabled = !((cb.sales.checked || cb.purchases.checked || cb.stock.checked) && purgeWord.value.trim() === t('bak.purgeWord'));
  };
  Object.values(cb).forEach((el) => el.addEventListener('change', syncPurge)); purgeWord.addEventListener('input', syncPurge); syncPurge();
  const opt = (key, label, hint) => h('label', { class: 'check', for: `pg-${key}`, style: 'display:flex;gap:8px;align-items:flex-start;margin:8px 0' },
    cb[key], h('span', {}, h('strong', { text: label }), h('div', { class: 'muted small', text: hint })));
  purgeBtn.addEventListener('click', async () => {
    purgeErr.textContent = '';
    const sel = { sales: cb.sales.checked, purchases: cb.purchases.checked, stock: cb.stock.checked, zero: cb.zero.checked };
    const names = [sel.sales && t('bak.p.sales'), sel.purchases && t('bak.p.purchases'), sel.stock && t('bak.p.stock'), sel.zero && t('bak.p.zero')].filter(Boolean).join('، ');
    if (!await confirmModal(`${t('bak.purgeConfirm')}\n${names}`, t('bak.purgeBtn'), t('common.cancel'))) return;
    purgeBtn.disabled = true;
    try {
      const r = await purgeHistory(sel, { onStep: (s) => { purgeProgress.textContent = t(`bak.pstep.${s}`); } });
      purgeProgress.textContent = `${t('bak.purged')} (${t('bak.p.inv')}: ${r?.invoices ?? 0} · ${t('bak.p.mov')}: ${r?.movements ?? 0})`;
      toast(t('bak.purged')); setTimeout(() => { location.hash = '#/'; location.reload(); }, 1500);
    } catch (e) {
      purgeProgress.textContent = '';
      const k = String(e?.code ?? e?.message ?? '');
      purgeErr.textContent = ['offline', 'pending_queue'].includes(k) ? t(`bak.err.${k}`) : t('bak.err.generic');
      syncPurge();
    }
  });
  return h('div', { class: 'card danger-zone', style: 'border:1px solid var(--danger, #c0392b)' },
    h('h2', { text: t('bak.purgeTitle') }), h('p', { class: 'muted small', text: t('bak.purgeDesc') }),
    opt('sales', t('bak.p.sales'), t('bak.pd.sales')), opt('purchases', t('bak.p.purchases'), t('bak.pd.purchases')),
    opt('stock', t('bak.p.stock'), t('bak.pd.stock')), opt('zero', t('bak.p.zero'), t('bak.pd.zero')),
    purgeErr, h('div', { class: 'field' }, h('label', { text: `${t('bak.typeConfirm')}: ${t('bak.purgeWord')}` }), purgeWord), purgeBtn, purgeProgress);
}
