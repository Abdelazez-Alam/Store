import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { toast } from '../ui/toast.js';
import { confirmModal } from '../ui/modal.js';
import { downloadBlob } from '../utils/csv.js';
import { isNetworkError } from '../offline/net.js';
import {
  exportAll, backupBlob, backupFileName, markBackupDone, lastBackup, parseBackupFile, verifyBackup,
  restoreBackup, createSnapshot, listSnapshots, getSnapshot, deleteSnapshot,
} from '../db/backup.js';
import { purgeHistory } from '../db/history.js';

const TABLE_KEYS = ['categories', 'parties', 'products', 'invoices', 'invoice_items', 'stock_movements', 'payments', 'expenses'];
const CONFIRM_WORD = () => t('bak.confirmWord');

function msg(e) {
  const m = String(e?.message ?? '');
  const known = ['offline', 'pending_queue', 'invalid_backup', 'inconsistent', 'too_large', 'bad_json', 'no_file', 'not_authenticated', 'backup_too_large'];
  if (known.includes(m)) return t(`bak.err.${m}`);
  return isNetworkError(e) || !navigator.onLine ? t('bak.err.offline') : t('bak.err.generic');
}
const fmtDate = (s) => (s ? new Date(s).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB') : t('bak.never'));

export async function render(root) {
  const err = h('div', { class: 'err', role: 'alert' });
  const lastEl = h('span', { class: 'muted small' });
  const progress = h('div', { class: 'muted small', role: 'status' });
  const setLast = () => { lastEl.textContent = `${t('bak.last')}: ${fmtDate(lastBackup())}`; };
  const fail = (e) => { err.textContent = msg(e); progress.textContent = ''; };
  const reportBox = h('div');

  const report = (v) => {
    const bad = v.errors.map((c) => t(`bak.chk.${c.split(':')[0]}`) + (c.includes(':') ? ` (${c.split(':')[1]})` : ''));
    reportBox.replaceChildren(h('div', { class: `card ${v.ok ? 'ok-box' : 'err-box'}` },
      h('strong', { text: v.ok ? `✔ ${t('bak.verified')}` : `✖ ${t('bak.notVerified')}` }),
      v.ok ? null : h('ul', {}, bad.map((x) => h('li', { text: x }))),
      h('div', { class: 'small muted', style: 'margin-top:8px' }, TABLE_KEYS.map((k) => h('span', { class: 'badge', style: 'margin:2px', text: `${t(`bak.t.${k}`)}: ${v.counts[k] ?? 0}` })))));
  };

  // ---------- 1) تصدير ----------
  const exportBtn = h('button', { class: 'btn primary', type: 'button', text: t('bak.export') });
  exportBtn.addEventListener('click', async () => {
    err.textContent = ''; exportBtn.disabled = true;
    try {
      const b = await exportAll((tbl) => { progress.textContent = `${t('bak.reading')}: ${t(`bak.t.${tbl}`)}`; });
      downloadBlob(backupBlob(b), backupFileName()); markBackupDone(); setLast();
      progress.textContent = `${t('bak.exported')} · SHA-256: ${b.checksum.value.slice(0, 12)}…`;
    } catch (e) { fail(e); } finally { exportBtn.disabled = false; }
  });

  // ---------- 2) استعادة من ملف ----------
  let loaded = null;
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'input', 'aria-label': t('bak.pick') });
  const word = h('input', { class: 'input', placeholder: CONFIRM_WORD(), autocomplete: 'off', 'aria-label': t('bak.typeConfirm') });
  const restoreBtn = h('button', { class: 'btn danger', type: 'button', text: t('bak.restore'), disabled: true });
  const sync = () => { restoreBtn.disabled = !(loaded?.v.ok && word.value.trim() === CONFIRM_WORD()); };
  word.addEventListener('input', sync);

  fileIn.addEventListener('change', async () => {
    err.textContent = ''; loaded = null; reportBox.replaceChildren(); sync();
    const f = fileIn.files?.[0]; if (!f) return;
    try { const b = await parseBackupFile(f); const v = await verifyBackup(b); loaded = { b, v }; report(v); sync(); } catch (e) { fail(e); }
  });

  async function doRestore(b, label) {
    err.textContent = '';
    if (!await confirmModal(`${t('bak.confirmRestore')}\n${label}`, t('bak.restore'), t('common.cancel'))) return;
    restoreBtn.disabled = true;
    try {
      const counts = await restoreBackup(b, { onStep: (s) => { progress.textContent = t(`bak.step.${s}`); } });
      progress.textContent = `${t('bak.restored')} (${Object.values(counts).reduce((a, n) => a + n, 0)})`;
      toast(t('bak.restored')); setTimeout(() => { location.hash = '#/'; location.reload(); }, 1200);
    } catch (e) { fail(e); if (e.errors) report({ ok: false, errors: e.errors, counts: {} }); sync(); }
  }
  restoreBtn.addEventListener('click', () => loaded && doRestore(loaded.b, fileIn.files[0]?.name ?? ''));

  // ---------- 3) لقطات Supabase ----------
  const snapList = h('div', { class: 'grid' });
  const snapLabel = h('input', { class: 'input', maxLength: 120, placeholder: t('bak.snapLabel'), 'aria-label': t('bak.snapLabel') });
  const snapBtn = h('button', { class: 'btn', type: 'button', text: t('bak.snapCreate') });

  async function loadSnaps() {
    try {
      const rows = await listSnapshots();
      snapList.replaceChildren(...(rows.length ? rows.map((s) => h('div', { class: 'card' },
        h('div', { class: 'row between' }, h('strong', { text: s.label || t('bak.snapNoLabel') }), h('span', { class: 'muted small', text: fmtDate(s.created_at) })),
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'btn sm', type: 'button', text: t('bak.download'), onclick: async () => {
            try { downloadBlob(backupBlob(await getSnapshot(s.id)), backupFileName(new Date(s.created_at))); } catch (e) { fail(e); } } }),
          h('button', { class: 'btn sm danger', type: 'button', text: t('bak.restore'), onclick: async () => {
            try { const b = await getSnapshot(s.id); const v = await verifyBackup(b); if (!v.ok) { report(v); fail(new Error('invalid_backup')); return; } await doRestore(b, s.label || fmtDate(s.created_at)); } catch (e) { fail(e); } } }),
          h('button', { class: 'btn sm', type: 'button', text: t('common.remove'), onclick: async () => {
            if (!await confirmModal(t('bak.confirmDelSnap'), t('common.remove'), t('common.cancel'))) return;
            try { await deleteSnapshot(s.id); await loadSnaps(); } catch (e) { fail(e); } } }))))
        : [h('div', { class: 'card empty', text: t('bak.snapEmpty') })]));
    } catch (e) { snapList.replaceChildren(h('div', { class: 'card empty', text: msg(e) })); }
  }
  snapBtn.addEventListener('click', async () => {
    err.textContent = ''; snapBtn.disabled = true;
    try {
      const b = await exportAll((tbl) => { progress.textContent = `${t('bak.reading')}: ${t(`bak.t.${tbl}`)}`; });
      await createSnapshot(b, snapLabel.value.trim().slice(0, 120)); snapLabel.value = '';
      progress.textContent = t('bak.snapDone'); toast(t('bak.snapDone')); await loadSnaps();
    } catch (e) { fail(e); } finally { snapBtn.disabled = false; }
  });

  // ---------- 4) مسح السجلات (خطر) ----------
  const purgeErr = h('div', { class: 'err', role: 'alert' });
  const purgeProgress = h('div', { class: 'muted small', role: 'status' });
  const chk = (key) => { const el = h('input', { type: 'checkbox', id: `pg-${key}` }); return el; };
  const cb = { sales: chk('sales'), purchases: chk('purchases'), stock: chk('stock'), zero: chk('zero') };
  const purgeWord = h('input', { class: 'input', autocomplete: 'off', placeholder: t('bak.purgeWord'), 'aria-label': t('bak.purgeWord') });
  const purgeBtn = h('button', { class: 'btn danger', type: 'button', text: t('bak.purgeBtn'), disabled: true });
  const syncPurge = () => {
    cb.zero.disabled = !cb.stock.checked; if (!cb.stock.checked) cb.zero.checked = false;
    purgeBtn.disabled = !((cb.sales.checked || cb.purchases.checked || cb.stock.checked) && purgeWord.value.trim() === t('bak.purgeWord'));
  };
  Object.values(cb).forEach((el) => el.addEventListener('change', syncPurge)); purgeWord.addEventListener('input', syncPurge); syncPurge();
  const opt = (key, label, hint) => h('label', { class: 'check', for: `pg-${key}`, style: 'display:flex;gap:8px;align-items:flex-start;margin:8px 0' },
    cb[key], h('span', {}, h('strong', { text: label }), h('div', { class: 'muted small', text: hint })));
  purgeBtn.addEventListener('click', async () => {
    purgeErr.textContent = '';
    const sel = { sales: cb.sales.checked, purchases: cb.purchases.checked, stock: cb.stock.checked, zero: cb.zero.checked };
    const names = [sel.sales && t('bak.p.sales'), sel.purchases && t('bak.p.purchases'), sel.stock && t('bak.p.stock'), sel.zero && t('bak.p.zero')].filter(Boolean).join('، ');
    if (!await confirmModal(`${t('bak.purgeConfirm')}\n${names}`, t('bak.purgeBtn'), t('common.cancel'))) return;
    purgeBtn.disabled = true;
    try {
      const r = await purgeHistory(sel, { onStep: (s) => { purgeProgress.textContent = t(`bak.pstep.${s}`); } });
      purgeProgress.textContent = `${t('bak.purged')} (${t('bak.p.inv')}: ${r?.invoices ?? 0} · ${t('bak.p.mov')}: ${r?.movements ?? 0})`;
      toast(t('bak.purged')); setTimeout(() => { location.hash = '#/'; location.reload(); }, 1500);
    } catch (e) {
      purgeProgress.textContent = '';
      const k = String(e?.code ?? e?.message ?? '');
      purgeErr.textContent = ['offline', 'pending_queue'].includes(k) ? t(`bak.err.${k}`) : t('bak.err.generic');
      syncPurge();
    }
  });

  setLast();
  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.backup') }), err,
    h('div', { class: 'card' }, h('h2', { text: t('bak.exportTitle') }), h('p', { class: 'muted small', text: t('bak.exportDesc') }),
      h('div', { class: 'row' }, exportBtn, lastEl), progress),
    h('div', { class: 'card' }, h('h2', { text: t('bak.restoreTitle') }), h('p', { class: 'muted small', text: t('bak.restoreDesc') }),
      h('div', { class: 'field' }, fileIn), reportBox,
      h('div', { class: 'field' }, h('label', { text: `${t('bak.typeConfirm')}: ${CONFIRM_WORD()}` }), word), restoreBtn),
    h('div', { class: 'card' }, h('h2', { text: t('bak.snapTitle') }), h('p', { class: 'muted small', text: t('bak.snapDesc') }),
      h('div', { class: 'row' }, snapLabel, snapBtn)),
    snapList,
    h('div', { class: 'card danger-zone', style: 'border:1px solid var(--danger, #c0392b)' },
      h('h2', { text: t('bak.purgeTitle') }), h('p', { class: 'muted small', text: t('bak.purgeDesc') }),
      opt('sales', t('bak.p.sales'), t('bak.pd.sales')), opt('purchases', t('bak.p.purchases'), t('bak.pd.purchases')),
      opt('stock', t('bak.p.stock'), t('bak.pd.stock')), opt('zero', t('bak.p.zero'), t('bak.pd.zero')),
      purgeErr, h('div', { class: 'field' }, h('label', { text: `${t('bak.typeConfirm')}: ${t('bak.purgeWord')}` }), purgeWord), purgeBtn, purgeProgress)));
  await loadSnaps();
}
