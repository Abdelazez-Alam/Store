// ضع هنا Project URL و anon/publishable key فقط (Project Settings -> API).
// ممنوع منعاً باتاً وضع service_role أو secret key في هذا الملف.
export const SUPABASE_URL = 'https://rujwprdxxfpfvuckubxl.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_GYtZzQLVu8VtYp0PhsLR5g_x8eRw0Hv';

export const IS_CONFIGURED =
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT-REF');
