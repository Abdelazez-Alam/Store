import { supabase } from '../supabase.js';
import { cached } from '../offline/cache.js';
import { fetchAll } from './paged.js';

const fail = (error) => { const e = new Error(error.message || 'db_error'); e.code = error.code; throw e; };
const num = (v) => Number(v) || 0;

export async function dailySummary(from, to) {
  const rows = await cached(`daily:${from}:${to}`, async () => {
    const { data, error } = await supabase.from('v_daily_summary').select('*').gte('day', from).lte('day', to).order('day');
    if (error) fail(error);
    return data;
  });
  return rows.map((r) => ({ day: r.day, sales: num(r.sales_net), purchases: num(r.purchases_net), profit: num(r.gross_profit), count: num(r.sales_count) }));
}

// مجموع المصروفات في فترة (يُجمَّع في الجهاز بقراءة كل الصفحات)
export async function expensesTotal(from, to) {
  const rows = await cached(`exp-total:${from}:${to}`, async () => {
    return fetchAll((a, b) => supabase.from('expenses').select('amount').gte('expense_date', from).lte('expense_date', to).order('id').range(a, b));
  });
  return rows.reduce((a, r) => a + num(r.amount), 0);
}
