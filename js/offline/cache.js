import { tx } from './idb.js';
import { isNetworkError } from './net.js';

// يجلب من الخادم ويحفظ نسخة؛ عند انقطاع الإنترنت يرجع آخر نسخة محفوظة.
export async function cached(key, fetcher) {
  try {
    const value = await fetcher();
    if (value != null) putCache(key, value);
    return value;
  } catch (e) {
    if (isNetworkError(e)) {
      try {
        const hit = await tx('cache', 'readonly', (s) => s.get(key));
        if (hit) return hit.value;
      } catch { /* ignore */ }
    }
    throw e;
  }
}

export async function clearCache() {
  try { await tx('cache', 'readwrite', (s) => s.clear()); } catch { /* ignore */ }
}

export function putCache(key, value) {
  return tx('cache', 'readwrite', (s) => s.put({ key, value, at: Date.now() })).catch(() => {});
}
