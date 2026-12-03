import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { rangeFor, ymd } from '../utils/dates.js';
import { downloadCSV, downloadBlob } from '../utils/csv.js';
import { xlsxBlob } from '../utils/xlsx.js';
import { getLocale } from '../i18n.js';
import { salesReport, purchasesReport, profitReport, inventoryReport } from '../db/exports.js';
import { isNetworkError } from '../offline/net.js';

const KINDS = [
  { key: 'sales', ico: '🧾', build: (f, to) => salesReport(f, to), period: true },
  { key: 'purchases', ico: '📥', build: (f, to) => purchasesReport(f, to), period: true },
  { key: 'profit', ico: '📈', build: (f, to) => profitReport(f, to), period: true },
  { key: 'inventory', ico: '📦', build: () => inventoryReport(state.settings.low_stock_threshold), period: false },
];

export async function render(root) {
  let period = 'month';
  let { from, to } = rangeFor(period);
  const chips = h('div', { class: 'chips scroll-x' });
  const fromIn = h('input', { class: 'input', type: 'date', value: from, 'aria-label': t('rep.from') });
  const toIn = h('input', { class: 'input', type: 'date', value: to, 'aria-label': t('rep.to') });
  const err = h('div', { class: 'err', role: 'alert' });
  const busy = new Set();

  const drawChips = () => chips.replaceChildren(...['today', '7d', '30d', 'month', 'year'].map((p) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(p === period), text: t(`dash.p.${p}`),
    onclick: () => { period = p; ({ from, to } = rangeFor(p)); fromIn.value = from; toIn.value = to; drawChips(); } })));
  const onDate = () => { from = fromIn.value; to = toIn.value; period = ''; drawChips(); };
  fromIn.addEventListener('change', onDate); toIn.addEventListener('change', onDate);

  async function run(kind, fmt, btn) {
    err.textContent = '';
    if (kind.period && (!from || !to || from > to)) { err.textContent = t('rep.badRange'); return; }
    if (busy.has(kind.key)) return;
    busy.add(kind.key); btn.disabled = true; btn.classList.add('loading');
    try {
      const rep = await kind.build(from, to);
      if (!rep.count) { toast(t('rep.empty'), 'error'); return; }
      const stamp = kind.period ? `${from}_${to}` : ymd(new Date());
      const name = `${kind.key}-${stamp}`;
      if (fmt === 'xlsx') downloadBlob(xlsxBlob(rep.sheets, { rtl: getLocale() === 'ar' }), `${name}.xlsx`);
      else downloadCSV(rep.sheets[0].rows, `${name}.csv`);
      toast(`${t('rep.done')} (${rep.count})`);
    } catch (e) { err.textContent = isNetworkError(e) || !navigator.onLine ? t('err.offline') : t('common.error'); }
    finally { busy.delete(kind.key); btn.disabled = false; btn.classList.remove('loading'); }
  }

  const cards = KINDS.map((k) => {
    const csv = h('button', { class: 'btn', type: 'button', text: 'CSV' });
    const xl = h('button', { class: 'btn primary', type: 'button', text: 'Excel' });
    csv.addEventListener('click', () => run(k, 'csv', csv)); xl.addEventListener('click', () => run(k, 'xlsx', xl));
    return h('div', { class: 'card report-card' },
      h('div', { class: 'row between' }, h('h2', {}, h('span', { 'aria-hidden': 'true', text: `${k.ico} ` }), t(`rep.${k.key}`))),
      h('p', { class: 'muted small', text: t(`rep.${k.key}.desc`) }),
      h('div', { class: 'row' }, xl, csv));
  });

  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.reports') }),
    h('div', { class: 'card' },
      h('h2', { text: t('rep.period') }), chips,
      h('div', { class: 'grid cols-2', style: 'margin-top:12px' },
        h('div', { class: 'field' }, h('label', { text: t('rep.from') }), fromIn),
        h('div', { class: 'field' }, h('label', { text: t('rep.to') }), toIn)),
      h('p', { class: 'muted small', text: t('rep.note') }), err),
    h('div', { class: 'grid cols-2' }, cards)));
  drawChips();
}
