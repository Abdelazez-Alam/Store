import { supabase } from '../supabase.js';
import { t } from '../i18n.js';
import { fetchAll } from './paged.js';
import { listProducts, listCategories } from './products.js';
import { listParties } from './parties.js';
import { dailySummary } from './reports.js';
import { dayStartISO, dayEndISO } from '../utils/dates.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const dt = (s) => new Date(s).toLocaleString('sv-SE');
const sum = (rows, k) => r2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0));
const SIGN = { sale: 1, sale_return: -1, purchase: 1, purchase_return: -1 };

async function invoicesIn(types, from, to) {
  return fetchAll((a, b) => supabase.from('invoices').select('*').in('type', types)
    .gte('invoice_date', dayStartISO(from)).lte('invoice_date', dayEndISO(to)).order('invoice_date').order('id').range(a, b));
}
async function itemsOf(invoices) {
  const out = [];
  for (let i = 0; i < invoices.length; i += 100) {
    const ids = invoices.slice(i, i + 100).map((x) => x.id);
    out.push(...await fetchAll((a, b) => supabase.from('invoice_items').select('*').in('invoice_id', ids).order('id').range(a, b)));
  }
  return out;
}
const partyName = (map, id) => (id ? (map.get(id) ?? '') : '');

// ---- المبيعات / المشتريات (فواتير + بنود، المرتجعات بإشارة سالبة) ----
async function tradeReport(kind, from, to) {
  const types = kind === 'sales' ? ['sale', 'sale_return'] : ['purchase', 'purchase_return'];
  const [invs, parties] = await Promise.all([invoicesIn(types, from, to), listParties()]);
  const items = await itemsOf(invs);
  const pm = new Map(parties.map((p) => [p.id, p.name])); const byId = new Map(invs.map((i) => [i.id, i]));
  const withProfit = kind === 'sales';
  const head = [t('rep.c.number'), t('rep.c.date'), t('rep.c.type'), t('rep.c.party'), t('rep.c.status'), t('rep.c.method'),
    t('rep.c.subtotal'), t('rep.c.discount'), t('rep.c.tax'), t('rep.c.total'), t('rep.c.paid'), ...(withProfit ? [t('rep.c.profit')] : [])];
  const rows = invs.map((i) => { const s = SIGN[i.type];
    return [i.number, dt(i.invoice_date), t(`inv.type.${i.type}`), partyName(pm, i.party_id), t(`inv.status.${i.status}`), t(`pay.${i.payment_method}`),
      r2(s * i.subtotal), r2(s * i.discount), r2(s * i.tax_amount), r2(s * i.total), r2(s * i.paid_amount), ...(withProfit ? [r2(i.profit)] : [])]; });
  const total = ['', '', '', '', '', t('rep.total'), ...[6, 7, 8, 9, 10, ...(withProfit ? [11] : [])].map((c) => sum(rows.map((r) => ({ v: r[c] })), 'v'))];
  const ihead = [t('rep.c.number'), t('rep.c.date'), t('rep.c.product'), t('rep.c.unit'), t('rep.c.qty'), t('rep.c.price'), t('rep.c.cost'), t('rep.c.lineNet'), ...(withProfit ? [t('rep.c.profit')] : [])];
  const irows = items.map((it) => { const inv = byId.get(it.invoice_id); const s = SIGN[inv.type];
    return [inv.number, dt(inv.invoice_date), it.product_name, it.unit, s * Number(it.qty), Number(it.unit_price), Number(it.unit_cost), r2(s * it.line_net), ...(withProfit ? [r2(it.line_profit)] : [])]; });
  return { sheets: [{ name: t(kind === 'sales' ? 'rep.sales' : 'rep.purchases'), rows: [head, ...rows, total] },
    { name: t('rep.items'), rows: [ihead, ...irows] }], count: rows.length };
}
export const salesReport = (f, to) => tradeReport('sales', f, to);
export const purchasesReport = (f, to) => tradeReport('purchases', f, to);

