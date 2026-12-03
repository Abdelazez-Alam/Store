import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { money, num, pct, compact } from '../utils/format.js';
import { rangeFor, eachDay } from '../utils/dates.js';
import { dailySummary, expensesTotal } from '../db/reports.js';
import { listProducts } from '../db/products.js';
import { drawChart } from '../ui/chart.js';
import { onLeave } from '../router.js';

const PERIODS = ['today', '7d', '30d', 'month', 'year'];
const getPeriod = () => { try { return localStorage.getItem('dash_period') || '30d'; } catch { return '30d'; } };
const setPeriod = (v) => { try { localStorage.setItem('dash_period', v); } catch { /* ignore */ } };

// تجميع النقاط: يومياً، أو شهرياً إذا تجاوزت الفترة 92 يوماً
function buildPoints(rows, from, to) {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const days = eachDay(from, to);
  const fmtDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
  if (days.length <= 92) {
    return days.map((d) => { const r = byDay.get(d); return { label: fmtDay(d), fullLabel: d, sales: r?.sales ?? 0, profit: r?.profit ?? 0, purchases: r?.purchases ?? 0 }; });
  }
  const months = new Map();
  for (const d of days) {
    const k = d.slice(0, 7); const r = byDay.get(d);
    const e = months.get(k) ?? { label: k, fullLabel: k, sales: 0, profit: 0, purchases: 0 };
    if (r) { e.sales += r.sales; e.profit += r.profit; e.purchases += r.purchases; }
    months.set(k, e);
  }
  return [...months.values()];
}

export async function render(root) {
  const s = state.settings; const cur = s.currency;
  let period = getPeriod();
  const chips = h('div', { class: 'chips scroll-x' });
  const kpis = h('div', { class: 'grid kpis' });
  const chartBox = h('div', { class: 'chart-box' });
  const legend = h('div', { class: 'legend' },
    h('span', {}, h('i', { class: 'lg-bar' }), t('dash.sales')), h('span', {}, h('i', { class: 'lg-line' }), t('dash.profit')));
  const lowBox = h('div');
  const err = h('div', { class: 'card err', hidden: true, text: t('common.error') });

  const drawChips = () => chips.replaceChildren(...PERIODS.map((p) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(p === period), text: t(`dash.p.${p}`),
    onclick: () => { period = p; setPeriod(p); drawChips(); load(); } })));

  const kpi = (label, value, cls = '', hint = '') => h('div', { class: 'card kpi' },
    h('div', { class: 'label', text: label }), h('div', { class: `value ${cls}`, text: value }), hint ? h('div', { class: 'hint', text: hint }) : null);

  let lastPoints = []; let lastFrom = '';
  const paintChart = () => {
    if (!lastPoints.length) return;
    drawChart(chartBox, lastPoints, {
      fmt: (v) => money(v, cur), compact,
      names: { sales: t('dash.sales'), profit: t('dash.profit'), purchases: t('dash.purchases') } });
  };

  async function load() {
    const { from, to } = rangeFor(period);
    err.hidden = true;
    try {
      const [rows, exp, products] = await Promise.all([dailySummary(from, to), expensesTotal(from, to), listProducts()]);
      const sales = rows.reduce((a, r) => a + r.sales, 0);
      const purchases = rows.reduce((a, r) => a + r.purchases, 0);
      const gross = rows.reduce((a, r) => a + r.profit, 0);
      const net = gross - exp;
      const margin = sales > 0 ? (gross / sales) * 100 : 0;
      const stocked = products.filter((p) => p.is_active && p.track_stock);
      const costVal = stocked.reduce((a, p) => a + Number(p.stock_qty) * Number(p.avg_cost), 0);
      const retailVal = stocked.reduce((a, p) => a + Number(p.stock_qty) * Number(p.sale_price), 0);
      const low = stocked.filter((p) => Number(p.stock_qty) <= Number(p.min_stock ?? s.low_stock_threshold));

      kpis.replaceChildren(
        kpi(t('dash.sales'), money(sales, cur), '', `${num(rows.reduce((a, r) => a + r.count, 0), 0)} ${t('dash.invoices')}`),
        kpi(t('dash.purchases'), money(purchases, cur)),
        kpi(t('dash.gross'), money(gross, cur), gross < 0 ? 'neg' : 'pos'),
        kpi(t('dash.expenses'), money(exp, cur)),
        kpi(t('dash.net'), money(net, cur), net < 0 ? 'neg' : 'pos'),
        kpi(t('dash.margin'), pct(margin)),
        kpi(t('dash.stockValue'), money(costVal, cur), '', `${t('dash.retail')}: ${money(retailVal, cur)}`),
        kpi(t('dash.lowStock'), num(low.length, 0), low.length ? 'neg' : ''));

      lastPoints = buildPoints(rows, from, to); lastFrom = from;
      paintChart();

      lowBox.replaceChildren(low.length ? h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('h2', { text: t('dash.lowTitle') }), h('a', { href: '#/products', class: 'btn sm', text: t('nav.products') })),
        ...low.slice(0, 8).map((p) => h('div', { class: 'trow lowrow' }, h('span', { text: p.name }),
          h('strong', { class: 'neg', text: `${num(p.stock_qty)} ${p.unit}` })))) : h('div'));
    } catch { err.hidden = false; }
  }

  let rt = null;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(paintChart, 150); };
  window.addEventListener('resize', onResize);
  onLeave(() => window.removeEventListener('resize', onResize));

  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: s.business_name }),
      h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: '#/pos', text: `🛒 ${t('nav.pos')}` }),
        h('a', { class: 'btn', href: '#/sales/new', text: t('inv.newSale') }))),
    chips, err, kpis,
    h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h2', { text: t('dash.trend') }), legend), chartBox),
    lowBox));
  drawChips();
  await load();
}
