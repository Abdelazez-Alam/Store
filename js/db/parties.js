import { supabase } from '../supabase.js';
import { cached } from '../offline/cache.js';
import { fetchAll } from './paged.js';

export async function listParties() {
  return cached('parties', async () => {
    return fetchAll((a, b) => supabase.from('parties').select('*').is('deleted_at', null).order('name').order('id').range(a, b));
  });
}

export async function addParty({ name, phone, kind }) {
  const { data, error } = await supabase.from('parties').insert({ name, phone: phone || null, kind }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateParty(id, patch) {
  const { data, error } = await supabase.from('parties').update(patch).eq('id', id).select().single();
  if (error) { const e = new Error(error.message); e.code = error.code; throw e; }
  return data;
}

export async function deleteParty(id) {
  const { error } = await supabase.from('parties').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', id);
  if (error) { const e = new Error(error.message); e.code = error.code; throw e; }
}

// تحصيل (in) من عميل أو سداد (out) لمورد: تتم عبر دالة قاعدة البيانات الذرية
export async function recordPayment({ partyId, amount, direction, method, note }) {
  const { error } = await supabase.rpc('record_payment', {
    p_party_id: partyId, p_amount: amount, p_direction: direction, p_method: method, p_note: note || null,
  });
  if (error) { const e = new Error(error.message); e.code = error.code; throw e; }
}

// كشف حساب: الفواتير + الدفعات المستقلة (دفعات الفاتورة نفسها محسوبة داخلها)
export async function partyStatement(id) {
  const [inv, pay] = await Promise.all([
    supabase.from('invoices').select('id,number,type,invoice_date,total,paid_amount').eq('party_id', id).order('invoice_date'),
    supabase.from('payments').select('id,direction,amount,method,note,created_at,invoice_id').eq('party_id', id).order('created_at'),
  ]);
  if (inv.error) throw new Error(inv.error.message);
  if (pay.error) throw new Error(pay.error.message);
  const ev = [];
  for (const i of inv.data) {
    const sign = i.type === 'sale' || i.type === 'purchase_return' ? 1 : -1;
    ev.push({ at: i.invoice_date, kind: 'invoice', type: i.type, ref: i.number, total: Number(i.total), effect: sign * (Number(i.total) - Number(i.paid_amount)) });
  }
  for (const p of pay.data.filter((x) => !x.invoice_id)) {
    ev.push({ at: p.created_at, kind: 'payment', direction: p.direction, ref: p.note || '', total: Number(p.amount), effect: p.direction === 'in' ? -Number(p.amount) : Number(p.amount) });
  }
  ev.sort((a, b) => new Date(a.at) - new Date(b.at));
  let run = 0;
  return ev.map((e) => { run = Math.round((run + e.effect) * 100) / 100; return { ...e, balance: run }; });
}

export async function createParty(payload) {
  const { data, error } = await supabase.from('parties').insert(payload).select().single();
  if (error) { const e = new Error(error.message); e.code = error.code; throw e; }
  return data;
}
