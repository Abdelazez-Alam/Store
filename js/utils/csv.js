// CSV آمن: BOM لعرض العربية في Excel، وحماية من حقن الصيغ (CSV/Formula injection).
const DANGEROUS = /^[=+\-@\t\r]/;

export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  let s = String(v).replace(/\r\n|\r/g, '\n');
  if (DANGEROUS.test(s)) s = `'${s}`; // يمنع Excel من تفسير النص كصيغة
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(rows) {
  return `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const downloadCSV = (rows, name) => downloadBlob(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), name);
