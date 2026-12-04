import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { listAudit, AUDIT_PAGE } from '../db/audit.js';
import { isNetworkError } from '../offline/net.js';

const TABLES = ['products', 'parties', 'categories', 'expenses', 'settings', 'invoices', 'payments', 'backup'];
const HIDE = new Set(['owner_id', 'id', 'created_at', 'updated_at', 'attributes']);
const fmtDate = (s) => new Date(s).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

function opKey(r) {
  if (r.op === 'UPDATE' && r.new_data?.deleted_at && !r.old_data?.deleted_at) return 'SOFT_DELETE';
  return r.op;
}
const label = (r) => r.new_data?.name ?? r.old_data?.name ?? r.new_data?.number ?? r.new_data?.category ?? r.new_data?.business_name ?? '';
const val = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function details(r) {
  const rows = [];
  if (r.op === 'UPDATE') {
    for (const k of Object.keys(r.new_data ?? {})) {
      if (HIDE.has(k)) continue;
      if (JSON.stringify(r.old_data?.[k]) !== JSON.stringify(r.new_data[k])) rows.push([k, val(r.old_data?.[k]), val(r.new_data[k])]);
    }
  } else {
    const d = r.new_data ?? r.old_data ?? {};
    for (const k of Object.keys(d)) if (!HIDE.has(k) && d[k] !== null && d[k] !== '') rows.push([k, null, val(d[k])]);
  }
  if (!rows.length) return null;
  return h('details', {}, h('summary', { class: 'small muted', text: t('audit.details') }),
    h('ul', { class: 'small', style: 'margin:6px 0 0;padding-inline-start:18px' }, rows.slice(0, 40).map(([k, a, b]) =>
      h('li', { text: a === null ? `${k}: ${b}` : `${k}: ${a} → ${b}` }))));
}

export async function render(root) {
  let table = '', page = 0;
  const list = h('div', { class: 'grid' });
  const err = h('div', { class: 'err', role: 'alert' });
  const more = h('button', { class: 'btn', type: 'button', text: t('audit.more') });
  const chips = h('div', { class: 'chips' });
  const status = h('div', { class: 'muted small', role: 'status' });

  const row = (r) => h('div', { class: 'card' },
    h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between' },
      h('span', {}, h('span', { class: 'badge', text: t(`audit.op.${opKey(r)}`) }), ' ', h('strong', { text: t(`audit.t.${r.table_name}`) }), label(r) ? h('span', { text: ` — ${label(r)}` }) : null),
      h('span', { class: 'muted small', text: fmtDate(r.created_at) })),
    details(r));

  async function load(reset) {
    err.textContent = ''; status.textContent = t('common.loading'); more.hidden = true;
    if (reset) { page = 0; list.replaceChildren(); }
    try {
      const rows = await listAudit({ table, page });
      list.append(...rows.map(row));
      status.textContent = list.children.length ? '' : t('audit.empty');
      more.hidden = rows.length < AUDIT_PAGE; page += 1;
    } catch (e) {
      status.textContent = '';
      err.textContent = isNetworkError(e) || !navigator.onLine ? t('err.offline') : t('common.error');
    }
  }
  const drawChips = () => chips.replaceChildren(...['', ...TABLES].map((k) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(k === table), text: k ? t(`audit.t.${k}`) : t('audit.all'),
    onclick: () => { table = k; drawChips(); load(true); },
  })));
  more.onclick = () => load(false);

  root.append(h('div', { class: 'page-enter' }, h('h1', { text: t('nav.audit') }), h('p', { class: 'muted small', text: t('audit.hint') }), chips, err, list, status, more));
  drawChips(); await load(true);
}
