import { supabase } from '../supabase.js';
import { clearCache } from '../offline/cache.js';
import { exportAll, createSnapshot, pendingCount } from './backup.js';

const fail = (m) => new Error(m);
import { isNetworkError } from '../offline/net.js';
const code = (error) => (isNetworkError(error) ? 'offline' : String(error?.message || 'failed').split(':')[0].trim());

// حذف فاتورة واحدة: الخادم يعكس المخزون وأرصدة الطرف ويسجّل العملية في audit_log.
export async function deleteInvoice(id) {
  if (!navigator.onLine) throw fail('offline');
  const { error } = await supabase.rpc('delete_invoice', { p_id: id });
  if (error) { const e = fail(String(error.message || 'failed')); e.code = code(error); throw e; }
  await clearCache();
}

// مسح سجلات كاملة. نأخذ نسخة أمان تلقائية داخل Supabase قبل التنفيذ ليمكن التراجع بالاستعادة.
export async function purgeHistory({ sales, purchases, stock, zero }, { onStep } = {}) {
  if (!navigator.onLine) throw fail('offline');
  if (await pendingCount()) throw fail('pending_queue');
  onStep?.('safety');
  await createSnapshot(await exportAll(), 'auto: before purge');
  onStep?.('purge');
  const { data, error } = await supabase.rpc('purge_history', { p_sales: !!sales, p_purchases: !!purchases, p_stock: !!stock, p_zero_stock: !!zero });
  if (error) { const e = fail(String(error.message || 'failed')); e.code = code(error); throw e; }
  await clearCache();
  return data;
}
