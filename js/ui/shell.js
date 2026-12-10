import { h } from '../utils/dom.js';
import { t } from '../i18n.js';

export const NAV = [
  { path: '/', key: 'nav.dashboard', ico: '🏠', bottom: true },
  { path: '/pos', key: 'nav.pos', ico: '🛒', bottom: true },
  { path: '/sales', key: 'nav.sales', ico: '🧾', bottom: true },
  { path: '/purchases', key: 'nav.purchases', ico: '📥' },
  { path: '/products', key: 'nav.products', ico: '📦', bottom: true },
  { path: '/parties', key: 'nav.parties', ico: '👥' },
  { path: '/ledger', key: 'nav.ledger', ico: '📒' },
  { path: '/expenses', key: 'nav.expenses', ico: '💸' },
  { path: '/reports', key: 'nav.reports', ico: '📊' },
  { path: '/backup', key: 'nav.backup', ico: '💾' },
  { path: '/audit', key: 'nav.audit', ico: '🕵️' },
  { path: '/admin', key: 'nav.admin', ico: '🛠️' },
  { path: '/settings', key: 'nav.settings', ico: '⚙️', bottom: true },
];

function link(item, current, labelKey) {
  return h('a', {
    class: 'nav-link', href: `#${item.path}`,
    'aria-current': (item.path === current || (item.path !== '/' && current.startsWith(`${item.path}/`))) ? 'page' : null,
  }, h('span', { class: 'ico', 'aria-hidden': 'true', text: item.ico }), h('span', { text: t(labelKey ?? item.key) }));
}

export function buildShell(current, businessName) {
  const content = h('main', { class: 'main', id: 'view', tabIndex: -1 });
  const status = h('span', { class: 'status-pill', id: 'net-status' }, h('i'), h('span'));

  const side = h('aside', { class: 'side' },
    h('div', { class: 'brand' }, h('img', { src: 'assets/icons/icon.svg', alt: '' }), h('span', { text: businessName || t('app.name') })),
    h('div', { class: 'side-nav' }, NAV.map((n) => link(n, current))),
    h('div', { class: 'side-foot' }, h('button', { class: 'btn', id: 'logout', type: 'button', text: `⎋ ${t('auth.logout')}` })),
  );

  const bottomItems = NAV.filter((n) => n.bottom && n.path !== '/settings');
  const bottom = h('nav', { class: 'bottom-nav', 'aria-label': 'main' },
    bottomItems.map((n) => link(n, current)),
    link({ path: '/more', ico: '☰' }, current, 'nav.more'),
    link(NAV.find((n) => n.path === '/settings'), current),
  );

  const root = h('div', { class: 'shell' }, side, content, bottom);
  return { root, content, status };
}

export function updateNetStatus() {
  const pill = document.getElementById('net-status');
  if (!pill) return;
  const online = navigator.onLine;
  pill.classList.toggle('off', !online);
  pill.lastChild.textContent = t(online ? 'status.online' : 'status.offline');
}
