// ضع هنا Project URL و anon/publishable key فقط (Project Settings -> API).
// ممنوع منعاً باتاً وضع service_role أو secret key في هذا الملف.
export const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
export const SUPABASE_ANON_KEY = 'YOUR-ANON-PUBLIC-KEY';

export const IS_CONFIGURED =
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT-REF');
