// Service Worker: كاش لملفات التطبيق ليعمل دون إنترنت. لا يخزّن أبداً طلبات Supabase (بيانات/جلسات).
const VERSION = 'v17';
const CACHE = `app-${VERSION}`;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'assets/css/base.css', 'assets/css/animations.css',
  'assets/icons/icon.svg', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'i18n/ar.json', 'i18n/en.json',
  'js/main.js', 'js/config.js', 'js/i18n.js', 'js/supabase.js', 'js/auth.js', 'js/state.js',
  'js/router.js', 'js/presets.js',
  'js/ui/shell.js', 'js/ui/toast.js', 'js/ui/modal.js', 'js/db/products.js', 'js/utils/format.js', 'js/pages/products.js', 'js/pages/ledger.js', 'js/pages/parties.js', 'js/pages/expenses.js', 'js/ui/chart.js', 'js/db/reports.js', 'js/db/ledger.js', 'js/db/expenses.js', 'js/utils/dates.js', 'js/db/rpc.js', 'js/offline/idb.js', 'js/offline/net.js', 'js/offline/cache.js', 'js/offline/queue.js', 'js/offline/sync.js', 'js/offline/warm.js', 'js/ui/syncstatus.js', 'js/pages/invoices.js', 'js/pages/invoice-editor.js', 'js/pages/pos.js', 'js/db/invoices.js', 'js/db/parties.js', 'js/utils/calc.js',
  'js/utils/dom.js', 'js/utils/validate.js',
  'js/pages/backup.js', 'js/pages/audit.js', 'js/pages/admin.js', 'js/pages/mfa.js', 'js/ui/mfa-card.js', 'js/db/admin.js', 'js/ui/purge-card.js', 'js/db/audit.js', 'js/pages/reports.js', 'js/db/backup.js', 'js/db/history.js', 'js/db/exports.js', 'js/db/paged.js', 'js/utils/csv.js', 'js/utils/xlsx.js', 'js/utils/hash.js',
  'js/pages/login.js', 'js/pages/dashboard.js', 'js/pages/settings.js', 'js/pages/more.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // لا نتدخل في Supabase إطلاقاً
  if (url.hostname.endsWith('.supabase.co')) return;

  const sameOrigin = url.origin === self.location.origin;
  const isCdn = url.hostname === 'cdn.jsdelivr.net';
  if (!sameOrigin && !isCdn) return;

  // الملفات: الشبكة أولاً (لتصل التحديثات)، ثم الكاش عند انقطاع الإنترنت
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});
