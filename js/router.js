// Hash router: يعمل على GitHub Pages بدون أخطاء 404 عند التحديث.
const ROUTES = {
  '/': { page: () => import('./pages/dashboard.js') },
  '/settings': { page: () => import('./pages/settings.js') },
  '/more': { page: () => import('./pages/more.js') },
  '/sales': { page: () => import('./pages/invoices.js'), kind: 'sale' },
  '/sales/new': { page: () => import('./pages/invoice-editor.js'), type: 'sale' },
  '/pos': { page: () => import('./pages/pos.js') },
  '/purchases': { page: () => import('./pages/invoices.js'), kind: 'purchase' },
  '/purchases/new': { page: () => import('./pages/invoice-editor.js'), type: 'purchase' },
  '/products': { page: () => import('./pages/products.js') },
  '/parties': { page: () => import('./pages/parties.js') },
  '/ledger': { page: () => import('./pages/ledger.js') },
  '/expenses': { page: () => import('./pages/expenses.js') },
  '/reports': { page: () => import('./pages/reports.js'), titleKey: 'nav.reports' },
  '/admin': { page: () => import('./pages/admin.js'), titleKey: 'nav.admin' },
  '/audit': { page: () => import('./pages/audit.js'), titleKey: 'nav.audit' },
  '/backup': { page: () => import('./pages/backup.js'), titleKey: 'nav.backup' },
};

export function currentPath() {
  const p = (location.hash || '#/').slice(1).split('?')[0] || '/';
  return p.startsWith('/') ? p : `/${p}`;
}

export function resolve(path) {
  return ROUTES[path] ?? ROUTES['/'];
}

export function go(path) { location.hash = `#${path}`; }

// دوال تنظيف تُنفَّذ عند مغادرة الصفحة (مثل إلغاء الاشتراك في حالة المزامنة)
const leaves = [];
export const onLeave = (fn) => { leaves.push(fn); };
export function runLeaves() { leaves.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } }); }
