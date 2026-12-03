import { h } from '../utils/dom.js';
import { t, getLocale, setLocale } from '../i18n.js';
import { state, saveSettings, applySettingsToUI } from '../state.js';
import { changePassword } from '../auth.js';
import { PRESET_KEYS, applyPreset } from '../presets.js';
import { cleanText, toNumber, FIELD_KEY_RE, FIELD_TYPES } from '../utils/validate.js';
import { toast } from '../ui/toast.js';

function getTheme() { try { return localStorage.getItem('theme') || 'auto'; } catch { return 'auto'; } }
export function setTheme(v) {
  try { localStorage.setItem('theme', v); } catch { /* ignore */ }
  if (v === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
}

function field(label, control, hint) {
  const id = control.id || `f_${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { for: id, text: label }), control, hint ? h('span', { class: 'hint', text: hint }) : null);
}

export async function render(root) {
  const s = state.settings;
  let businessType = s.business_type;
  let fields = (s.product_fields ?? []).map((f) => ({ ...f }));

  const name = h('input', { class: 'input', value: s.business_name, maxLength: 120 });
  const currency = h('input', { class: 'input', value: s.currency, maxLength: 8, dir: 'ltr' });
  const tax = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, max: 100, step: '0.01', value: s.default_tax_rate });
  const disc = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, max: 100, step: '0.01', value: s.default_discount_rate });
  const low = h('input', { class: 'input', type: 'number', inputMode: 'decimal', min: 0, step: '0.001', value: s.low_stock_threshold });
  const neg = h('input', { type: 'checkbox', checked: !!s.allow_negative_stock });
  const unitsInput = h('input', { class: 'input', value: (s.units ?? []).join('، '), maxLength: 600 });
  const lang = h('select', { class: 'input' },
    h('option', { value: 'ar', text: 'العربية', selected: getLocale() === 'ar' }),
    h('option', { value: 'en', text: 'English', selected: getLocale() === 'en' }));
  const anim = h('input', { type: 'checkbox', checked: s.animations_enabled !== false });

  // --- نوع النشاط ---
  const chipBox = h('div', { class: 'chips', role: 'group' });
  const drawChips = () => {
    chipBox.replaceChildren(...PRESET_KEYS.map((k) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(k === businessType), text: t(`bt.${k}`),
      onclick: () => {
        businessType = k;
        const p = applyPreset(k, getLocale());
        unitsInput.value = p.units.join('، ');
        fields = p.product_fields;
        drawChips(); drawFields();
      },
    })));
  };

  // --- حقول المنتج ---
  const fieldsBox = h('div', { class: 'fields-list' });
  const drawFields = () => {
    fieldsBox.replaceChildren(...fields.map((f, i) => h('div', { class: 'frow' },
      h('input', { class: 'input', value: f.key, placeholder: t('set.fieldKey'), dir: 'ltr', maxLength: 40, 'aria-label': t('set.fieldKey'), oninput: (e) => { f.key = e.target.value; } }),
      h('input', { class: 'input', value: f.label, placeholder: t('set.fieldLabel'), maxLength: 60, 'aria-label': t('set.fieldLabel'), oninput: (e) => { f.label = e.target.value; } }),
      h('select', { class: 'input', 'aria-label': 'type', onchange: (e) => { f.type = e.target.value; } },
        FIELD_TYPES.map((ty) => h('option', { value: ty, text: t(`ftype.${ty}`), selected: f.type === ty }))),
      h('button', { class: 'btn sm danger', type: 'button', text: t('common.remove'), onclick: () => { fields.splice(i, 1); drawFields(); } }),
    )));
  };
  drawChips(); drawFields();

  // --- المظهر ---
  const themeBox = h('div', { class: 'chips' });
  const drawTheme = () => {
    themeBox.replaceChildren(...[['auto', 'Auto'], ['light', '☀️'], ['dark', '🌙']].map(([v, label]) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(getTheme() === v), text: label,
      onclick: () => { setTheme(v); drawTheme(); },
    })));
  };
  drawTheme();

  // --- حفظ ---
  const saveBtn = h('button', { class: 'btn primary', type: 'button', text: t('common.save') });
  saveBtn.addEventListener('click', async () => {
    const taxV = toNumber(tax.value, { min: 0, max: 100 });
    const discV = toNumber(disc.value, { min: 0, max: 100 });
    const lowV = toNumber(low.value, { min: 0, max: 1e9 });
    const bName = cleanText(name.value, 120);
    const cur = cleanText(currency.value, 8);
    const units = [...new Set(unitsInput.value.split(/[,،]/).map((u) => cleanText(u, 30)).filter(Boolean))].slice(0, 30);
    const cleanFields = fields.map((f) => ({ key: cleanText(f.key, 40), label: cleanText(f.label, 60), type: f.type }));
    const keys = cleanFields.map((f) => f.key);
    const badFields = cleanFields.some((f) => !FIELD_KEY_RE.test(f.key) || !f.label || !FIELD_TYPES.includes(f.type))
      || new Set(keys).size !== keys.length || cleanFields.length > 30;
    if (taxV == null || discV == null || lowV == null || !bName || !cur || !units.length || badFields) {
      toast(t('set.invalid'), 'error'); return;
    }
    saveBtn.disabled = true;
    try {
      const saved = await saveSettings({
        business_name: bName, business_type: businessType, currency: cur, locale: lang.value,
        default_tax_rate: taxV, default_discount_rate: discV, low_stock_threshold: lowV,
        allow_negative_stock: neg.checked, animations_enabled: anim.checked,
        units, product_fields: cleanFields,
      });
      applySettingsToUI(saved);
      const langChanged = lang.value !== getLocale();
      if (langChanged) await setLocale(lang.value);
      toast(t('common.saved'));
      window.dispatchEvent(new Event('app:rerender'));
    } catch { toast(t('common.error'), 'error'); }
    finally { saveBtn.disabled = false; }
  });

  // --- كلمة المرور ---
  const newPass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', maxLength: 200, dir: 'ltr' });
  const passBtn = h('button', { class: 'btn', type: 'button', text: t('set.changePass') });
  passBtn.addEventListener('click', async () => {
    if (newPass.value.length < 12) { toast(t('set.passShort'), 'error'); return; }
    passBtn.disabled = true;
    try { await changePassword(newPass.value); newPass.value = ''; toast(t('set.passChanged')); }
    catch { toast(t('common.error'), 'error'); }
    finally { passBtn.disabled = false; }
  });

  root.append(h('div', { class: 'page-enter' },
    h('h1', { text: t('nav.settings') }),
    h('div', { class: 'card' },
      h('h2', { text: t('set.business') }),
      field(t('set.name'), name),
      h('div', { class: 'field' }, h('label', { text: t('set.type') }), chipBox, h('span', { class: 'hint', text: t('set.typeHint') })),
      field(t('set.currency'), currency),
    ),
    h('div', { class: 'card' },
      h('h2', { text: t('set.finance') }),
      h('div', { class: 'grid cols-2' }, field(t('set.tax'), tax), field(t('set.discount'), disc), field(t('set.lowStock'), low)),
      h('label', { class: 'switch' }, h('span', { text: t('set.negStock') }), neg),
    ),
    h('div', { class: 'card' },
      h('h2', { text: t('set.units') }),
      field(t('set.units'), unitsInput, t('set.unitsHint')),
      h('h2', { text: t('set.fields') }),
      fieldsBox,
      h('button', { class: 'btn sm', type: 'button', text: t('set.addField'), onclick: () => { fields.push({ key: '', label: '', type: 'text' }); drawFields(); } }),
    ),
    h('div', { class: 'card' },
      h('h2', { text: t('set.ui') }),
      field(t('set.lang'), lang),
      h('div', { class: 'field' }, h('label', { text: t('common.theme') }), themeBox),
      h('label', { class: 'switch' }, h('span', { text: t('set.anim') }), anim),
    ),
    h('div', { class: 'row', style: 'margin-bottom:16px' }, saveBtn),
    h('div', { class: 'card' },
      h('h2', { text: t('set.account') }),
      field(t('set.newPass'), newPass, t('set.passHint')),
      passBtn,
    ),
  ));
}
