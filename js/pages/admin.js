import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { toast } from '../ui/toast.js';
import { confirmModal } from '../ui/modal.js';
import { purgeCard } from '../ui/purge-card.js';
import { mfaCard } from '../ui/mfa-card.js';
import { downloadCSV } from '../utils/csv.js';
import { pendingCount, lastBackup } from '../db/backup.js';
import { isNetworkError } from '../offline/net.js';
import { adminHealth, checkIntegrity, listDeleted, restoreDeleted, auditCsvRows, signOutEverywhere } from '../db/admin.js';

const fmtDT = (s) => (s ? new Date(s).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB') : '—');
const mb = (n) => `${(Number(n) / 1048576).toFixed(1)} MB`;
const STALE_DAYS = 7;
const INTEGRITY = [ // [key, عنوان, أعمدة العرض]
  ['stock_ledger', ['name', 'stock_qty', 'ledger']],
  ['party_balance', ['name', 'balance', 'expected']],
  ['invoice_totals', ['number', 'total', 'expected_net', 'items_net']],
  ['invoice_payments', ['number', 'paid_amount', 'payments']],
  ['negative_stock', ['name', 'stock_qty']],
  ['deleted_with_value', ['kind', 'name', 'value']],
];

function errMsg(e) { return isNetworkError(e) || !navigator.onLine ? t('err.offline') : t('common.error'); }
const stat = (label, value, warn) => h('div', { class: 'card', style: 'text-align:center;padding:10px' },
  h('div', { class: warn ? 'neg' : '', style: 'font-size:1.25rem;font-weight:700', text: String(value) }), h('div', { class: 'muted small', text: label }));

export async function render(root) {
  const err = h('div', { class: 'err', role: 'alert' });
  const health = h('div', { class: 'card' }, h('h2', { text: t('adm.health') }), h('div', { class: 'muted small', role: 'status', text: t('common.loading') }));
  const integ = h('div', { class: 'card' });
  const sec = h('div', { class: 'card' });
  const deletedBox = h('div', { class: 'card' });
  const tools = h('div', { class: 'card' });

  // ---------- 1) صحة النظام ----------
  async function loadHealth() {
    try {
      const d = await adminHealth(); const q = await pendingCount();
      const lastSnap = d.last_snapshot; const lastLocal = lastBackup();
      const newest = [lastSnap, lastLocal].filter(Boolean).sort().pop();
      const stale = !newest || (Date.now() - new Date(newest).getTime()) > STALE_DAYS * 864e5;
      health.replaceChildren(h('h2', { text: t('adm.health') }),
        h('div', { class: 'grid cols-2' },
          stat(t('adm.dbSize'), mb(d.db_size)), stat(t('adm.pending'), q, q > 0),
          stat(t('adm.lastSnap'), fmtDT(lastSnap)), stat(t('adm.lastLocal'), fmtDT(lastLocal))),
        stale ? h('div', { class: 'err', role: 'alert', text: t('adm.backupStale') }) : null,
        h('h3', { text: t('adm.counts') }),
        h('div', { class: 'grid cols-2' }, Object.entries(d.counts).map(([k, v]) => stat(t(`adm.c.${k}`), v))),
        h('p', { class: 'muted small', text: `${t('adm.version')}: ${(await appVersion()) ?? '—'} · ${navigator.onLine ? t('adm.online') : t('adm.offlineNow')}` }));
      drawSecurity(d);
    } catch (e) { health.replaceChildren(h('h2', { text: t('adm.health') }), h('div', { class: 'err', text: errMsg(e) })); }
  }
  async function appVersion() { try { return (await caches.keys()).find((k) => k.startsWith('app-')) ?? null; } catch { return null; } }

  // ---------- 2) فحص السلامة ----------
  const runBtn = h('button', { class: 'btn primary', type: 'button', text: t('adm.runCheck') });
  const integOut = h('div', { role: 'status' });
  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true; integOut.replaceChildren(h('div', { class: 'muted small', text: t('common.loading') }));
    try {
      const r = await checkIntegrity(); let total = 0;
      const sections = INTEGRITY.map(([k, cols]) => {
        const rows = r[k] ?? []; total += rows.length; if (!rows.length) return null;
        return h('details', { open: true }, h('summary', {}, h('strong', { text: `${t(`adm.i.${k}`)} (${rows.length}${rows.length >= 50 ? '+' : ''})` })),
          h('p', { class: 'muted small', text: t(`adm.ih.${k}`) }),
          h('ul', { class: 'small', style: 'padding-inline-start:18px' }, rows.map((x) => h('li', { text: cols.map((c) => `${c}: ${x[c]}`).join(' · ') }))));
      });
      integOut.replaceChildren(total === 0 ? h('div', { class: 'pos', text: `✓ ${t('adm.allGood')} (${fmtDT(r.checked_at)})` }) : h('div', {}, h('div', { class: 'neg', text: t('adm.issuesFound') }), ...sections));
    } catch (e) { integOut.replaceChildren(h('div', { class: 'err', text: errMsg(e) })); } finally { runBtn.disabled = false; }
  });
  integ.append(h('h2', { text: t('adm.integrity') }), h('p', { class: 'muted small', text: t('adm.integrityDesc') }), runBtn, integOut);

  // ---------- 3) أمان الحساب ----------
  const outBtn = h('button', { class: 'btn danger', type: 'button', text: t('adm.signOutAll') });
  outBtn.addEventListener('click', async () => {
    if (!await confirmModal(t('adm.signOutAllConfirm'), t('adm.signOutAll'), t('common.cancel'))) return;
    outBtn.disabled = true;
    try { await signOutEverywhere(); location.hash = '#/login'; location.reload(); }
    catch (e) { toast(errMsg(e), 'error'); outBtn.disabled = false; }
  });
  function drawSecurity(d) {
    sec.replaceChildren(h('h2', { text: t('adm.security') }),
      h('div', { class: 'trow' }, h('span', { text: t('adm.email') }), h('strong', { dir: 'ltr', text: d.email ?? '—' })),
      h('div', { class: 'trow' }, h('span', { text: t('adm.lastLogin') }), h('span', { text: fmtDT(d.last_sign_in) })),
      h('p', { class: 'muted small', text: t('adm.passHint') }),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/settings', text: t('adm.changePass') }), outBtn));
  }
  sec.append(h('h2', { text: t('adm.security') }), h('div', { class: 'muted small', text: t('common.loading') }));

  // ---------- 4) المحذوف ناعماً ----------
  async function loadDeleted() {
    try {
      const d = await listDeleted(); const rows = [...d.products.map((x) => ({ ...x, table: 'products' })), ...d.parties.map((x) => ({ ...x, table: 'parties' }))];
      deletedBox.replaceChildren(h('h2', { text: t('adm.deleted') }), h('p', { class: 'muted small', text: t('adm.deletedDesc') }),
        rows.length ? h('div', {}, rows.map((x) => {
          const b = h('button', { class: 'btn', type: 'button', text: t('adm.restore') });
          b.addEventListener('click', async () => {
            b.disabled = true;
            try { await restoreDeleted(x.table, x.id); toast(t('adm.restored')); await loadDeleted(); await loadHealth(); }
            catch (e) { toast(e.code === '23505' ? t('adm.restoreConflict') : errMsg(e), 'error'); b.disabled = false; }
          });
          return h('div', { class: 'row between', style: 'padding:6px 0;border-bottom:1px solid var(--border)' },
            h('span', {}, h('span', { class: 'badge', text: t(x.table === 'products' ? 'adm.kind.product' : 'adm.kind.party') }), ` ${x.name} `, h('span', { class: 'muted small', text: fmtDT(x.deleted_at) })), b);
        })) : h('div', { class: 'muted', text: t('adm.noneDeleted') }));
    } catch (e) { deletedBox.replaceChildren(h('h2', { text: t('adm.deleted') }), h('div', { class: 'err', text: errMsg(e) })); }
  }

  // ---------- 5) أدوات ----------
  const csvBtn = h('button', { class: 'btn', type: 'button', text: t('adm.auditCsv') });
  csvBtn.addEventListener('click', async () => {
    csvBtn.disabled = true;
    try { downloadCSV(await auditCsvRows(), `audit-log-${new Date().toISOString().slice(0, 10)}.csv`); }
    catch (e) { toast(errMsg(e), 'error'); } finally { csvBtn.disabled = false; }
  });
  tools.append(h('h2', { text: t('adm.tools') }),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/backup', text: t('nav.backup') }), h('a', { class: 'btn', href: '#/audit', text: t('nav.audit') }), csvBtn));

  root.append(h('div', { class: 'page-enter' }, h('h1', { text: t('nav.admin') }), err, health, integ, sec, mfaCard(), deletedBox, tools, purgeCard()));
  await Promise.all([loadHealth(), loadDeleted()]);
}
