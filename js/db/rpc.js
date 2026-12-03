import { supabase } from '../supabase.js';

export async function postInvoiceRpc(payload) {
  let call = supabase.rpc('post_invoice', { p: payload });
  // مهلة 15 ثانية لشبكة ضعيفة. لو انتهت المهلة والطلب نجح فعلاً: إعادة الإرسال آمنة (نفس client_uuid)
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) call = call.abortSignal(AbortSignal.timeout(15000));
  const { data, error } = await call;
  if (error) { const e = new Error(error.message || 'db_error'); e.code = error.code; e.status = error.status; throw e; }
  return data;
}
