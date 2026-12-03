import { h } from '../utils/dom.js';

export function toast(message, type = 'info', ms = 3200) {
  const box = document.getElementById('toasts');
  const el = h('div', { class: `toast ${type === 'error' ? 'error' : ''}`, role: 'status', text: message });
  box.append(el);
  setTimeout(() => el.remove(), ms);
}
