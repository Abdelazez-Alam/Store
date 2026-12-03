import { h } from '../utils/dom.js';
import { t } from '../i18n.js';

export async function render(root, ctx) {
  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t(ctx.titleKey) }),
    h('div', { class: 'card empty' }, h('span', { class: 'badge', text: t('common.soon') }), h('p', { text: t('soon.title') })),
  ));
}
