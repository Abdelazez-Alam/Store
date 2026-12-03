import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { confirmModal } from '../ui/modal.js';
import { money } from '../utils/format.js';
import { cleanText, toNumber } from '../utils/validate.js';
import { ymd, rangeFor } from '../utils/dates.js';
import { listExpenses, addExpense, deleteExpense } from '../db/expenses.js';
import { isNetworkError } from '../offline/net.js';

export async function render(root) {
  const cur = state.settings.currency;
  let period = 'month';
  let rows = [];
  const list = h('div', { class: 'grid' });
  const total = h('strong');
  const chips = h('div', { class: 'chips' });
  const err = h('div', { class: 'err', role: 'alert' });

  const date = h('input', { class: 'input', type: 'date', value: ymd(new Date()), max: ymd(new Date()) });
  const category = h('input', { class: 'input', maxLength: 80, list: 'exp-cats', placeholder: t('exp.categoryPh') });
  const cats = h('datalist', { id: 'exp-cats' });
  const amount = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any' });
  const note = h('input', { class: 'input', maxLength: 500 });
  const btn = h('button', { class: 'btn primary', type: 'button', text: t('common.add') });

  const errMsg = (e) => (isNetworkError(e) ? t('err.offline') : t('common.error'));

  function draw() {
    total.textContent = money(rows.reduce((a, r) => a + Number(r.amount), 0), cur);
    cats.replaceChildren(...[...new Set(rows.map((r) => r.category))].map((c) => h('option', { value: c })));
    list.replaceChildren(...(rows.length ? rows.map((r) => h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('strong', { text: r.category }), h('strong', { text: money(r.amount, cur) })),
      h('div', { class: 'row between' }, h('span', { class: 'muted small', text: [r.expense_date, r.note].filter(Boolean).join(' · ') }),
        h('button', { class: 'btn sm danger', type: 'button', text: t('common.remove'), onclick: async () => {
          if (!await confirmModal(t('exp.confirmDelete'), t('common.remove'), t('common.cancel'))) return;
          try { await deleteExpense(r.id); await load(); } catch (e) { toast(errMsg(e), 'error'); }
        } }))) ) : [h('div', { class: 'card empty', text: t('exp.empty') })]));
  }

  async function load() {
    const { from, to } = rangeFor(period);
    try { rows = await listExpenses(from, to); draw(); } catch (e) { toast(errMsg(e), 'error'); }
  }
  const drawChips = () => chips.replaceChildren(...['today', '7d', 'month', 'year'].map((p) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(p === period), text: t(`dash.p.${p}`),
    onclick: () => { period = p; drawChips(); load(); } })));

  btn.addEventListener('click', async () => {
    err.textContent = '';
    const a = toNumber(amount.value, { min: 0.01, max: 1e9 }); const c = cleanText(category.value, 80);
    if (a == null || !c || !date.value) { err.textContent = t('set.invalid'); return; }
    btn.disabled = true;
    try {
      await addExpense({ expense_date: date.value, category: c, amount: a, note: cleanText(note.value, 500) || null });
      amount.value = ''; note.value = ''; toast(t('common.saved')); await load();
    } catch (e) { err.textContent = errMsg(e); } finally { btn.disabled = false; }
  });

  const field = (label, ctl) => h('div', { class: 'field' }, h('label', { text: label }), ctl);
  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.expenses') }),
    h('div', { class: 'card' },
      h('div', { class: 'grid cols-2' }, field(t('exp.date'), date), field(t('exp.category'), category), field(t('exp.amount'), amount), field(t('prod.notes'), note)),
      cats, err, btn),
    chips,
    h('div', { class: 'row between', style: 'margin:12px 0' }, h('span', { text: t('exp.total') }), total),
    list));
  drawChips();
  await load();
}
