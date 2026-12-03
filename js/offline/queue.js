import { tx } from './idb.js';

const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('sales-queue') : null;
export const queueEvents = new EventTarget();
const emit = (broadcast = true) => {
  queueEvents.dispatchEvent(new Event('change'));
  if (broadcast && bc) bc.postMessage('changed');
};
if (bc) bc.onmessage = () => emit(false);

export async function enqueue(payload) {
  const item = { client_uuid: payload.client_uuid, payload, created: Date.now(), status: 'pending', error: null, attempts: 0 };
  await tx('queue', 'readwrite', (s) => s.put(item));
  emit();
  return item;
}

export async function listQueue() {
  try {
    const all = (await tx('queue', 'readonly', (s) => s.getAll())) ?? [];
    return all.sort((a, b) => a.created - b.created);
  } catch { return []; }
}

export async function updateItem(item) { await tx('queue', 'readwrite', (s) => s.put(item)); emit(); }
export async function removeItem(id) { await tx('queue', 'readwrite', (s) => s.delete(id)); emit(); }
