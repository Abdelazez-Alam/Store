import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { toast } from '../ui/toast.js';
import { num } from '../utils/format.js';
import { listProducts } from '../db/products.js';
import { listMovements } from '../db/ledger.js';
import { isNetworkError } from '../offline/net.js';

const TYPES = ['sale', 'purchase', 'sale_return', 'purchase_return', 'adjustment', 'opening'];
const PAGE = 100;
const fmt = (iso) => new Date(iso).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

// سجل حركات المخزون: كل حركة (بيع/شراء/مرتجع/جرد/افتتاحي) بالكمية قبل وبعد والسبب
export async function render(root) {
  const products = await listProducts();
  const nameOf = new Map(products.map((p) => [p.id, p]));
  const f = { productId: '', type: '', from: '', to: '' };
  let rows = []; let done = false;

  const list = h('div', { class: 'grid' });
  const more = h('button', { class: 'btn', type: 'button', text: t('ledger.more'), hidden: true });
  const info = h('div', { class: 'muted small' });

  // اختيار منتج بالبحث
  const prodIn = h('input', { class: 'input', type: 'search', placeholder: t('ledger.product'), maxLength: 100, autocomplete: 'off', 'aria-label': t('ledger.product') });
  const results = h('div', { class: 'picker-results' });
  const chip = h('div', { class: 'chips', hidden: true });
  const setProduct = (p) => {
    f.productId = p?.id ?? '';
    chip.hidden = !p; chip.replaceChildren(p ? h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true', text: `${p.name} ✕`, onclick: () => { setProduct(null); reload(); } }) : '');
    prodIn.value = ''; results.replaceChildren();
  };
  prodIn.addEventListener('input', () => {
    const q = prodIn.value.trim().toLowerCase();
    if (!q) { results.replaceChildren(); return; }
    const hits = products.filter((p) => [p.name, p.barcode, p.sku].some((v) => v && String(v).toLowerCase().includes(q))).slice(0, 6);
    results.replaceChildren(...hits.map((p) => h('button', { class: 'pick', type: 'button', onclick: () => { setProduct(p); reload(); } }, h('span', { text: p.name }))));
  });

  const typeSel = h('select', { class: 'input', 'aria-label': t('ledger.type') },
    h('option', { value: '', text: t('ledger.allTypes') }), ...TYPES.map((x) => h('option', { value: x, text: t(`mov.${x}`) })));
  const from = h('input', { class: 'input', type: 'date', 'aria-label': t('ledger.from') });
  const to = h('input', { class: 'input', type: 'date', 'aria-label': t('ledger.to') });
  typeSel.addEventListener('change', () => { f.type = typeSel.value; reload(); });
  from.addEventListener('change', () => { f.from = from.value; reload(); });
  to.addEventListener('change', () => { f.to = to.value; reload(); });

  const reasonText = (m) => (m.reason === 'opening' ? t('mov.openingReason') : m.reason || '');

  function draw() {
    if (!rows.length) { list.replaceChildren(h('div', { class: 'card empty', text: t('ledger.empty') })); return; }
    list.replaceChildren(...rows.map((m) => {
      const p = nameOf.get(m.product_id);
      const d = Number(m.qty_change);
      return h('div', { class: 'card mov' },
        h('div', { class: 'row between' }, h('strong', { text: p?.name ?? '—' }),
          h('strong', { class: d < 0 ? 'neg' : 'pos', dir: 'ltr', text: `${d > 0 ? '+' : ''}${num(d)}` })),
        h('div', { class: 'row between small' },
          h('span', { class: 'badge', text: t(`mov.${m.type}`) }),
          h('span', { class: 'muted', dir: 'ltr', text: `${num(m.qty_before)} → ${num(m.qty_after)} ${p?.unit ?? ''}` })),
        h('div', { class: 'muted small', text: [fmt(m.created_at), reasonText(m)].filter(Boolean).join(' · ') }));
    }));
    more.hidden = done;
    info.textContent = `${num(rows.length, 0)} ${t('ledger.count')}`;
  }

  async function load(offset) {
    try {
      const page = await listMovements({ ...f, limit: PAGE, offset });
      rows = offset ? rows.concat(page) : page;
      done = page.length < PAGE;
      draw();
    } catch (e) {
      toast(isNetworkError(e) ? t('err.offline') : t('common.error'), 'error');
    }
  }
  const reload = () => load(0);
  more.addEventListener('click', () => load(rows.length));

  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.ledger') }),
    h('div', { class: 'card' }, prodIn, results, chip,
      h('div', { class: 'grid cols-2', style: 'margin-top:10px' }, typeSel, h('div', { class: 'row nowrap' }, from, to))),
    info, list, h('div', { class: 'row', style: 'justify-content:center;margin:12px 0' }, more)));
  await reload();
}
