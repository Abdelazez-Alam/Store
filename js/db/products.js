import { supabase } from '../supabase.js';
import { cached } from '../offline/cache.js';
import { listQueue } from '../offline/queue.js';
import { fetchAll } from './paged.js';

// كل الاستعلامات عبر Supabase client (معاملات مرتبطة) = لا حقن SQL.
function fail(error) {
  const e = new Error(error.message || 'db_error');
  e.code = error.code;
  throw e;
}

// الفواتير المعلّقة محلياً لم تصل للخادم بعد: نطبّق أثرها على المخزون المعروض فقط
const SIGN = { sale: -1, purchase: 1, sale_return: 1, purchase_return: -1 };
async function withPendingStock(products) {
  const delta = new Map();
  for (const it of await listQueue()) {
    if (it.status !== 'pending') continue;
    for (const line of it.payload.items) delta.set(line.product_id, (delta.get(line.product_id) ?? 0) + SIGN[it.payload.type] * Number(line.qty));
  }
  if (!delta.size) return products;
  return products.map((p) => (p.track_stock && delta.has(p.id) ? { ...p, stock_qty: Number(p.stock_qty) + delta.get(p.id) } : p));
}

export async function listProducts() {
  const rows = await cached('products', async () => {
    return fetchAll((a, b) => supabase.from('products').select('*').is('deleted_at', null).order('name').order('id').range(a, b));
  });
  return withPendingStock(rows);
}

export async function listCategories() {
  return cached('categories', async () => {
    const { data, error } = await supabase.from('categories').select('*').order('name');
    if (error) fail(error);
    return data;
  });
}

export async function addCategory(name) {
  const { data, error } = await supabase.from('categories').insert({ name }).select().single();
  if (error) fail(error);
  return data;
}

export async function renameCategory(id, name) {
  const { error } = await supabase.from('categories').update({ name }).eq('id', id);
  if (error) fail(error);
}

export async function deleteCategory(id) {
  const { error } = await supabase.from('categories').delete().eq('id', id);
  if (error) fail(error);
}

// إنشاء منتج + رصيد افتتاحي (يسجَّل في سجل الحركات عبر adjust_stock)
export async function createProduct(payload, openingQty) {
  const { data, error } = await supabase.from('products').insert(payload).select().single();
  if (error) fail(error);
  if (payload.track_stock && openingQty > 0) {
    const { error: e2 } = await supabase.rpc('adjust_stock', {
      p_product_id: data.id, p_new_qty: openingQty, p_reason: 'opening',
      p_unit_cost: payload.avg_cost, p_opening: true,
    });
    if (e2) fail(e2);
  }
  return data;
}

export async function updateProduct(id, patch) {
  const { data, error } = await supabase.from('products').update(patch).eq('id', id).select().single();
  if (error) fail(error);
  return data;
}

export async function deleteProduct(id) {
  const { error } = await supabase.from('products').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', id);
  if (error) fail(error);
}

export async function adjustStock(productId, newQty, reason) {
  const { error } = await supabase.rpc('adjust_stock', {
    p_product_id: productId, p_new_qty: newQty, p_reason: reason, p_unit_cost: null, p_opening: false,
  });
  if (error) fail(error);
}
