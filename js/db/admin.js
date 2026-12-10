import { supabase } from '../supabase.js';
import { fetchAll } from './paged.js';
import { clearCache } from '../offline/cache.js';

const dbErr = (error) => { const e = new Error(error.message || 'db_error'); e.code = error.code; return e; };

export async function adminHealth() {
  const { data, error } = await supabase.rpc('admin_health');
  if (error) throw dbErr(error); return data;
}
export async function checkIntegrity() {
  const { data, error } = await supabase.rpc('check_integrity');
  if (error) throw dbErr(error); return data;
}
// المحذوف ناعماً (منتجات/أطراف) للاسترجاع
export async function listDeleted() {
  const [p, c] = await Promise.all([
    supabase.from('products').select('id, name, barcode, sku, deleted_at').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(200),
    supabase.from('parties').select('id, name, kind, deleted_at').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(200),
  ]);
  if (p.error) throw dbErr(p.error); if (c.error) throw dbErr(c.error);
  return { products: p.data, parties: c.data };
}
export async function restoreDeleted(table, id) {
  if (!['products', 'parties'].includes(table)) throw new Error('bad_table');
  const { error } = await supabase.from(table).update({ deleted_at: null, is_active: true }).eq('id', id);
  if (error) throw dbErr(error);
  await clearCache();
}
export async function auditCsvRows() {
  const rows = await fetchAll((from, to) => supabase.from('audit_log')
    .select('id, created_at, table_name, op, row_id, old_data, new_data').order('id', { ascending: true }).range(from, to));
  return [['id', 'created_at', 'table', 'op', 'row_id', 'old_data', 'new_data'],
    ...rows.map((r) => [r.id, r.created_at, r.table_name, r.op, r.row_id, r.old_data ? JSON.stringify(r.old_data) : '', r.new_data ? JSON.stringify(r.new_data) : ''])];
}
// تسجيل الخروج من كل الأجهزة (يلغي كل رموز التحديث على الخادم)
export async function signOutEverywhere() {
  const { error } = await supabase.auth.signOut({ scope: 'global' });
  if (error) throw dbErr(error);
}
