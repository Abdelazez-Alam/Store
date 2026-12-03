import { h } from '../utils/dom.js';

// نافذة منبثقة باستخدام <dialog> (حبس التركيز وزر Esc مدمجان في المتصفح).
export function openModal(title, body, { wide = false } = {}) {
  const dlg = h('dialog', { class: `modal ${wide ? 'wide' : ''}`, 'aria-label': title });
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.append(
    h('div', { class: 'modal-head' },
      h('h2', { text: title }),
      h('button', { class: 'btn sm', type: 'button', 'aria-label': 'close', text: '✕', onclick: close })),
    h('div', { class: 'modal-body' }, body),
  );
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  return { close, el: dlg };
}

export function confirmModal(message, confirmLabel, cancelLabel) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } m.close(); };
    const m = openModal(message, h('div', { class: 'row' },
      h('button', { class: 'btn danger', type: 'button', text: confirmLabel, onclick: () => finish(true) }),
      h('button', { class: 'btn', type: 'button', text: cancelLabel, onclick: () => finish(false) })));
    m.el.addEventListener('close', () => finish(false));
  });
}
