import { h } from '../utils/dom.js';
import { t } from '../i18n.js';
import { state } from '../state.js';
import { toast } from '../ui/toast.js';
import { openModal, confirmModal } from '../ui/modal.js';
import { money } from '../utils/format.js';
import { cleanText, toNumber } from '../utils/validate.js';
import { listParties, createParty, updateParty, deleteParty, recordPayment, partyStatement } from '../db/parties.js';
import { isNetworkError } from '../offline/net.js';

const KINDS = ['customer', 'supplier', 'both'];
const METHODS = ['cash', 'card', 'transfer', 'wallet', 'other'];
const fmt = (iso) => new Date(iso).toLocaleDateString(document.documentElement.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium' });

const field = (label, ctl) => { const id = `pt_${Math.random().toString(36).slice(2, 8)}`; ctl.id = id; return h('div', { class: 'field' }, h('label', { for: id, text: label }), ctl); };

export async function render(root) {
  const cur = state.settings.currency;
  let parties = await listParties();
  const f = { q: '', kind: '' };
  const errMsg = (e) => (isNetworkError(e) ? t('err.offline') : e?.code === '23503' ? t('party.hasHistory') : t('common.error'));

  const summary = h('div', { class: 'grid kpis' });
  const list = h('div', { class: 'grid cols-2' });
  const search = h('input', { class: 'input', type: 'search', placeholder: t('party.search'), maxLength: 100, 'aria-label': t('party.search') });
  const kindSel = h('select', { class: 'input', 'aria-label': t('party.kind') },
    h('option', { value: '', text: t('party.all') }), h('option', { value: 'customer', text: t('party.customers') }), h('option', { value: 'supplier', text: t('party.suppliers') }));

  const kpi = (label, value, cls = '') => h('div', { class: 'card kpi' }, h('div', { class: 'label', text: label }), h('div', { class: `value ${cls}`, text: value }));

  function draw() {
    const owedToUs = parties.filter((p) => Number(p.balance) > 0).reduce((a, p) => a + Number(p.balance), 0);
    const weOwe = parties.filter((p) => Number(p.balance) < 0).reduce((a, p) => a - Number(p.balance), 0);
    summary.replaceChildren(kpi(t('party.owedToUs'), money(owedToUs, cur), 'pos'), kpi(t('party.weOwe'), money(weOwe, cur), weOwe ? 'neg' : ''));
    const q = f.q.trim().toLowerCase();
    const shown = parties.filter((p) => (!f.kind || p.kind === f.kind || p.kind === 'both')
      && (!q || p.name.toLowerCase().includes(q) || (p.phone ?? '').includes(q)));
    list.replaceChildren(...(shown.length ? shown.map((p) => {
      const b = Number(p.balance);
      return h('button', { class: `card party ${p.is_active ? '' : 'inactive'}`, type: 'button', onclick: () => detail(p) },
        h('div', { class: 'row between' }, h('strong', { text: p.name }), h('span', { class: 'badge', text: t(`party.k.${p.kind}`) })),
        h('div', { class: 'muted small', dir: 'ltr', text: p.phone ?? '' }),
        h('div', { class: 'row between' },
          h('span', { class: 'muted small', text: b > 0 ? t('party.owesUs') : b < 0 ? t('party.weOweHim') : t('party.settled') }),
          h('strong', { class: b > 0 ? 'pos' : b < 0 ? 'neg' : '', text: money(Math.abs(b), cur) })));
    }) : [h('div', { class: 'card empty', text: t('party.empty') })]));
  }

  async function reload() { parties = await listParties(); draw(); }

  // ---------- نموذج الطرف ----------
  function form(p) {
    const name = h('input', { class: 'input', value: p?.name ?? '', maxLength: 160, required: true });
    const kind = h('select', { class: 'input' }, KINDS.map((k) => h('option', { value: k, text: t(`party.k.${k}`), selected: (p?.kind ?? 'customer') === k })));
    const phone = h('input', { class: 'input', value: p?.phone ?? '', maxLength: 30, inputMode: 'tel', dir: 'ltr' });
    const address = h('input', { class: 'input', value: p?.address ?? '', maxLength: 300 });
    const notes = h('textarea', { class: 'input', rows: 2, maxLength: 1000, value: p?.notes ?? '' });
    const active = h('input', { type: 'checkbox', checked: p ? p.is_active : true });
    const err = h('div', { class: 'err', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'submit', text: t('common.save') });
    const m = openModal(p ? t('party.edit') : t('party.add'), h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const n = cleanText(name.value, 160); if (!n) { err.textContent = t('set.invalid'); return; }
        const payload = { name: n, kind: kind.value, phone: cleanText(phone.value, 30) || null, address: cleanText(address.value, 300) || null, notes: cleanText(notes.value, 1000) || null, is_active: active.checked };
        save.disabled = true;
        try { if (p) await updateParty(p.id, payload); else await createParty(payload); m.close(); toast(t('common.saved')); await reload(); }
        catch (e2) { err.textContent = errMsg(e2); } finally { save.disabled = false; }
      } },
      field(t('party.name'), name), field(t('party.kind'), kind), field(t('inv.phone'), phone), field(t('party.address'), address), field(t('prod.notes'), notes),
      h('label', { class: 'switch' }, h('span', { text: t('prod.active') }), active), err,
      h('div', { class: 'row' }, save, p ? h('button', { class: 'btn danger', type: 'button', text: t('common.remove'), onclick: async () => {
        if (!await confirmModal(t('party.confirmDelete'), t('common.remove'), t('common.cancel'))) return;
        try { await deleteParty(p.id); m.close(); await reload(); } catch (e3) { err.textContent = errMsg(e3); }
      } }) : null)));
  }

  // ---------- دفعة (تحصيل/سداد) ----------
  function payForm(p, direction, afterDone) {
    const b = Number(p.balance);
    const amount = h('input', { class: 'input big', type: 'number', inputMode: 'decimal', min: 0, step: 'any', value: Math.abs(b) || '' });
    const method = h('select', { class: 'input' }, METHODS.map((x) => h('option', { value: x, text: t(`pay.${x}`) })));
    const note = h('input', { class: 'input', maxLength: 300 });
    const err = h('div', { class: 'err', role: 'alert' });
    const btn = h('button', { class: 'btn primary', type: 'submit', text: t('common.save') });
    const m = openModal(`${direction === 'in' ? t('party.collect') : t('party.pay')}: ${p.name}`, h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        const a = toNumber(amount.value, { min: 0.01, max: 1e12 }); if (a == null) { err.textContent = t('set.invalid'); return; }
        btn.disabled = true;
        try { await recordPayment({ partyId: p.id, amount: a, direction, method: method.value, note: cleanText(note.value, 300) }); m.close(); toast(t('common.saved')); await reload(); afterDone(); }
        catch (e2) { err.textContent = errMsg(e2); } finally { btn.disabled = false; }
      } },
      field(t('exp.amount'), amount), field(t('inv.payMethod'), method), field(t('prod.notes'), note), err, btn));
  }

  // ---------- كشف الحساب ----------
  async function detail(p) {
    let ev;
    try { ev = await partyStatement(p.id); } catch (e) { toast(errMsg(e), 'error'); return; }
    const fresh = parties.find((x) => x.id === p.id) ?? p;
    const b = Number(fresh.balance);
    const m = openModal(fresh.name, h('div', {},
      h('div', { class: 'card kpi', style: 'margin-bottom:12px' },
        h('div', { class: 'label', text: b > 0 ? t('party.owesUs') : b < 0 ? t('party.weOweHim') : t('party.settled') }),
        h('div', { class: `value ${b > 0 ? 'pos' : b < 0 ? 'neg' : ''}`, text: money(Math.abs(b), cur) })),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', text: t('party.collect'), onclick: () => { m.close(); payForm(fresh, 'in', () => detail(fresh)); } }),
        h('button', { class: 'btn', type: 'button', text: t('party.pay'), onclick: () => { m.close(); payForm(fresh, 'out', () => detail(fresh)); } }),
        h('button', { class: 'btn', type: 'button', text: t('prod.edit'), onclick: () => { m.close(); form(fresh); } })),
      h('h2', { style: 'margin-top:16px', text: t('party.statement') }),
      ev.length ? h('div', { class: 'stmt' }, ev.slice().reverse().map((e) => h('div', { class: 'trow stmt-row' },
        h('span', {}, h('strong', { text: e.kind === 'invoice' ? `${t(`inv.type.${e.type}`)} ${e.ref}` : (e.direction === 'in' ? t('party.collect') : t('party.pay')) }),
          h('span', { class: 'muted small', text: ` · ${fmt(e.at)}` })),
        h('span', { class: 'small', text: `${money(e.total, cur)} → ${money(e.balance, cur)}` }))))
        : h('div', { class: 'empty', text: t('party.noStatement') })));
  }

  search.addEventListener('input', () => { f.q = search.value; draw(); });
  kindSel.addEventListener('change', () => { f.kind = kindSel.value; draw(); });
  root.append(h('div', { class: 'page-enter' },
    h('div', { class: 'topbar' }, h('h1', { text: t('nav.parties') }), h('button', { class: 'btn primary', type: 'button', text: `+ ${t('party.add')}`, onclick: () => form(null) })),
    summary, h('div', { class: 'card toolbar2' }, search, kindSel), list));
  draw();
}
