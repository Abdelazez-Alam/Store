import { listQueue, updateItem, removeItem, queueEvents } from './queue.js';
import { isNetworkError, isAuthError } from './net.js';
import { postInvoiceRpc } from '../db/rpc.js';

let syncing = false;
let stoppedByNetwork = false;
let retryTimer = null;
let snapshot = { pending: 0, failed: 0, syncing: false };
const listeners = new Set();

async function refresh() {
  const q = await listQueue();
  snapshot = { pending: q.filter((i) => i.status === 'pending').length, failed: q.filter((i) => i.status === 'failed').length, syncing };
  listeners.forEach((f) => f(snapshot));
}
queueEvents.addEventListener('change', refresh);

export function onStatus(fn) { listeners.add(fn); fn(snapshot); refresh(); return () => listeners.delete(fn); }

async function run(retryFailed) {
  const q = await listQueue();
  let synced = 0;
  stoppedByNetwork = false;
  for (const it of q) {
    if (it.status === 'failed' && !retryFailed) continue;
    try {
      await postInvoiceRpc(it.payload); // نفس client_uuid: إعادة الإرسال آمنة (الخادم يتجاهل المكرر)
      await removeItem(it.client_uuid);
      synced++;
    } catch (e) {
      if (isNetworkError(e) || isAuthError(e)) { stoppedByNetwork = true; break; } // نوقف ونعيد لاحقاً، ولا نعلّم الفاتورة فاشلة
      await updateItem({ ...it, status: 'failed', error: String(e.message ?? '').slice(0, 200), attempts: it.attempts + 1 });
    }
  }
  return synced;
}

export async function syncNow({ retryFailed = false } = {}) {
  if (syncing || !navigator.onLine) return 0;
  syncing = true; await refresh();
  let synced = 0;
  try {
    if (navigator.locks) await navigator.locks.request('sales-sync', { ifAvailable: true }, async (lock) => { if (lock) synced = await run(retryFailed); });
    else synced = await run(retryFailed);
  } finally { syncing = false; await refresh(); }
  if (synced) window.dispatchEvent(new CustomEvent('app:synced', { detail: synced }));
  // انقطاع عابر أثناء الإرسال: نعيد المحاولة بعد 5 ثوانٍ دون انتظار المؤقّت الدوري
  if (stoppedByNetwork && snapshot.pending && navigator.onLine && !retryTimer) {
    retryTimer = setTimeout(() => { retryTimer = null; syncNow(); }, 5000);
  }
  return synced;
}

export async function retryItem(id) {
  const q = await listQueue(); const it = q.find((x) => x.client_uuid === id);
  if (it) await updateItem({ ...it, status: 'pending', error: null });
  return syncNow();
}

let timer = null;
export function startAutoSync() {
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  if (!timer) timer = setInterval(() => { if (snapshot.pending) syncNow(); }, 45000);
  syncNow();
}
