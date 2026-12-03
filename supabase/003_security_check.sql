-- =====================================================================
--  فحص أمني للقراءة فقط: شغّله في SQL Editor بعد التثبيت وبعد أي تعديل.
--  النتيجة المتوقعة: كل الأعمدة problem فارغة (لا صفوف في أي استعلام).
-- =====================================================================

-- 1) جداول بلا RLS (يجب ألا يظهر شيء)
select 'RLS_OFF' as problem, c.relname as object
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- 2) أي صلاحية للدور anon على جداول public (يجب ألا يظهر شيء)
select 'ANON_TABLE_GRANT' as problem, table_name || ':' || privilege_type as object
from information_schema.role_table_grants
where table_schema = 'public' and grantee = 'anon';

-- 3) دوال public قابلة للتنفيذ من anon أو PUBLIC (يجب ألا يظهر شيء)
select 'ANON_FUNCTION_EXEC' as problem, p.oid::regprocedure::text as object
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'));

-- 4) سياسات تسمح لـ anon أو PUBLIC (يجب ألا يظهر شيء)
select 'POLICY_FOR_ANON' as problem, tablename || '.' || policyname as object
from pg_policies where schemaname = 'public' and (roles && array['anon','public']::name[]);

-- 5) سياسات بلا شرط owner_id (يجب ألا يظهر شيء)
select 'POLICY_WITHOUT_OWNER_CHECK' as problem, tablename || '.' || policyname as object
from pg_policies where schemaname = 'public' and coalesce(qual, '') not like '%owner_id%';

-- 6) دوال SECURITY DEFINER بلا search_path ثابت (يجب ألا يظهر شيء)
select 'DEFINER_WITHOUT_SEARCH_PATH' as problem, p.oid::regprocedure::text as object
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');

-- 7) عدد المستخدمين (المتوقع: 1 فقط = المدير)
select 'USER_COUNT_SHOULD_BE_1' as problem, count(*)::text as object
from auth.users having count(*) <> 1;
