import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { openModal, confirmModal } from '../ui/modal.js';
import { money, num, pct } from '../utils/format.js';
import { cleanText, toNumber } from '../utils/validate.js';
import * as db from '../db/products.js';
import { isNetworkError } from '../offline/net.js';

let products = [];
let cats = [];
const filters = { q: '', cat: '', view: 'all', minPrice: null, maxPrice: null };

const isLow = (p) => p.track_stock && p.is_active
  && Number(p.stock_qty) <= Number(p.min_stock ?? state.settings.low_stock_threshold);

function errMsg(e) {
  if (e?.code === '23505') return t('prod.duplicate');
  if (e?.code === '23503') return t('prod.hasHistory');
  if (isNetworkError(e)) return t('err.offline');
  return t('common.error');
}

function field(label, control, hint) {
  const id = control.id || `p_${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id, text: label }), control, hint ? h('span', { class: 'hint', text: hint }) : null);
}

const numInput = (value, attrs = {}) => h('input', { class: 'input', type: 'number', inputMode: 'decimal', step: 'any', min: 0, value: value ?? '', ...attrs });

export async function render(root) {
  const cur = state.settings.currency;
  [products, cats] = await Promise.all([db.listProducts(), db.listCategories()]);

  const search = h('input', { class: 'input', type: 'search', placeholder: t('prod.search'), maxLength: 100, 'aria-label': t('prod.search'), value: filters.q });
  const catSel = h('select', { class: 'input', 'aria-label': t('prod.category') });
  const viewSel = h('select', { class: 'input', 'aria-label': t('prod.view') },
    ['all', 'low', 'inactive'].map((v) => h('option', { value: v, text: t(`prod.view.${v}`), selected: filters.view === v })));
  const priceBox = h('div', { class: 'row nowrap' },
    ...[['minPrice', 'inv.f.min'], ['maxPrice', 'inv.f.max']].map(([k, ph]) => h('input', {
      class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: 'any', placeholder: `${t('prod.price')} (${t(ph)})`, 'aria-label': `${t('prod.price')} ${t(ph)}`,
      oninput: (e) => { filters[k] = e.target.value === '' ? null : Number(e.target.value); draw(); } })));
  const summary = h('div', { class: 'grid kpis' });
  const list = h('div', { class: 'grid cols-2 plist' });

  const drawCatOptions = () => catSel.replaceChildren(
    h('option', { value: '', text: t('prod.allCats') }),
    ...cats.map((c) => h('option', { value: c.id, text: c.name, selected: filters.cat === c.id })));

  function kpi(label, value) {
    return h('div', { class: 'card kpi' }, h('div', { class: 'label', text: label }), h('div', { class: 'value', text: value }));
  }

  function draw() {
    const q = filters.q.trim().toLowerCase();
    const shown = products.filter((p) => {
      if (filters.cat && p.category_id !== filters.cat) return false;
      if (filters.view === 'inactive') { if (p.is_active) return false; }
      else if (!p.is_active) return false;
      if (filters.view === 'low' && !isLow(p)) return false;
      if (filters.minPrice != null && Number(p.sale_price) < filters.minPrice) return false;
      if (filters.maxPrice != null && Number(p.sale_price) > filters.maxPrice) return false;
      if (!q) return true;
      return [p.name, p.barcode, p.sku, ...Object.values(p.attributes ?? {})].some((v) => v != null && String(v).toLowerCase().includes(q));
    });

    const active = products.filter((p) => p.is_active && p.track_stock);
    const costVal = active.reduce((a, p) => a + Number(p.stock_qty) * Number(p.avg_cost), 0);
    const retailVal = active.reduce((a, p) => a + Number(p.stock_qty) * Number(p.sale_price), 0);
    summary.replaceChildren(
      kpi(t('prod.count'), num(products.filter((p) => p.is_active).length, 0)),
      kpi(t('prod.costValue'), money(costVal, cur)),
      kpi(t('prod.expectedProfit'), money(retailVal - costVal, cur)),
      kpi(t('prod.lowCount'), num(products.filter(isLow).length, 0)),
    );

    if (!shown.length) { list.replaceChildren(h('div', { class: 'card empty', text: t('prod.empty') })); return; }
    list.replaceChildren(...shown.map(card));
  }

  function card(p) {
    const margin = Number(p.sale_price) > 0 ? ((p.sale_price - p.avg_cost) / p.sale_price) * 100 : 0;
    const unitProfit = Number(p.sale_price) - Number(p.avg_cost);
    const cat = cats.find((c) => c.id === p.category_id);
    return h('div', { class: `card pcard ${p.is_active ? '' : 'inactive'}` },
      h('div', { class: 'row between' },
        h('strong', { text: p.name }),
        p.track_stock
          ? h('span', { class: `badge ${isLow(p) ? 'low' : ''}`, text: `${num(p.stock_qty)} ${p.unit}` })
          : h('span', { class: 'badge', text: t('prod.service') })),
      h('div', { class: 'muted small', text: [cat?.name, p.barcode, p.sku].filter(Boolean).join(' · ') }),
      h('div', { class: 'pgrid' },
        h('div', {}, h('span', { class: 'muted small', text: t('prod.cost') }), h('div', { text: money(p.avg_cost, cur) })),
        h('div', {}, h('span', { class: 'muted small', text: t('prod.price') }), h('div', { text: money(p.sale_price, cur) })),
        h('div', {}, h('span', { class: 'muted small', text: t('prod.unitProfit') }),
          h('div', { class: unitProfit < 0 ? 'neg' : 'pos', text: `${money(unitProfit, cur)} (${pct(margin)})` }))),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', type: 'button', text: t('prod.edit'), onclick: () => productForm(p) }),
        p.track_stock ? h('button', { class: 'btn sm', type: 'button', text: t('prod.adjust'), onclick: () => adjustForm(p) }) : null),
    );
  }

  async function reload() {
    [products, cats] = await Promise.all([db.listProducts(), db.listCategories()]);
    drawCatOptions(); draw();
  }

  // ---------- نموذج المنتج ----------
  function productForm(p) {
    const s = state.settings;
    const isNew = !p;
    const name = h('input', { class: 'input', value: p?.name ?? '', maxLength: 200, required: true });
    const catF = h('select', { class: 'input' }, h('option', { value: '', text: '—' }),
      ...cats.map((c) => h('option', { value: c.id, text: c.name, selected: p?.category_id === c.id })));
    const unitList = [...new Set([...(s.units ?? []), ...(p ? [p.unit] : [])])];
    const unit = h('select', { class: 'input' }, unitList.map((u) => h('option', { value: u, text: u, selected: (p?.unit ?? unitList[0]) === u })));
    const barcode = h('input', { class: 'input', value: p?.barcode ?? '', maxLength: 64, dir: 'ltr', inputMode: 'text' });
    const sku = h('input', { class: 'input', value: p?.sku ?? '', maxLength: 64, dir: 'ltr' });
    const track = h('input', { type: 'checkbox', checked: p ? p.track_stock : true });
    const cost = numInput(p?.avg_cost ?? 0);
    const price = numInput(p?.sale_price ?? 0);
    const opening = numInput(0);
    const minStock = numInput(p?.min_stock ?? '', { placeholder: String(s.low_stock_threshold) });
    const active = h('input', { type: 'checkbox', checked: p ? p.is_active : true });
    const notes = h('textarea', { class: 'input', rows: 2, maxLength: 1000, value: p?.notes ?? '' });
    const err = h('div', { class: 'err', role: 'alert' });

    const custom = (s.product_fields ?? []).map((f) => {
      const val = p?.attributes?.[f.key] ?? '';
      const input = h('input', { class: 'input', type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', value: val, maxLength: 120, step: 'any' });
      return { f, input, node: field(f.label, input) };
    });

    const profitLine = h('div', { class: 'hint' });
    const upd = () => {
      const c = Number(cost.value) || 0; const pr = Number(price.value) || 0;
      profitLine.textContent = `${t('prod.unitProfit')}: ${money(pr - c, cur)} (${pct(pr > 0 ? ((pr - c) / pr) * 100 : 0)})`;
    };
    cost.addEventListener('input', upd); price.addEventListener('input', upd); upd();

    const save = h('button', { class: 'btn primary', type: 'submit', text: t('common.save') });
    const form = h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const n = cleanText(name.value, 200);
        const c = toNumber(cost.value, { min: 0, max: 1e9 });
        const pr = toNumber(price.value, { min: 0, max: 1e9 });
        const op = isNew ? toNumber(opening.value || 0, { min: 0, max: 1e9 }) : 0;
        const ms = minStock.value === '' ? null : toNumber(minStock.value, { min: 0, max: 1e9 });
        if (!n || c == null || pr == null || op == null || (minStock.value !== '' && ms == null)) { err.textContent = t('set.invalid'); return; }
        const attributes = {};
        for (const { f, input } of custom) {
          const v = cleanText(input.value, 120);
          if (v !== '') attributes[f.key] = f.type === 'number' ? toNumber(v) : v;
          if (f.type === 'number' && v !== '' && attributes[f.key] == null) { err.textContent = t('set.invalid'); return; }
        }
        const payload = {
          name: n, category_id: catF.value || null, unit: unit.value,
          barcode: cleanText(barcode.value, 64) || null, sku: cleanText(sku.value, 64) || null,
          track_stock: track.checked, avg_cost: c, sale_price: pr, min_stock: ms,
          attributes, is_active: active.checked, notes: cleanText(notes.value, 1000) || null,
        };
        save.disabled = true;
        try {
          if (isNew) await db.createProduct(payload, op); else await db.updateProduct(p.id, payload);
          m.close(); toast(t('common.saved')); await reload();
        } catch (e2) { err.textContent = errMsg(e2); } finally { save.disabled = false; }
      },
    },
      field(t('prod.name'), name),
      h('div', { class: 'grid cols-2' }, field(t('prod.category'), catF), field(t('prod.unit'), unit)),
      h('div', { class: 'grid cols-2' }, field(t('prod.barcode'), barcode), field('SKU', sku)),
      h('div', { class: 'grid cols-2' },
        field(p ? t('prod.costCurrent') : t('prod.cost'), cost, p ? t('prod.costHint') : null),
        field(t('prod.price'), price)),
      profitLine,
      isNew ? field(t('prod.opening'), opening, t('prod.openingHint')) : null,
      field(t('prod.minStock'), minStock, t('prod.minStockHint')),
      custom.map((c2) => c2.node),
      field(t('prod.notes'), notes),
      h('label', { class: 'switch' }, h('span', { text: t('prod.track') }), track),
      h('label', { class: 'switch' }, h('span', { text: t('prod.active') }), active),
      err,
      h('div', { class: 'row' }, save,
        p ? h('button', {
          class: 'btn danger', type: 'button', text: t('common.remove'),
          onclick: async () => {
            if (!await confirmModal(t('prod.confirmDelete'), t('common.remove'), t('common.cancel'))) return;
            try { await db.deleteProduct(p.id); m.close(); toast(t('common.saved')); await reload(); }
            catch (e3) { err.textContent = errMsg(e3); }
          },
        }) : null),
    );
    const m = openModal(isNew ? t('prod.add') : t('prod.edit'), form);
  }

  // ---------- تعديل الجرد ----------
  function adjustForm(p) {
    const qty = numInput(p.stock_qty);
    const reason = h('input', { class: 'input', maxLength: 300, placeholder: t('prod.reasonPh') });
    const err = h('div', { class: 'err', role: 'alert' });
    const diff = h('div', { class: 'hint' });
    const upd = () => { const d = (Number(qty.value) || 0) - Number(p.stock_qty); diff.textContent = `${t('prod.diff')}: ${d > 0 ? '+' : ''}${num(d)} ${p.unit}`; };
    qty.addEventListener('input', upd); upd();
    const btn = h('button', { class: 'btn primary', type: 'submit', text: t('common.save') });
    const m = openModal(`${t('prod.adjust')}: ${p.name}`, h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const q = toNumber(qty.value, { min: 0, max: 1e9 });
        const r = cleanText(reason.value, 300);
        if (q == null || !r) { err.textContent = t('prod.reasonReq'); return; }
        btn.disabled = true;
        try { await db.adjustStock(p.id, q, r); m.close(); toast(t('common.saved')); await reload(); }
        catch (e2) { err.textContent = errMsg(e2); } finally { btn.disabled = false; }
      },
    },
      h('p', { class: 'muted', text: `${t('prod.currentQty')}: ${num(p.stock_qty)} ${p.unit}` }),
      field(t('prod.newQty'), qty), diff, field(t('prod.reason'), reason), err, btn));
  }

  // ---------- الفئات ----------
  function catsForm() {
    const box = h('div');
    const nameIn = h('input', { class: 'input', maxLength: 80, placeholder: t('prod.catName') });
    const err = h('div', { class: 'err', role: 'alert' });
    const redraw = () => box.replaceChildren(...cats.map((c) => {
      const inp = h('input', { class: 'input', value: c.name, maxLength: 80, 'aria-label': t('prod.catName') });
      return h('div', { class: 'row cat-row' }, inp,
        h('button', { class: 'btn sm', type: 'button', text: t('common.save'), onclick: async () => {
          const v = cleanText(inp.value, 80); if (!v) return;
          try { await db.renameCategory(c.id, v); await reload(); redraw(); toast(t('common.saved')); } catch (e) { err.textContent = errMsg(e); } } }),
        h('button', { class: 'btn sm danger', type: 'button', text: t('common.remove'), onclick: async () => {
          try { await db.deleteCategory(c.id); await reload(); redraw(); } catch (e) { err.textContent = errMsg(e); } } }));
    }));
    redraw();
    openModal(t('prod.cats'), h('div', {},
      box, err,
      h('div', { class: 'row', style: 'margin-top:12px' }, nameIn,
        h('button', { class: 'btn primary', type: 'button', text: t('common.add'), onclick: async () => {
          const v = cleanText(nameIn.value, 80); if (!v) return;
          err.textContent = '';
          try { await db.addCategory(v); nameIn.value = ''; await reload(); redraw(); } catch (e) { err.textContent = errMsg(e); } } }))));
  }

  search.addEventListener('input', () => { filters.q = search.value; draw(); });
  catSel.addEventListener('change', () => { filters.cat = catSel.value; draw(); });
  viewSel.addEventListener('change', () => { filters.view = viewSel.value; draw(); });
  drawCatOptions();

  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: t('nav.products') }),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', text: t('prod.cats'), onclick: catsForm }),
        h('button', { class: 'btn primary', type: 'button', text: `+ ${t('prod.add')}`, onclick: () => productForm(null) }))),
    summary,
    h('div', { class: 'card toolbar' }, search, catSel, viewSel, priceBox),
    list,
  ));
  draw();
}
