import { supabase } from './supabase.js';
import { cached, putCache } from './offline/cache.js';

export const state = { session: null, settings: null };

const DEFAULTS = {
  business_name: 'نشاطي', business_type: 'general', currency: 'EGP', locale: 'ar',
  default_tax_rate: 0, default_discount_rate: 0, low_stock_threshold: 5,
  allow_negative_stock: false, animations_enabled: true, units: [], product_fields: [],
};

export async function loadSettings() {
  const data = await cached('settings', async () => {
    const { data: d, error } = await supabase.from('settings').select('*').maybeSingle();
    if (error) throw new Error(error.message);
    return d;
  });
  if (data) { state.settings = data; return data; }
  // أول تشغيل: ننشئ صف الإعدادات (owner_id يُملأ تلقائياً من auth.uid())
  const { data: created, error: e2 } = await supabase.from('settings').insert({}).select().single();
  if (e2) throw e2;
  state.settings = { ...DEFAULTS, ...created };
  putCache('settings', state.settings);
  return state.settings;
}

export async function saveSettings(patch) {
  const { data, error } = await supabase.from('settings')
    .update(patch).eq('owner_id', state.session.user.id).select().single();
  if (error) throw error;
  state.settings = data;
  putCache('settings', data);
  return data;
}

export function applySettingsToUI(s) {
  document.documentElement.dataset.anim = s?.animations_enabled === false ? 'off' : 'on';
}
