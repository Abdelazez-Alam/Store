import { supabase } from '../supabase.js';
import { postInvoiceRpc } from './rpc.js';
import { enqueue, listQueue } from '../offline/queue.js';
import { syncNow } from '../offline/sync.js';
import { isNetworkError } from '../offline/net.js';
import { cached } from '../offline/cache.js';
import { dayStartISO, dayEndISO } from '../utils/dates.js';

// نقطة الإرسال الوحيدة للفواتير: مباشرة إن أمكن، وإلا إلى الطابور المحلي (تُزامَن تلقائياً لاحقاً).
// تُرجع { queued: boolean }. أخطاء العمل (نقص مخزون...) تُرمى كما هي ولا تُخزَّن.
export async function submitInvoice(payload) {
  if (navigator.onLine) {
    await syncNow(); // نفرّغ الطابور أولاً للحفاظ على ترتيب الفواتير
    const pending = (await listQueue()).some((i) => i.status === 'pending');
    if (!pending) {
      try { const id = await postInvoiceRpc(payload); return { queued: false, id }; }
      catch (e) { if (!isNetworkError(e)) throw e; }
    }
  }
  await enqueue(payload); // العميل uuid نفسه: لو وصل الطلب فعلاً ثم ضاع الرد، الخادم يتجاهل المكرر
  syncNow();
  return { queued: true };
}

// يحوّل رسائل الخادم إلى مفاتيح ترجمة مفهومة
export function errorKey(e) {
  const m = String(e?.message ?? '');
  const known = ['insufficient_stock', 'party_required_for_credit', 'return_exceeds_original',
    'invalid_paid_amount', 'invalid_discount', 'invalid_item', 'invalid_party', 'product_not_found'];
  const hit = known.find((k) => m.startsWith(k));
  if (hit) return `err.${hit}`;
  return isNetworkError(e) ? 'err.offline' : 'common.error';
}
export function errorDetail(e) {
  const m = String(e?.message ?? '');
  return m.includes(':') ? m.split(':').slice(1).join(':').trim() : '';
}

const LIKE_SAFE = (q) => String(q).replace(/[%_\\,()*]/g, ' ').trim().slice(0, 60);
const dayStart = (d) => new Date(`${d}T00:00:00`).toISOString();
const dayEnd = (d) => new Date(`${d}T23:59:59.999`).toISOString();

// بحث متقدم: كل المرشحات تُطبَّق على الخادم (معاملات مرتبطة). partyIds = عملاء/موردون مطابقون للنص المكتوب.
const likeEscape = (v) => String(v).replace(/[\\%_]/g, (c) => `\\${c}`);

// f: { from, to, status, type, number, partyIds, minTotal, maxTotal, minProfit, maxProfit } (كلها اختيارية)
export async function listInvoices(types, f = {}, limit = 200) {
  return cached(`invoices:${types.join(',')}:${JSON.stringify(f)}`, async () => {
    let q = supabase.from('invoices').select('*').in('type', types).order('created_at', { ascending: false }).limit(limit);
    if (f.type) q = q.eq('type', f.type);
    if (f.from) q = q.gte('invoice_date', dayStartISO(f.from));
    if (f.to) q = q.lte('invoice_date', dayEndISO(f.to));
    if (f.status) q = q.eq('status', f.status);
    if (f.number) q = q.ilike('number', `%${likeEscape(f.number)}%`);
    if (f.partyIds) q = q.in('party_id', f.partyIds);
    if (f.minTotal != null) q = q.gte('total', f.minTotal);
    if (f.maxTotal != null) q = q.lte('total', f.maxTotal);
    if (f.minProfit != null) q = q.gte('profit', f.minProfit);
    if (f.maxProfit != null) q = q.lte('profit', f.maxProfit);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  });
}

export async function getInvoiceItems(invoiceId) {
  return cached(`items:${invoiceId}`, async () => {
    const { data, error } = await supabase.from('invoice_items').select('*').eq('invoice_id', invoiceId);
    if (error) throw new Error(error.message);
    return data;
  });
}

// الكميات التي سبق إرجاعها من فاتورة معيّنة، مجمّعة حسب المنتج
export async function returnedQtyByProduct(originalId) {
  const { data: rets, error } = await supabase.from('invoices').select('id').eq('original_invoice_id', originalId);
  if (error) throw new Error(error.message);
  if (!rets.length) return {};
  const { data: items, error: e2 } = await supabase.from('invoice_items').select('*').in('invoice_id', rets.map((r) => r.id));
  if (e2) throw new Error(e2.message);
  const out = {};
  for (const i of items) out[i.product_id] = (out[i.product_id] ?? 0) + Number(i.qty);
  return out;
}