// ---- الأرباح: يومي + حسب المنتج ----
export async function profitReport(from, to) {
  const [days, exps, invs] = await Promise.all([dailySummary(from, to), fetchAll((a, b) => supabase.from('expenses').select('*')
    .gte('expense_date', from).lte('expense_date', to).order('id').range(a, b)), invoicesIn(['sale', 'sale_return'], from, to)]);
  const items = await itemsOf(invs); const byId = new Map(invs.map((i) => [i.id, i]));
  const expBy = new Map(); for (const e of exps) expBy.set(e.expense_date, (expBy.get(e.expense_date) ?? 0) + Number(e.amount));
  const all = [...new Set([...days.map((d) => d.day), ...expBy.keys()])].sort();
  const dm = new Map(days.map((d) => [d.day, d]));
  const rows = all.map((d) => { const x = dm.get(d) ?? { sales: 0, purchases: 0, profit: 0 }; const e = expBy.get(d) ?? 0;
    return [d, r2(x.sales), r2(x.purchases), r2(x.profit), r2(e), r2(x.profit - e), x.sales > 0 ? r2((x.profit / x.sales) * 100) : 0]; });
  const S = (c) => r2(rows.reduce((a, r) => a + r[c], 0));
  const totals = [t('rep.total'), S(1), S(2), S(3), S(4), S(5), S(1) > 0 ? r2((S(3) / S(1)) * 100) : 0];
  const head = [t('rep.c.date'), t('rep.c.netSales'), t('rep.c.netPurchases'), t('rep.c.grossProfit'), t('rep.c.expenses'), t('rep.c.netProfit'), t('rep.c.margin')];
  const prod = new Map();
  for (const it of items) { const s = SIGN[byId.get(it.invoice_id).type];
    const e = prod.get(it.product_id) ?? { name: it.product_name, qty: 0, rev: 0, profit: 0 };
    e.qty += s * Number(it.qty); e.rev += s * Number(it.line_net); e.profit += Number(it.line_profit); prod.set(it.product_id, e); }
  const prows = [...prod.values()].sort((a, b) => b.profit - a.profit)
    .map((e) => [e.name, e.qty, r2(e.rev), r2(e.profit), e.rev > 0 ? r2((e.profit / e.rev) * 100) : 0]);
  return { sheets: [{ name: t('rep.profit'), rows: [head, ...rows, totals] },
    { name: t('rep.byProduct'), rows: [[t('rep.c.product'), t('rep.c.qty'), t('rep.c.netSales'), t('rep.c.grossProfit'), t('rep.c.margin')], ...prows] }], count: rows.length };
}

// ---- المخزون (لقطة الآن؛ لا تتأثر بالفترة) ----
export async function inventoryReport(lowDefault = 5) {
  const [prods, cats] = await Promise.all([listProducts(), listCategories()]);
  const cm = new Map(cats.map((c) => [c.id, c.name]));
  const head = [t('rep.c.product'), t('rep.c.sku'), t('rep.c.barcode'), t('rep.c.category'), t('rep.c.unit'), t('rep.c.qty'), t('rep.c.avgCost'),
    t('rep.c.price'), t('rep.c.costValue'), t('rep.c.retailValue'), t('rep.c.expectedProfit'), t('rep.c.low')];
  const rows = prods.filter((p) => p.is_active).map((p) => { const q = p.track_stock ? Number(p.stock_qty) : 0;
    return [p.name, p.sku ?? '', p.barcode ?? '', cm.get(p.category_id) ?? '', p.unit, p.track_stock ? q : '', Number(p.avg_cost), Number(p.sale_price),
      r2(q * p.avg_cost), r2(q * p.sale_price), r2(q * (p.sale_price - p.avg_cost)),
      p.track_stock && q <= Number(p.min_stock ?? lowDefault) ? t('common.yes') : '']; });
  const S = (c) => r2(rows.reduce((a, r) => a + (Number(r[c]) || 0), 0));
  return { sheets: [{ name: t('rep.inventory'), rows: [head, ...rows, ['', '', '', '', t('rep.total'), '', '', '', S(8), S(9), S(10), '']] }], count: rows.length };
}
