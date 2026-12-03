// قوالب أنواع النشاط: وحدات + حقول إضافية للمنتج. تُطبَّق من الإعدادات ثم تُعدَّل بحرية.
export const PRESETS = {
  general: {
    units: { ar: ['قطعة', 'كرتون', 'كيلو', 'جرام', 'لتر', 'علبة'], en: ['piece', 'carton', 'kg', 'g', 'liter', 'box'] },
    fields: [],
  },
  pharmacy: {
    units: { ar: ['علبة', 'شريط', 'زجاجة', 'أمبول', 'قطعة'], en: ['box', 'strip', 'bottle', 'ampoule', 'piece'] },
    fields: [
      { key: 'expiry_date', label: { ar: 'تاريخ الصلاحية', en: 'Expiry date' }, type: 'date' },
      { key: 'batch_no', label: { ar: 'رقم التشغيلة', en: 'Batch no.' }, type: 'text' },
      { key: 'active_ingredient', label: { ar: 'المادة الفعالة', en: 'Active ingredient' }, type: 'text' },
    ],
  },
  clothing: {
    units: { ar: ['قطعة', 'دستة'], en: ['piece', 'dozen'] },
    fields: [
      { key: 'size', label: { ar: 'المقاس', en: 'Size' }, type: 'text' },
      { key: 'color', label: { ar: 'اللون', en: 'Color' }, type: 'text' },
      { key: 'brand', label: { ar: 'الماركة', en: 'Brand' }, type: 'text' },
    ],
  },
  grocery: {
    units: { ar: ['كيلو', 'جرام', 'قطعة', 'كرتون', 'لتر', 'علبة'], en: ['kg', 'g', 'piece', 'carton', 'liter', 'box'] },
    fields: [{ key: 'expiry_date', label: { ar: 'تاريخ الصلاحية', en: 'Expiry date' }, type: 'date' }],
  },
  services: {
    units: { ar: ['خدمة', 'ساعة', 'قطعة'], en: ['service', 'hour', 'piece'] },
    fields: [],
  },
  electronics: {
    units: { ar: ['قطعة', 'كرتون'], en: ['piece', 'carton'] },
    fields: [
      { key: 'brand', label: { ar: 'الماركة', en: 'Brand' }, type: 'text' },
      { key: 'warranty_months', label: { ar: 'الضمان (شهور)', en: 'Warranty (months)' }, type: 'number' },
      { key: 'serial_no', label: { ar: 'الرقم التسلسلي', en: 'Serial no.' }, type: 'text' },
    ],
  },
};

export const PRESET_KEYS = Object.keys(PRESETS);

export function applyPreset(key, lang) {
  const p = PRESETS[key] ?? PRESETS.general;
  return {
    units: [...p.units[lang]],
    product_fields: p.fields.map((f) => ({ key: f.key, label: f.label[lang], type: f.type })),
  };
}
