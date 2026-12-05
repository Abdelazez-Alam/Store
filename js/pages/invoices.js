import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { openModal, confirmModal } from '../ui/modal.js';
import { money, num } from '../utils/format.js';
import { toNumber } from '../utils/validate.js';
import { computeTotals, r2 } from '../utils/calc.js';
import { listParties } from '../db/parties.js';
import { listQueue } from '../offline/queue.js';
import { onStatus } from '../offline/sync.js';
import { openCenter } from '../ui/syncstatus.js';
import { onLeave } from '../router.js';
import { deleteInvoice } from '../db/history.js';
import { listInvoices, getInvoiceItems, returnedQtyByProduct, submitInvoice, errorKey, errorDetail } from '../db/invoices.js';

const fmtDate = (iso) => new Date(iso).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export async function render(root, ctx) {
  const isSale = ctx.kind === 'sale';
  const cur = state.settings.currency;
  const types = isSale ? ['sale', 'sale_return'] : ['purchase', 'purchase_return'];
  const [invoices, parties] = await Promise.all([listInvoices(types), listParties()]);
  const partyName = (id) => parties.find((p) => p.id === id)?.name;
  let current = invoices;
  let queued = [];
  const loadQueued = async () => { queued = (await listQueue()).filter((i) => types.includes(i.payload.type)); };
  await loadQueued();

  // ---------- بحث وتصفية متقدمة (تُنفَّذ في الخادم) ----------
  const inp = (type, attrs = {}) => h('input', { class: 'input', type, ...attrs });
  const ui = {
    number: inp('search', { maxLength: 40, placeholder: t('inv.f.number') }),
    party: h('select', { class: 'input' }, h('option', { value: '', text: t('inv.f.anyParty') }),
      ...parties.filter((p) => (isSale ? p.kind !== 'supplier' : p.kind !== 'customer')).map((p) => h('option', { value: p.id, text: p.name }))),
    status: h('select', { class: 'input' }, h('option', { value: '', text: t('inv.f.anyStatus') }),
      ...['paid', 'partial', 'unpaid'].map((x) => h('option', { value: x, text: t(`inv.status.${x}`) }))),
    type: h('select', { class: 'input' }, h('option', { value: '', text: t('inv.f.anyType') }),
      ...types.map((x) => h('option', { value: x, text: t(`inv.type.${x}`) }))),
    from: inp('date'), to: inp('date'),
    minTotal: inp('number', { inputMode: 'decimal', step: 'any', placeholder: t('inv.f.min') }), maxTotal: inp('number', { inputMode: 'decimal', step: 'any', placeholder: t('inv.f.max') }),
    minProfit: inp('number', { inputMode: 'decimal', step: 'any', placeholder: t('inv.f.min') }), maxProfit: inp('number', { inputMode: 'decimal', step: 'any', placeholder: t('inv.f.max') }),
  };
  function buildFilter() {
    const o = {};
    const numv = (el) => (el.value === '' ? null : toNumber(el.value));
    if (ui.number.value.trim()) o.number = ui.number.value.trim().slice(0, 40);
    if (ui.party.value) o.partyIds = [ui.party.value];
    if (ui.status.value) o.status = ui.status.value;
    if (ui.type.value) o.type = ui.type.value;
    if (ui.from.value) o.from = ui.from.value;
    if (ui.to.value) o.to = ui.to.value;
    for (const k of ['minTotal', 'maxTotal', 'minProfit', 'maxProfit']) { const v = numv(ui[k]); if (v != null) o[k] = v; }
    return o;
  }
  const fl = (label, ...ctl) => h('div', { class: 'field' }, h('label', { text: label }), h('div', { class: 'row nowrap' }, ...ctl));
  const filterPanel = h('details', { class: 'card filters' },
    h('summary', { text: t('inv.f.title') }),
    h('div', { class: 'grid cols-2', style: 'margin-top:12px' },
      fl(t('inv.f.number'), ui.number), fl(isSale ? t('inv.customer') : t('inv.supplier'), ui.party),
      fl(t('inv.f.status'), ui.status), fl(t('inv.f.type'), ui.type),
      fl(t('inv.f.dates'), ui.from, ui.to), fl(t('inv.f.total'), ui.minTotal, ui.maxTotal),
      isSale ? fl(t('inv.profit'), ui.minProfit, ui.maxProfit) : null),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'button', text: t('inv.f.apply'), onclick: () => applyFilters() }),
      h('button', { class: 'btn', type: 'button', text: t('inv.f.clear'), onclick: () => { for (const el of Object.values(ui)) el.value = ''; applyFilters(); } })));
  filterPanel.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); applyFilters(); } });
  async function applyFilters() { try { current = await listInvoices(types, buildFilter()); draw(); } catch { toast(t('err.offline'), 'error'); } }

  const list = h('div', { class: 'grid cols-2' });
  const draw = () => {
    const pendingCards = queued.map((it) => {
      const pl = it.payload; const failed = it.status === 'failed';
      const tot = computeTotals(pl.items.map((i) => ({ qty: i.qty, price: i.unit_price, disc: i.discount || 0 })), pl.discount || 0, pl.tax_rate || 0).total;
      return h('button', { class: `card inv-card queued ${failed ? 'failed' : ''}`, type: 'button', onclick: openCenter },
        h('div', { class: 'row between' }, h('strong', { text: t(`inv.type.${pl.type}`) }),
          h('span', { class: `badge ${failed ? 'low' : ''}`, text: t(failed ? 'sync.failedOne' : 'sync.pendingOne') })),
        h('div', { class: 'muted small', text: fmtDate(pl.invoice_date) }),
        h('strong', { text: money(tot, cur) }));
    });
    if (!current.length && !pendingCards.length) { list.replaceChildren(h('div', { class: 'card empty', text: t('inv.empty') })); return; }
    list.replaceChildren(...pendingCards, ...current.map((inv) => {
      const isRet = inv.type.endsWith('_return');
      return h('button', { class: 'card inv-card', type: 'button', onclick: () => detail(inv) },
        h('div', { class: 'row between' },
          h('strong', { text: inv.number }),
          h('span', { class: `badge ${isRet ? 'low' : ''}`, text: t(`inv.type.${inv.type}`) })),
        h('div', { class: 'muted small', text: [fmtDate(inv.invoice_date), partyName(inv.party_id)].filter(Boolean).join(' · ') }),
        h('div', { class: 'row between' },
          h('strong', { text: (isRet ? '− ' : '') + money(inv.total, cur) }),
          h('span', { class: `badge st-${inv.status}`, text: t(`inv.status.${inv.status}`) })),
        isSale ? h('div', { class: `small ${Number(inv.profit) < 0 ? 'neg' : 'pos'}`, text: `${t('inv.profit')}: ${money(inv.profit, cur)}` }) : null);
    }));
  };

  async function reload() { current = await listInvoices(types, buildFilter()); await loadQueued(); draw(); }
  let prevQueued = queued.length;
  onLeave(onStatus(async () => {
    await loadQueued();
    if (queued.length < prevQueued) { try { current = await listInvoices(types, buildFilter()); } catch { /* offline */ } } // تمت مزامنة شيء
    prevQueued = queued.length; draw();
  }));

  async function detail(inv) {
    let items;
    try { items = await getInvoiceItems(inv.id); } catch { toast(t('err.offline'), 'error'); return; }
    const row = (a, b, cls = '') => h('div', { class: `trow ${cls}` }, h('span', { text: a }), h('span', { text: b }));
    const canReturn = !inv.type.endsWith('_return');
    const body = h('div', {},
      h('div', { class: 'muted small', text: [fmtDate(inv.invoice_date), partyName(inv.party_id), t(`pay.${inv.payment_method}`)].filter(Boolean).join(' · ') }),
      h('div', { class: 'dlines' }, items.map((i) => h('div', { class: 'trow' },
        h('span', { text: `${i.product_name} × ${num(i.qty)} ${i.unit}` }), h('span', { text: money(i.line_net, cur) })))),
      row(t('inv.subtotal'), money(inv.subtotal, cur)),
      Number(inv.discount) ? row(t('inv.discount'), `− ${money(inv.discount, cur)}`) : null,
      Number(inv.tax_amount) ? row(t('inv.tax'), money(inv.tax_amount, cur)) : null,
      h('div', { class: 'trow grand' }, h('span', { text: t('inv.total') }), h('strong', { text: money(inv.total, cur) })),
      row(t('inv.paidNow'), money(inv.paid_amount, cur)),
      Number(inv.total) > Number(inv.paid_amount) ? row(t('inv.remaining'), money(r2(inv.total - inv.paid_amount), cur), 'neg') : null,
      isSale ? row(t('inv.profit'), money(inv.profit, cur), Number(inv.profit) < 0 ? 'neg' : 'pos') : null,
      inv.notes ? h('p', { class: 'muted', text: inv.notes }) : null,
      h('div', { class: 'row' },
        canReturn ? h('button', { class: 'btn', type: 'button', text: t('inv.return'), onclick: () => { m.close(); returnForm(inv, items); } }) : null,
        h('button', { class: 'btn danger', type: 'button', text: t('inv.delete'), onclick: () => removeInvoice(inv, m) })));
    const m = openModal(inv.number, body);
  }

  async function removeInvoice(inv, m) {
    if (!await confirmModal(`${t('inv.confirmDelete')}\n${inv.number}`, t('inv.delete'), t('common.cancel'))) return;
    try {
      await deleteInvoice(inv.id); m.close(); toast(t('inv.deleted')); await reload();
    } catch (e) {
      const k = String(e?.code ?? e?.message ?? '');
      const known = ['has_returns', 'insufficient_stock', 'invoice_not_found', 'offline'];
      const hit = known.find((x) => k.startsWith(x));
      const detail = k === 'insufficient_stock' ? errorDetail(e) : '';
      toast(hit ? `${t(`err.${hit}`)}${detail ? `: ${detail}` : ''}` : t('common.error'), 'error');
    }
  }

  async function returnForm(inv, items) {
    let returned;
    try { returned = await returnedQtyByProduct(inv.id); } catch { toast(t('err.offline'), 'error'); return; }
    const byProd = new Map();
    for (const i of items) {
      const e = byProd.get(i.product_id) ?? { ...i, qty: 0, line_net: 0 };
      e.qty += Number(i.qty); e.line_net += Number(i.line_net); byProd.set(i.product_id, e);
    }
    const rows = [...byProd.values()].map((i) => ({ i, max: r2(i.qty - (returned[i.product_id] ?? 0)), input: h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: 0 }) }));
    const refund = h('select', { class: 'input' },
      h('option', { value: 'cash', text: t('inv.refundCash'), selected: !inv.party_id || inv.status === 'paid' }),
      ...(inv.party_id ? [h('option', { value: 'balance', text: t('inv.refundBalance'), selected: inv.status !== 'paid' })] : []));
    const err = h('div', { class: 'err', role: 'alert' });
    const btn = h('button', { class: 'btn primary', type: 'submit', text: t('inv.confirmReturn') });
    const retType = isSale ? 'sale_return' : 'purchase_return';
    const clientUuid = crypto.randomUUID();

    const m = openModal(`${t('inv.return')}: ${inv.number}`, h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const chosen = [];
        for (const r of rows) {
          const q = toNumber(r.input.value || 0, { min: 0, max: r.max });
          if (q == null) { err.textContent = `${t('err.return_exceeds_original')}: ${r.i.product_name}`; return; }
          if (q > 0) chosen.push({ product_id: r.i.product_id, qty: q, unit_price: r2(r.i.line_net / r.i.qty), discount: 0 });
        }
        if (!chosen.length) { err.textContent = t('inv.noItems'); return; }
        const tt = computeTotals(chosen.map((c) => ({ qty: c.qty, price: c.unit_price, disc: 0 })), 0, Number(inv.tax_rate));
        btn.disabled = true;
        try {
          const res = await submitInvoice({
            client_uuid: clientUuid, type: retType, original_invoice_id: inv.id, party_id: inv.party_id,
            invoice_date: new Date().toISOString(), discount: 0, tax_rate: Number(inv.tax_rate),
            paid_amount: refund.value === 'cash' ? tt.total : 0, payment_method: inv.payment_method, items: chosen,
          });
          m.close(); toast(res.queued ? t('inv.queued') : t('inv.saved')); await reload();
        } catch (e2) { const d = errorDetail(e2); err.textContent = t(errorKey(e2)) + (d ? `: ${d}` : ''); }
        finally { btn.disabled = false; }
      } },
      ...rows.map((r) => h('div', { class: 'field' },
        h('label', { text: `${r.i.product_name} — ${t('inv.maxReturn')}: ${num(r.max)} ${r.i.unit}` }), r.input)),
      h('div', { class: 'field' }, h('label', { text: t('inv.refundHow') }), refund),
      err, btn));
  }

  draw();
  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: isSale ? t('nav.sales') : t('nav.purchases') }),
      h('div', { class: 'row' },
        isSale ? h('a', { class: 'btn', href: '#/pos', text: t('nav.pos') }) : null,
        h('a', { class: 'btn primary', href: isSale ? '#/sales/new' : '#/purchases/new', text: `+ ${isSale ? t('inv.newSale') : t('inv.newPurchase')}` }))),
    filterPanel, list));
}
