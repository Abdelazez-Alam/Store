// نفس معادلات post_invoice في قاعدة البيانات (للعرض الفوري فقط؛ الحساب الملزم يتم في الخادم).
export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const lineGross = (qty, price, disc = 0) => r2(qty * price - disc);

export function computeTotals(items, invDiscount = 0, taxRate = 0) {
  const subtotal = r2(items.reduce((a, i) => a + lineGross(i.qty, i.price, i.disc), 0));
  const discount = Math.min(Math.max(r2(invDiscount), 0), subtotal);
  const tax = r2(((subtotal - discount) * taxRate) / 100);
  const total = r2(subtotal - discount + tax);
  return { subtotal, discount, tax, total };
}
