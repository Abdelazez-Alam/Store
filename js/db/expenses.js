import { supabase } from '../supabase.js';
import { cached } from '../offline/cache.js';

export async function listExpenses(from, to) {
  return cached(`expenses:${from}:${to}`, async () => {
    const { data, error } = await supabase.from('expenses').select('*')
      .gte('expense_date', from).lte('expense_date', to).order('expense_date', { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return data;
  });
}
export async function addExpense(row) {
  const { data, error } = await supabase.from('expenses').insert(row).select().single();
  if (error) throw new Error(error.message);
  return data;
}
export async function deleteExpense(id) {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
