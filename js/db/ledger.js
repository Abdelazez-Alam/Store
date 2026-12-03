import { supabase } from '../supabase.js';
import { cached } from '../offline/cache.js';
import { dayStartISO, dayEndISO } from '../utils/dates.js';

export async function listMovements({ productId, type, from, to, limit = 100, offset = 0 } = {}) {
  const key = `mov:${[productId, type, from, to, limit, offset].join('|')}`;
  return cached(key, async () => {
    let q = supabase.from('stock_movements').select('*').order('created_at', { ascending: false }).range(offset, offset + limit - 1);
    if (productId) q = q.eq('product_id', productId);
    if (type) q = q.eq('type', type);
    if (from) q = q.gte('created_at', dayStartISO(from));
    if (to) q = q.lte('created_at', dayEndISO(to));
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  });
}
