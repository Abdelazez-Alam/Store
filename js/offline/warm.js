import { listProducts, listCategories } from '../db/products.js';
import { listParties } from '../db/parties.js';
import { listInvoices } from '../db/invoices.js';

// يحمّل البيانات الأساسية في الخلفية ويحفظها محلياً، ليعمل التطبيق كاملاً دون إنترنت حتى لو لم تزر الصفحة من قبل.
export function warmCache() {
  if (!navigator.onLine) return Promise.resolve();
  return Promise.allSettled([
    listProducts(), listCategories(), listParties(),
    listInvoices(['sale', 'sale_return']), listInvoices(['purchase', 'purchase_return']),
  ]);
}
