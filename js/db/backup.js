import { supabase } from '../supabase.js';
import { fetchAll } from './paged.js';
import { sha256Hex, canonical } from '../utils/hash.js';
import { listQueue } from '../offline/queue.js';
import { clearCache } from '../offline/cache.js';

export const FORMAT = 'sales-app-backup';
export const VERSION = '1';
export const MAX_FILE_BYTES = 150 * 1024 * 1024;
const TABLES = ['categories', 'parties', 'products', 'invoices', 'invoice_items', 'stock_movements', 'payments', 'expenses'];

const fail = (message) => { const e = new Error(message); return e; };

// الاستعلامات مرتّبة ترتيباً ثابتاً (id) كي لا تتكرر الصفوف أو تضيع بين الصفحات
async function readAll(table) { return fetchAll((a, b) => supabase.from(table).select('*').order('id').range(a, b)); }

// ---------- التحقق من سلامة النسخة (بنية + مراجع + مجموع اختباري) ----------
const refs = [
  ['products', 'category_id', 'categories'], ['invoices', 'party_id', 'parties'], ['invoices', 'original_invoice_id', 'invoices'],
  ['invoice_items', 'invoice_id', 'invoices'], ['invoice_items', 'product_id', 'products'],
  ['stock_movements', 'product_id', 'products'], ['stock_movements', 'invoice_id', 'invoices'],
  ['payments', 'party_id', 'parties'], ['payments', 'invoice_id', 'invoices'],
];

export function checkStructure(b) {
  const errors = [];
  if (!b || typeof b !== 'object' || Array.isArray(b)) return ['format'];
  if (b.format !== FORMAT) errors.push('format');
  if (String(b.version) !== VERSION) errors.push('version');
  if (!b.data || typeof b.data !== 'object') return [...errors, 'data'];
  for (const t of TABLES) if (!Array.isArray(b.data[t])) errors.push(`missing:${t}`);
  if (errors.length) return errors;
  const ids = {};
  for (const t of TABLES) ids[t] = new Set(b.data[t].map((r) => r?.id));
  for (const [t, col, target] of refs) {
    if (b.data[t].some((r) => r?.[col] != null && !ids[target].has(r[col]))) errors.push(`ref:${t}.${col}`);
  }
  for (const t of TABLES) if (b.data[t].some((r) => !r || typeof r !== 'object' || !r.id)) errors.push(`rows:${t}`);
  return errors;
}

// يُرجع { ok, errors[], counts, checksumOk }
export async function verifyBackup(b) {
  const errors = checkStructure(b);
  let checksumOk = false;
  if (!errors.length) {
    if (!b.checksum?.value || b.checksum.algo !== 'SHA-256') errors.push('checksum_missing');
    else {
      checksumOk = (await sha256Hex(canonical(b.data))) === b.checksum.value;
      if (!checksumOk) errors.push('checksum');
    }
    if (b.counts) for (const t of TABLES) if (b.counts[t] !== b.data[t].length) { errors.push(`counts:${t}`); break; }
  }
  const counts = {};
  if (b?.data) for (const t of TABLES) counts[t] = Array.isArray(b.data[t]) ? b.data[t].length : 0;
  return { ok: errors.length === 0, errors, counts, checksumOk };
}

// ---------- التصدير ----------
async function exportOnce(onProgress) {
  const data = {};
  const { data: s, error } = await supabase.from('settings').select('*').maybeSingle();
  if (error) throw fail(error.message);
  data.settings = s ?? null;
  let i = 0;
  for (const t of TABLES) { onProgress?.(t, i++, TABLES.length); data[t] = await readAll(t); }
  const counts = Object.fromEntries(TABLES.map((t) => [t, data[t].length]));
  return { format: FORMAT, version: VERSION, app: 'sales-app', created_at: new Date().toISOString(), counts,
    checksum: { algo: 'SHA-256', value: await sha256Hex(canonical(data)) }, data };
}

// القراءة تتم على عدة طلبات؛ لو سُجّلت فاتورة أثناءها قد تختل المراجع، فنعيد المحاولة ونفحص النتيجة.
export async function exportAll(onProgress) {
  if (!navigator.onLine) throw fail('offline');
  for (let attempt = 0; attempt < 3; attempt++) {
    const b = await exportOnce(onProgress);
    if (checkStructure(b).length === 0) return b;
  }
  throw fail('inconsistent');
}

export const backupFileName = (d = new Date()) => `sales-backup-${d.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
export const backupBlob = (b) => new Blob([JSON.stringify(b)], { type: 'application/json' });
export const markBackupDone = () => { try { localStorage.setItem('last_backup', new Date().toISOString()); } catch { /* ignore */ } };
export const lastBackup = () => { try { return localStorage.getItem('last_backup'); } catch { return null; } };

// ---------- قراءة ملف ----------
export async function parseBackupFile(file) {
  if (!file) throw fail('no_file');
  if (file.size > MAX_FILE_BYTES) throw fail('too_large');
  let text;
  try { text = await file.text(); } catch { throw fail('read_failed'); }
  try { return JSON.parse(text); } catch { throw fail('bad_json'); }
}

// ---------- الاستعادة ----------
export async function pendingCount() { return (await listQueue()).filter((i) => i.status === 'pending').length; }

export async function restoreBackup(b, { safety = true, onStep } = {}) {
  if (!navigator.onLine) throw fail('offline');
  if (await pendingCount()) throw fail('pending_queue'); // فواتير غير مزامنة ستتعارض مع البيانات المستعادة
  const v = await verifyBackup(b);
  if (!v.ok) { const e = fail('invalid_backup'); e.errors = v.errors; throw e; }
  if (safety) { onStep?.('safety'); await createSnapshot(await exportAll(), 'auto: before restore'); }
  onStep?.('restore');
  const { data, error } = await supabase.rpc('restore_backup', { p: b });
  if (error) throw fail(String(error.message || 'restore_failed').split(':')[0]);
  await clearCache();
  return data;
}

// ---------- لقطات داخل Supabase ----------
export async function createSnapshot(b, label) {
  const { data, error } = await supabase.from('backups').insert({ label: label || null, data: b }).select('id,label,created_at').single();
  if (error) throw fail(error.message);
  return data;
}
export async function listSnapshots() {
  const { data, error } = await supabase.from('backups').select('id,label,created_at').order('created_at', { ascending: false }).limit(100);
  if (error) throw fail(error.message);
  return data;
}
export async function getSnapshot(id) {
  const { data, error } = await supabase.from('backups').select('data').eq('id', id).single();
  if (error) throw fail(error.message);
  return data.data;
}
export async function deleteSnapshot(id) {
  const { error } = await supabase.from('backups').delete().eq('id', id);
  if (error) throw fail(error.message);
}
