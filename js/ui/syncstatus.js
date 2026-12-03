import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { openModal, confirmModal } from './modal.js';
import { money } from '../utils/format.js';
import { computeTotals } from '../utils/calc.js';
import { onStatus, syncNow, retryItem } from '../offline/sync.js';
import { listQueue, removeItem } from '../offline/queue.js';
import { onLeave } from '../router.js';

// شريط حالة الاتصال والمزامنة (يظهر أعلى كل صفحة). الضغط عليه يفتح مركز المزامنة.
export function mountStatus() {
  const dot = h('i');
  const label = h('span');
  const pill = h('button', { class: 'status-pill', type: 'button', onclick: openCenter }, dot, label);

  let snap = { pending: 0, failed: 0, syncing: false };
  const draw = () => {
    const online = navigator.onLine;
    let text = t(online ? 'status.online' : 'status.offline');
    let cls = online ? 'ok' : 'off';
    if (snap.syncing) { text = t('sync.syncing'); cls = 'busy'; }
    else if (snap.failed) { text = `${t('sync.failed')}: ${snap.failed}`; cls = 'bad'; }
    else if (snap.pending) { text = `${t('sync.pending')}: ${snap.pending}`; cls = 'off'; }
    else if (!online) text = `${t('status.offline')} — ${t('sync.workOffline')}`;
    label.textContent = text;
    pill.className = `status-pill ${cls}`;
    pill.setAttribute('role', 'status');
  };
  const un = onStatus((s) => { snap = s; draw(); });
  window.addEventListener('online', draw); window.addEventListener('offline', draw);
  onLeave(() => { un(); window.removeEventListener('online', draw); window.removeEventListener('offline', draw); });
  draw();
  return h('div', { class: 'statusbar' }, pill);
}

const totalOf = (p) => computeTotals(p.items.map((i) => ({ qty: i.qty, price: i.unit_price, disc: i.discount || 0 })), p.discount || 0, p.tax_rate || 0).total;

export async function openCenter() {
  const cur = state.settings?.currency ?? 'EGP';
  const list = h('div');
  const syncBtn = h('button', { class: 'btn primary', type: 'button', text: t('sync.now'), onclick: async () => { await syncNow({ retryFailed: false }); } });
  const m = openModal(t('sync.center'), h('div', {}, list, h('div', { class: 'row', style: 'margin-top:12px' }, syncBtn)));

  async function draw() {
    const q = await listQueue();
    syncBtn.disabled = !navigator.onLine || !q.some((i) => i.status === 'pending');
    if (!q.length) { list.replaceChildren(h('div', { class: 'empty', text: t('sync.empty') })); return; }
    list.replaceChildren(...q.map((it) => h('div', { class: `card qitem ${it.status}` },
      h('div', { class: 'row between' },
        h('strong', { text: `${t(`inv.type.${it.payload.type}`)} · ${money(totalOf(it.payload), cur)}` }),
        h('span', { class: `badge ${it.status === 'failed' ? 'low' : ''}`, text: t(it.status === 'failed' ? 'sync.failedOne' : 'sync.pendingOne') })),
      h('div', { class: 'muted small', text: new Date(it.created).toLocaleString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB') }),
      it.error ? h('div', { class: 'err', text: errText(it.error) }) : null,
      h('div', { class: 'row' },
        it.status === 'failed' ? h('button', { class: 'btn sm', type: 'button', text: t('sync.retry'), onclick: () => retryItem(it.client_uuid) }) : null,
        h('button', { class: 'btn sm danger', type: 'button', text: t('sync.discard'), onclick: async () => {
          if (await confirmModal(t('sync.confirmDiscard'), t('sync.discard'), t('common.cancel'))) await removeItem(it.client_uuid);
        } })))));
  }
  const un = onStatus(draw);
  m.el.addEventListener('close', un);
}

function errText(raw) {
  const key = ['insufficient_stock', 'party_required_for_credit', 'return_exceeds_original', 'invalid_paid_amount', 'product_not_found']
    .find((k) => raw.startsWith(k));
  const detail = raw.includes(':') ? `: ${raw.split(':').slice(1).join(':').trim()}` : '';
  return key ? t(`err.${key}`) + detail : t('common.error');
}
