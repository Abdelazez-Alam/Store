// تواريخ محلية (بتوقيت جهاز المستخدم) بصيغة YYYY-MM-DD، دون الانزلاق لتوقيت UTC.
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function rangeFor(key) {
  const now = new Date();
  const to = ymd(now);
  const back = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return ymd(d); };
  switch (key) {
    case 'today': return { from: to, to };
    case '7d': return { from: back(6), to };
    case 'month': return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to };
    case 'year': return { from: ymd(new Date(now.getFullYear(), 0, 1)), to };
    default: return { from: back(29), to }; // 30d
  }
}

export function eachDay(from, to) {
  const out = [];
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (d <= end && out.length < 800) { out.push(ymd(d)); d.setDate(d.getDate() + 1); }
  return out;
}

export const dayStartISO = (s) => new Date(`${s}T00:00:00`).toISOString();
export const dayEndISO = (s) => new Date(`${s}T23:59:59.999`).toISOString();
