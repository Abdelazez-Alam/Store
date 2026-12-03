-- =====================================================================
--  المرحلة 7: استعادة نسخة احتياطية (JSON) بعملية واحدة ذرّية.
--  إن كنت شغّلت schema.sql قبل المرحلة 7، شغّل هذا الملف وحده مرة واحدة.
--  (التثبيتات الجديدة: هذا المحتوى مضمَّن في نهاية schema.sql، لا تشغّله مرتين.)
--  تحذير: الاستعادة تستبدل كل بيانات الحساب الحالي ببيانات النسخة.
-- =====================================================================

create or replace function public._with_owner(j jsonb, u uuid)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(e || jsonb_build_object('owner_id', u)), '[]'::jsonb)
  from jsonb_array_elements(coalesce(j, '[]'::jsonb)) e
$$;

create or replace function public.restore_backup(p jsonb)
returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '180s'
as $$
declare
  v_uid uuid := auth.uid();
  t text;
  v_counts jsonb := '{}'::jsonb;
  n bigint;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p) is distinct from 'object'
     or p->>'format' is distinct from 'sales-app-backup'
     or (p->>'version') is distinct from '1'
     or jsonb_typeof(p->'data') is distinct from 'object' then
    raise exception 'invalid_backup';
  end if;
  foreach t in array array['categories','parties','products','invoices','invoice_items',
                           'stock_movements','payments','expenses'] loop
    if jsonb_typeof(p->'data'->t) is distinct from 'array' then raise exception 'invalid_backup: %', t; end if;
    if jsonb_array_length(p->'data'->t) > 500000 then raise exception 'backup_too_large: %', t; end if;
  end loop;

  perform set_config('app.bypass_stock_guard', 'on', true);

  -- 1) مسح بيانات هذا الحساب فقط (بترتيب يحترم المفاتيح الأجنبية)
  delete from public.payments        where owner_id = v_uid;
  delete from public.stock_movements where owner_id = v_uid;
  delete from public.invoice_items   where owner_id = v_uid;
  update public.invoices set original_invoice_id = null where owner_id = v_uid;
  delete from public.invoices        where owner_id = v_uid;
  delete from public.products        where owner_id = v_uid;
  delete from public.parties         where owner_id = v_uid;
  delete from public.categories      where owner_id = v_uid;
  delete from public.expenses        where owner_id = v_uid;
  delete from public.counters        where owner_id = v_uid;

  -- 2) الإعدادات
  if jsonb_typeof(p->'data'->'settings') = 'object' then
    delete from public.settings where owner_id = v_uid;
    insert into public.settings
      select * from jsonb_populate_record(null::public.settings,
        (p->'data'->'settings') || jsonb_build_object('owner_id', v_uid));
  end if;

  -- 3) الإدراج (owner_id يُستبدل دائماً بالمستخدم الحالي، فتعمل الاستعادة على حساب جديد أيضاً)
  insert into public.categories select * from jsonb_populate_recordset(null::public.categories, public._with_owner(p->'data'->'categories', v_uid));
  insert into public.parties    select * from jsonb_populate_recordset(null::public.parties,    public._with_owner(p->'data'->'parties', v_uid));
  insert into public.products   select * from jsonb_populate_recordset(null::public.products,   public._with_owner(p->'data'->'products', v_uid));
  -- trigger الإدراج يصفّر الكمية، فنعيدها من النسخة (بإذن الحماية المؤقت أعلاه)
  update public.products pr set stock_qty = (e->>'stock_qty')::numeric
    from jsonb_array_elements(p->'data'->'products') e
   where pr.id = (e->>'id')::uuid and pr.owner_id = v_uid;

  insert into public.invoices
    select * from jsonb_populate_recordset(null::public.invoices,
      (select coalesce(jsonb_agg((e - 'original_invoice_id') || jsonb_build_object('owner_id', v_uid)), '[]'::jsonb)
         from jsonb_array_elements(p->'data'->'invoices') e));
  update public.invoices i set original_invoice_id = (e->>'original_invoice_id')::uuid
    from jsonb_array_elements(p->'data'->'invoices') e
   where i.id = (e->>'id')::uuid and i.owner_id = v_uid and nullif(e->>'original_invoice_id', '') is not null;

  insert into public.invoice_items    select * from jsonb_populate_recordset(null::public.invoice_items,    public._with_owner(p->'data'->'invoice_items', v_uid));
  insert into public.stock_movements  select * from jsonb_populate_recordset(null::public.stock_movements,  public._with_owner(p->'data'->'stock_movements', v_uid));
  insert into public.payments         select * from jsonb_populate_recordset(null::public.payments,         public._with_owner(p->'data'->'payments', v_uid));
  insert into public.expenses         select * from jsonb_populate_recordset(null::public.expenses,         public._with_owner(p->'data'->'expenses', v_uid));

  -- 4) عدّادات الترقيم: نكمل من أعلى رقم موجود حتى لا تتكرر أرقام الفواتير
  insert into public.counters(owner_id, kind, last_value)
    select v_uid, type::text, max(nullif(regexp_replace(number, '^\D+', ''), '')::bigint)
      from public.invoices where owner_id = v_uid group by type;

  foreach t in array array['categories','parties','products','invoices','invoice_items','stock_movements','payments','expenses'] loop
    execute format('select count(*) from public.%I where owner_id = $1', t) into n using v_uid;
    v_counts := v_counts || jsonb_build_object(t, n);
  end loop;
  return v_counts;
end $$;

revoke execute on function public._with_owner(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.restore_backup(jsonb) from public, anon;
grant  execute on function public.restore_backup(jsonb) to authenticated;
