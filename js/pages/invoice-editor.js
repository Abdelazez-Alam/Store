import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { money, num } from '../utils/format.js';
import { cleanText, toNumber } from '../utils/validate.js';
import { computeTotals, lineGross, r2 } from '../utils/calc.js';
import { listProducts } from '../db/products.js';
import { listParties, addParty } from '../db/parties.js';
import { submitInvoice, errorKey, errorDetail } from '../db/invoices.js';
import { go } from '../router.js';

const METHODS = ['cash', 'card', 'transfer', 'wallet', 'other'];

function field(label, control, hint) {
  const id = control.id || `e_${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id, text: label }), control, hint ? h('span', { class: 'hint', text: hint }) : null);
}

export async function render(root, ctx) {
  const type = ctx.type; // 'sale' | 'purchase'
  const isSale = type === 'sale';
  const s = state.settings; const cur = s.currency;
  const listPath = isSale ? '/sales' : '/purchases';
  let [products, parties] = await Promise.all([listProducts(), listParties()]);
  products = products.filter((p) => p.is_active);

  let items = []; // { p, qty, price, disc }
  let clientUuid = crypto.randomUUID(); // نفس الفاتورة لا تُسجَّل مرتين لو ضغطت حفظ مرتين
  let paidTouched = false;

  // ---------- العناصر ----------
  const search = h('input', { class: 'input', type: 'search', placeholder: t('inv.searchProd'), maxLength: 100, 'aria-label': t('inv.searchProd'), autocomplete: 'off' });
  const results = h('div', { class: 'picker-results' });
  const lines = h('div', { class: 'lines' });
  const discMode = h('select', { class: 'input', 'aria-label': 'discount type' },
    h('option', { value: 'amt', text: cur }), h('option', { value: 'pct', text: '%', selected: s.default_discount_rate > 0 }));
  const discVal = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: s.default_discount_rate > 0 ? s.default_discount_rate : 0 });
  const taxIn = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, max: 100, step: 'any', value: s.default_tax_rate });
  const method = h('select', { class: 'input' }, METHODS.map((m) => h('option', { value: m, text: t(`pay.${m}`) })));
  const paid = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: 0 });
  const partySel = h('select', { class: 'input' });
  const notes = h('input', { class: 'input', maxLength: 500 });
  const totalsBox = h('div', { class: 'totals' });
  const err = h('div', { class: 'err', role: 'alert' });
  const saveBtn = h('button', { class: 'btn primary', type: 'button', text: t('common.save') });

  const kinds = isSale ? ['customer', 'both'] : ['supplier', 'both'];
  const drawParties = (selected = '') => partySel.replaceChildren(
    h('option', { value: '', text: isSale ? t('inv.walkin') : '—' }),
    ...parties.filter((p) => kinds.includes(p.kind) && p.is_active).map((p) => h('option', { value: p.id, text: p.name, selected: p.id === selected })));
  drawParties();

  const calc = () => {
    const base = computeTotals(items.map((i) => ({ qty: i.qty, price: i.price, disc: i.disc })), 0, 0);
    const dv = Number(discVal.value) || 0;
    const invDisc = discMode.value === 'pct' ? r2((base.subtotal * dv) / 100) : dv;
    return computeTotals(items.map((i) => ({ qty: i.qty, price: i.price, disc: i.disc })), invDisc, Number(taxIn.value) || 0);
  };

  function drawTotals() {
    const tt = calc();
    if (!paidTouched) paid.value = tt.total;
    const rest = r2(tt.total - (Number(paid.value) || 0));
    totalsBox.replaceChildren(
      row(t('inv.subtotal'), money(tt.subtotal, cur)),
      tt.discount ? row(t('inv.discount'), `− ${money(tt.discount, cur)}`) : null,
      tt.tax ? row(t('inv.tax'), money(tt.tax, cur)) : null,
      h('div', { class: 'trow grand' }, h('span', { text: t('inv.total') }), h('strong', { text: money(tt.total, cur) })),
      rest > 0 ? row(t('inv.remaining'), money(rest, cur), 'neg') : null,
    );
    return tt;
  }
  function row(a, b, cls = '') { return h('div', { class: `trow ${cls}` }, h('span', { text: a }), h('span', { text: b })); }

  function drawLines() {
    if (!items.length) { lines.replaceChildren(h('div', { class: 'empty', text: t('inv.noItems') })); drawTotals(); return; }
    lines.replaceChildren(...items.map((it, idx) => {
      const lineTot = h('strong', { class: 'ltot', text: money(lineGross(it.qty, it.price, it.disc), cur) });
      const upd = () => { lineTot.textContent = money(lineGross(it.qty, it.price, it.disc), cur); drawTotals(); };
      const qty = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: it.qty, 'aria-label': t('inv.qty'), oninput: (e) => { it.qty = Number(e.target.value) || 0; upd(); } });
      const price = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: it.price, 'aria-label': t('inv.price'), oninput: (e) => { it.price = Number(e.target.value) || 0; upd(); } });
      const disc = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: it.disc, 'aria-label': t('inv.lineDisc'), oninput: (e) => { it.disc = Number(e.target.value) || 0; upd(); } });
      const low = isSale && it.p.track_stock && it.qty > Number(it.p.stock_qty) && !s.allow_negative_stock;
      return h('div', { class: 'card line' },
        h('div', { class: 'row between' }, h('strong', { text: it.p.name }),
          h('button', { class: 'btn sm danger', type: 'button', text: '✕', 'aria-label': t('common.remove'), onclick: () => { items.splice(idx, 1); drawLines(); } })),
        h('div', { class: 'line-grid' },
          field(`${t('inv.qty')} (${it.p.unit})`, qty), field(t('inv.price'), price), field(t('inv.lineDisc'), disc)),
        h('div', { class: 'row between' },
          it.p.track_stock ? h('span', { class: `small ${low ? 'neg' : 'muted'}`, text: `${t('inv.inStock')}: ${num(it.p.stock_qty)}` }) : h('span'),
          lineTot));
    }));
    drawTotals();
  }

  function addProduct(p) {
    const ex = items.find((i) => i.p.id === p.id);
    if (ex) ex.qty = r2(ex.qty + 1);
    else items.push({ p, qty: 1, price: Number(isSale ? p.sale_price : p.avg_cost), disc: 0 });
    search.value = ''; results.replaceChildren(); drawLines();
  }

  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { results.replaceChildren(); return; }
    const hits = products.filter((p) => [p.name, p.barcode, p.sku].some((v) => v && String(v).toLowerCase().includes(q))).slice(0, 8);
    results.replaceChildren(...(hits.length ? hits.map((p) => h('button', { class: 'pick', type: 'button', onclick: () => addProduct(p) },
      h('span', { text: p.name }), h('span', { class: 'muted small', text: p.track_stock ? `${num(p.stock_qty)} ${p.unit}` : t('prod.service') })))
      : [h('div', { class: 'muted small', text: t('inv.noMatch') })]));
  });
  // قارئ الباركود يرسل Enter بعد الرقم: تطابق تام = إضافة مباشرة
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = search.value.trim().toLowerCase(); if (!q) return;
    const exact = products.find((p) => (p.barcode && p.barcode.toLowerCase() === q) || (p.sku && p.sku.toLowerCase() === q));
    const first = exact ?? products.filter((p) => p.name.toLowerCase().includes(q))[0];
    if (first) addProduct(first);
  });

  for (const el of [discVal, discMode, taxIn]) el.addEventListener('input', drawTotals);
  paid.addEventListener('input', () => { paidTouched = true; drawTotals(); });

  // ---------- إضافة طرف سريعة ----------
  const quickParty = () => {
    const name = h('input', { class: 'input', maxLength: 160, required: true });
    const phone = h('input', { class: 'input', maxLength: 30, inputMode: 'tel', dir: 'ltr' });
    const e2 = h('div', { class: 'err', role: 'alert' });
    const m = openModal(isSale ? t('inv.newCustomer') : t('inv.newSupplier'), h('form', {
      novalidate: true,
      onsubmit: async (ev) => {
        ev.preventDefault();
        const n = cleanText(name.value, 160); if (!n) { e2.textContent = t('set.invalid'); return; }
        try {
          const p = await addParty({ name: n, phone: cleanText(phone.value, 30), kind: isSale ? 'customer' : 'supplier' });
          parties.push(p); drawParties(p.id); m.close();
        } catch { e2.textContent = t('common.error'); }
      } },
      field(t('inv.partyName'), name), field(t('inv.phone'), phone), e2,
      h('button', { class: 'btn primary', type: 'submit', text: t('common.save') })));
  };

  // ---------- الحفظ ----------
  saveBtn.addEventListener('click', async () => {
    err.textContent = '';
    if (!items.length) { err.textContent = t('inv.noItems'); return; }
    for (const it of items) {
      if (!(it.qty > 0) || it.price < 0 || it.disc < 0 || it.disc > it.qty * it.price) { err.textContent = `${t('set.invalid')}: ${it.p.name}`; return; }
      if (isSale && it.p.track_stock && it.qty > Number(it.p.stock_qty) && !s.allow_negative_stock) { err.textContent = `${t('err.insufficient_stock')}: ${it.p.name}`; return; }
    }
    const tt = calc();
    const paidV = toNumber(paid.value, { min: 0, max: 1e12 });
    if (paidV == null || paidV > tt.total) { err.textContent = t('err.invalid_paid_amount'); return; }
    if (paidV < tt.total && !partySel.value) { err.textContent = t('err.party_required_for_credit'); return; }

    saveBtn.disabled = true;
    try {
      const res = await submitInvoice({
        client_uuid: clientUuid, type, party_id: partySel.value || null,
        invoice_date: new Date().toISOString(),
        discount: tt.discount, tax_rate: Number(taxIn.value) || 0,
        paid_amount: paidV, payment_method: method.value, notes: cleanText(notes.value, 500),
        items: items.map((i) => ({ product_id: i.p.id, qty: i.qty, unit_price: i.price, discount: i.disc })),
      });
      clientUuid = crypto.randomUUID();
      toast(res.queued ? t('inv.queued') : t('inv.saved')); go(listPath);
    } catch (e) {
      const d = errorDetail(e);
      err.textContent = t(errorKey(e)) + (d ? `: ${d}` : '');
    } finally { saveBtn.disabled = false; }
  });

  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: isSale ? t('inv.newSale') : t('inv.newPurchase') }),
      h('a', { class: 'btn', href: `#${listPath}`, text: t('common.cancel') })),
    h('div', { class: 'card' }, search, results),
    lines,
    h('div', { class: 'card' },
      h('div', { class: 'grid cols-2' },
        field(t('inv.invDiscount'), h('div', { class: 'row nowrap' }, discVal, discMode)),
        field(t('inv.taxRate'), taxIn)),
      totalsBox),
    h('div', { class: 'card' },
      h('div', { class: 'grid cols-2' }, field(t('inv.payMethod'), method), field(t('inv.paidNow'), paid)),
      h('div', { class: 'field' }, h('label', { text: isSale ? t('inv.customer') : t('inv.supplier') }),
        h('div', { class: 'row nowrap' }, partySel, h('button', { class: 'btn', type: 'button', text: '+', 'aria-label': t('common.add'), onclick: quickParty }))),
      field(t('prod.notes'), notes)),
    err,
    h('div', { class: 'row', style: 'margin-bottom:16px' }, saveBtn),
  ));
  drawLines();
}
