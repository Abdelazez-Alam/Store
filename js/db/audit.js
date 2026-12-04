import { supabase } from '../supabase.js';

export const AUDIT_PAGE = 50;
// قراءة فقط: سجل التدقيق يُكتب بالـ triggers في قاعدة البيانات ولا يمكن تعديله من الواجهة.
export async function listAudit({ table = '', page = 0 } = {}) {
  let q = supabase.from('audit_log').select('id, table_name, op, row_id, old_data, new_data, created_at')
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(page * AUDIT_PAGE, page * AUDIT_PAGE + AUDIT_PAGE - 1);
  if (table) q = q.eq('table_name', table);
  const { data, error } = await q;
  if (error) { const e = new Error(error.message || 'db_error'); e.code = error.code; throw e; }
  return data;
}
