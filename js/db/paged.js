// PostgREST يقطع النتائج عند 1000 صف افتراضياً (max-rows). نقرأ على صفحات حتى نستوفي كل الصفوف.
// build(from, to) يجب أن يُرجع استعلاماً جديداً مرتّباً ترتيباً ثابتاً ثم .range(from, to).
const PAGE = 1000;
export async function fetchAll(build, { maxRows = 500000 } = {}) {
  const out = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) { const e = new Error(error.message || 'db_error'); e.code = error.code; throw e; }
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}
