import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { NAV } from '../ui/shell.js';

export async function render(root) {
  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.more') }),
    h('div', { class: 'card' }, NAV.map((n) => h('a', { class: 'nav-link', href: `#${n.path}` },
      h('span', { class: 'ico', 'aria-hidden': 'true', text: n.ico }), h('span', { text: t(n.key) })))),
    h('button', { class: 'btn danger', id: 'logout-more', type: 'button', text: t('auth.logout') }),
  ));
}
