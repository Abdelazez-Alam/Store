import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { money, num } from '../utils/format.js';
import { toNumber } from '../utils/validate.js';
import { computeTotals, r2 } from '../utils/calc.js';
import { listProducts, listCategories } from '../db/products.js';
import { submitInvoice, errorKey, errorDetail } from '../db/invoices.js';

// البيع السريع: أزرار كبيرة، بحث/باركود فوري، وحاسبة الباقي. دفع نقدي كامل (للآجل استخدم فاتورة البيع).
export async function render(root) {
  const s = state.settings; const cur = s.currency;
  const [all, cats] = await Promise.all([listProducts(), listCategories()]);
  const products = all.filter((p) => p.is_active);
  const cart = new Map(); // product_id -> qty
  let cat = ''; let q = '';
  let clientUuid = crypto.randomUUID();

  const search = h('input', { class: 'input', type: 'search', placeholder: t('pos.scan'), maxLength: 100, autocomplete: 'off', 'aria-label': t('pos.scan') });
  const chips = h('div', { class: 'chips scroll-x' });
  const grid = h('div', { class: 'pos-grid' });
  const barCount = h('span'); const barTotal = h('strong');
  const bar = h('button', { class: 'pos-bar btn primary', type: 'button', onclick: () => openCart() }, h('span', { text: '🛒' }), barCount, barTotal);

  const lineOf = (id) => products.find((p) => p.id === id);
  const items = () => [...cart].map(([id, qty]) => ({ qty, price: Number(lineOf(id).sale_price), disc: 0 }));
  const totals = () => computeTotals(items(), 0, s.default_tax_rate);

  function add(p, by = 1) {
    const next = r2((cart.get(p.id) ?? 0) + by);
    if (next <= 0) { cart.delete(p.id); }
    else {
      if (p.track_stock && next > Number(p.stock_qty) && !s.allow_negative_stock) { toast(`${t('err.insufficient_stock')}: ${p.name}`, 'error'); return false; }
      cart.set(p.id, next);
    }
    drawBar(); drawGrid();
    return true;
  }

  function drawChips() {
    chips.replaceChildren(...[{ id: '', name: t('prod.allCats') }, ...cats].map((c) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(cat === c.id), text: c.name,
      onclick: () => { cat = c.id; drawChips(); drawGrid(); } })));
  }

  function drawGrid() {
    const ql = q.trim().toLowerCase();
    const shown = products.filter((p) => (!cat || p.category_id === cat)
      && (!ql || [p.name, p.barcode, p.sku].some((v) => v && String(v).toLowerCase().includes(ql))));
    grid.replaceChildren(...(shown.length ? shown.map((p) => {
      const inCart = cart.get(p.id) ?? 0;
      const out = p.track_stock && Number(p.stock_qty) <= 0 && !s.allow_negative_stock;
      return h('button', { class: `tile ${inCart ? 'sel' : ''}`, type: 'button', disabled: out, onclick: () => add(p) },
        h('span', { class: 'tname', text: p.name }),
        h('span', { class: 'tprice', text: money(p.sale_price, cur) }),
        h('span', { class: 'muted small', text: p.track_stock ? `${num(p.stock_qty)} ${p.unit}` : '' }),
        inCart ? h('span', { class: 'tqty', text: num(inCart) }) : null);
    }) : [h('div', { class: 'empty', text: t('inv.noMatch') })]));
  }

  function drawBar() {
    const n = [...cart.values()].reduce((a, b) => a + b, 0);
    bar.hidden = n === 0;
    barCount.textContent = `${num(n)} ${t('pos.items')}`;
    barTotal.textContent = money(totals().total, cur);
  }

  search.addEventListener('input', () => { q = search.value; drawGrid(); });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const ql = search.value.trim().toLowerCase(); if (!ql) return;
    const hit = products.find((p) => (p.barcode && p.barcode.toLowerCase() === ql) || (p.sku && p.sku.toLowerCase() === ql));
    if (hit) { add(hit); search.value = ''; q = ''; drawGrid(); }
  });

  // ---------- السلة والدفع ----------
  function openCart() {
    const body = h('div');
    const m = openModal(t('pos.cart'), body);
    const received = h('input', { class: 'input big', type: 'number', inputMode: 'decimal', min: 0, step: 'any', 'aria-label': t('pos.received') });
    const change = h('div', { class: 'change' });
    const err = h('div', { class: 'err', role: 'alert' });
    const confirm = h('button', { class: 'btn primary big', type: 'button', text: t('pos.confirm') });
    const quick = h('div', { class: 'chips' });
    const linesBox = h('div');

    function refresh() {
      if (!cart.size) { m.close(); return; }
      const tt = totals();
      linesBox.replaceChildren(...[...cart].map(([id, qty]) => {
        const p = lineOf(id);
        return h('div', { class: 'cart-line' },
          h('div', { class: 'cl-name' }, h('strong', { text: p.name }), h('span', { class: 'muted small', text: money(p.sale_price, cur) })),
          h('div', { class: 'stepper' },
            h('button', { class: 'btn', type: 'button', 'aria-label': '-', text: '−', onclick: () => { add(p, -1); refresh(); } }),
            h('strong', { text: num(qty) }),
            h('button', { class: 'btn', type: 'button', 'aria-label': '+', text: '+', onclick: () => { add(p, 1); refresh(); } })),
          h('strong', { class: 'cl-total', text: money(r2(qty * p.sale_price), cur) }));
      }));
      const amounts = [...new Set([tt.total, ...[50, 100, 200, 500, 1000].filter((v) => v >= tt.total).slice(0, 3)])];
      quick.replaceChildren(...amounts.map((a) => h('button', { class: 'chip', type: 'button', text: money(a, cur), onclick: () => { received.value = a; calcChange(); } })));
      totalRow.replaceChildren(h('span', { text: t('inv.total') }), h('strong', { text: money(tt.total, cur) }));
      calcChange();
    }
    function calcChange() {
      const tt = totals(); const r = Number(received.value) || 0;
      const diff = r2(r - tt.total);
      change.textContent = r === 0 ? '' : diff >= 0 ? `${t('pos.change')}: ${money(diff, cur)}` : `${t('pos.short')}: ${money(-diff, cur)}`;
      change.classList.toggle('neg', diff < 0);
    }
    const totalRow = h('div', { class: 'trow grand' });
    received.addEventListener('input', calcChange);

    confirm.addEventListener('click', async () => {
      err.textContent = '';
      const tt = totals();
      const r = received.value === '' ? tt.total : toNumber(received.value, { min: 0, max: 1e12 });
      if (r == null || r < tt.total) { err.textContent = t('pos.short'); return; }
      confirm.disabled = true;
      try {
        const res = await submitInvoice({
          client_uuid: clientUuid, type: 'sale', party_id: null, invoice_date: new Date().toISOString(),
          discount: 0, tax_rate: s.default_tax_rate, paid_amount: tt.total, payment_method: 'cash',
          items: [...cart].map(([id, qty]) => ({ product_id: id, qty, unit_price: Number(lineOf(id).sale_price), discount: 0 })),
        });
        // خصم محلي من الكمية المعروضة ليبقى الشريط دقيقاً دون إعادة تحميل
        for (const [id, qty] of cart) { const p = lineOf(id); if (p.track_stock) p.stock_qty = r2(Number(p.stock_qty) - qty); }
        const given = r2(r - tt.total);
        cart.clear(); clientUuid = crypto.randomUUID();
        m.close(); drawBar(); drawGrid();
        toast(`${res.queued ? t('inv.queued') : t('pos.done')}${given > 0 ? ` — ${t('pos.change')}: ${money(given, cur)}` : ''}`, 'info', 6000);
      } catch (e) {
        const d = errorDetail(e); err.textContent = t(errorKey(e)) + (d ? `: ${d}` : '');
      } finally { confirm.disabled = false; }
    });

    body.append(linesBox, totalRow,
      h('div', { class: 'field', style: 'margin-top:12px' }, h('label', { text: t('pos.received') }), quick, received), change, err, confirm);
    refresh();
  }

  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: t('nav.pos') }), h('a', { class: 'btn', href: '#/sales', text: t('nav.sales') })),
    h('div', { class: 'card' }, search, chips),
    grid, bar));
  drawChips(); drawGrid(); drawBar();
  search.focus({ preventScroll: true });
}
