-- =====================================================================
--  نظام إدارة المبيعات والمشتريات والأرباح  |  Supabase schema (v1)
--  شغّله مرة واحدة على مشروع Supabase جديد: SQL Editor -> New query -> Run
--  Run ONCE on a fresh project.
-- =====================================================================

-- ---------- 0) Extensions ----------
create extension if not exists pg_trgm with schema extensions;

-- ---------- 1) Enums ----------
create type public.invoice_type   as enum ('sale','purchase','sale_return','purchase_return');
create type public.movement_type  as enum ('sale','purchase','sale_return','purchase_return','adjustment','opening');
create type public.party_type     as enum ('customer','supplier','both');
create type public.payment_method as enum ('cash','card','transfer','wallet','credit','other');

-- ---------- 2) Helper: updated_at ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------- 3) Tables ----------

-- 3.1 إعدادات النشاط (صف واحد لكل مالك)
create table public.settings (
  owner_id              uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  business_name         text not null default 'نشاطي' check (char_length(business_name) <= 120),
  business_type         text not null default 'general' check (char_length(business_type) <= 40),
  currency              text not null default 'EGP' check (char_length(currency) between 1 and 8),
  locale                text not null default 'ar' check (locale in ('ar','en')),
  timezone              text not null default 'Africa/Cairo',
  default_tax_rate      numeric(5,2)  not null default 0  check (default_tax_rate between 0 and 100),
  default_discount_rate numeric(5,2)  not null default 0  check (default_discount_rate between 0 and 100),
  low_stock_threshold   numeric(14,3) not null default 5  check (low_stock_threshold >= 0),
  allow_negative_stock  boolean not null default false,
  animations_enabled    boolean not null default true,
  -- الوحدات المتاحة للنشاط، مثال: ["قطعة","كرتون","كيلو"]
  units                 jsonb not null default '["قطعة","كرتون","كيلو","جرام","لتر","علبة"]'
                        check (jsonb_typeof(units) = 'array' and pg_column_size(units) < 4096),
  -- تعريف الحقول المخصصة حسب النشاط، مثال:
  -- [{"key":"expiry_date","label":"تاريخ الصلاحية","type":"date"},{"key":"size","label":"المقاس","type":"text"}]
  product_fields        jsonb not null default '[]'
                        check (jsonb_typeof(product_fields) = 'array' and pg_column_size(product_fields) < 16384),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- 3.2 الفئات
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

-- 3.3 المنتجات
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name        text not null check (char_length(name) between 1 and 200),
  sku         text check (sku is null or char_length(sku) <= 64),
  barcode     text check (barcode is null or char_length(barcode) <= 64),
  unit        text not null default 'قطعة' check (char_length(unit) <= 30),
  track_stock boolean not null default true,            -- false للخدمات
  avg_cost    numeric(14,4) not null default 0 check (avg_cost >= 0),   -- متوسط التكلفة المرجح (WAC)
  sale_price  numeric(14,2) not null default 0 check (sale_price >= 0),
  stock_qty   numeric(14,3) not null default 0,          -- للقراءة فقط من الواجهة (يُحدَّث عبر الدوال)
  min_stock   numeric(14,3) check (min_stock is null or min_stock >= 0), -- null = استخدم الإعداد العام
  attributes  jsonb not null default '{}'
              check (jsonb_typeof(attributes) = 'object' and pg_column_size(attributes) < 8192),
  is_active   boolean not null default true,
  deleted_at  timestamptz,                               -- حذف ناعم: يبقى السجل للتاريخ والتدقيق
  notes       text check (notes is null or char_length(notes) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index products_owner_barcode_uq on public.products(owner_id, barcode) where barcode is not null and deleted_at is null;
create unique index products_owner_sku_uq     on public.products(owner_id, sku)     where sku is not null and deleted_at is null;
create index products_owner_cat_idx  on public.products(owner_id, category_id);
create index products_name_trgm_idx  on public.products using gin (name extensions.gin_trgm_ops);

-- 3.4 العملاء والموردون
create table public.parties (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       public.party_type not null default 'customer',
  name       text not null check (char_length(name) between 1 and 160),
  phone      text check (phone is null or char_length(phone) <= 30),
  address    text check (address is null or char_length(address) <= 300),
  notes      text check (notes is null or char_length(notes) <= 1000),
  -- موجب = مدين لنا (عميل عليه مبلغ) | سالب = ندين له (مورد له مبلغ)
  balance    numeric(14,2) not null default 0,
  is_active  boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index parties_name_trgm_idx on public.parties using gin (name extensions.gin_trgm_ops);
create index parties_owner_idx     on public.parties(owner_id, kind);

-- 3.5 عدّادات ترقيم الفواتير
create table public.counters (
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null,
  last_value bigint not null default 0,
  primary key (owner_id, kind)
);

-- 3.6 الفواتير (لا تُعدَّل؛ الحذف فقط عبر delete_invoice / purge_history التي تعكس الأثر وتُسجَّل في audit_log)
create table public.invoices (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_uuid         uuid not null,                       -- لمنع التكرار عند مزامنة الأوفلاين (Idempotency)
  type                public.invoice_type not null,
  number              text not null,
  party_id            uuid references public.parties(id) on delete restrict,
  original_invoice_id uuid references public.invoices(id) on delete restrict,
  invoice_date        timestamptz not null default now(),
  subtotal            numeric(14,2) not null check (subtotal >= 0),   -- بعد خصم الأصناف، قبل خصم الفاتورة
  discount            numeric(14,2) not null default 0 check (discount >= 0),
  tax_rate            numeric(5,2)  not null default 0 check (tax_rate between 0 and 100),
  tax_amount          numeric(14,2) not null default 0 check (tax_amount >= 0),
  total               numeric(14,2) not null check (total >= 0),
  paid_amount         numeric(14,2) not null default 0 check (paid_amount >= 0),
  payment_method      public.payment_method not null default 'cash',
  status              text not null check (status in ('paid','partial','unpaid')),
  profit              numeric(14,2) not null default 0,    -- موقّع: سالب في مرتجع المبيعات
  notes               text check (notes is null or char_length(notes) <= 1000),
  created_at          timestamptz not null default now(),
  unique (owner_id, client_uuid),
  unique (owner_id, number)
);
create index invoices_owner_date_idx  on public.invoices(owner_id, invoice_date desc);
create index invoices_owner_type_idx  on public.invoices(owner_id, type, invoice_date desc);
create index invoices_party_idx       on public.invoices(party_id);

-- 3.7 بنود الفواتير (مع تثبيت التكلفة لحظة البيع)
create table public.invoice_items (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  invoice_id   uuid not null references public.invoices(id) on delete cascade,
  product_id   uuid not null references public.products(id) on delete restrict,
  product_name text not null,                               -- لقطة من الاسم وقت الفاتورة
  unit         text not null,
  qty          numeric(14,3) not null check (qty > 0),
  unit_price   numeric(14,2) not null check (unit_price >= 0),
  discount     numeric(14,2) not null default 0 check (discount >= 0),
  unit_cost    numeric(14,4) not null check (unit_cost >= 0), -- التكلفة المثبّتة لحظة العملية
  line_net     numeric(14,2) not null,                     -- بعد توزيع خصم الفاتورة، قبل الضريبة
  line_profit  numeric(14,2) not null default 0,
  batch_no     text check (batch_no is null or char_length(batch_no) <= 64),
  expiry_date  date
);
create index invoice_items_invoice_idx on public.invoice_items(invoice_id);
create index invoice_items_product_idx on public.invoice_items(product_id);

-- 3.8 سجل حركات المخزون (Ledger)
create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete restrict,
  invoice_id  uuid references public.invoices(id) on delete restrict,
  type        public.movement_type not null,
  qty_change  numeric(14,3) not null,
  qty_before  numeric(14,3) not null,
  qty_after   numeric(14,3) not null,
  unit_cost   numeric(14,4),
  reason      text check (reason is null or char_length(reason) <= 300),
  created_at  timestamptz not null default now()
);
create index stock_mov_product_idx on public.stock_movements(product_id, created_at desc);
create index stock_mov_owner_idx   on public.stock_movements(owner_id, created_at desc);

-- 3.9 الدفعات (تحصيل من عميل / سداد لمورد، وكذلك المدفوع مع الفاتورة)
create table public.payments (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  party_id   uuid references public.parties(id) on delete restrict,
  invoice_id uuid references public.invoices(id) on delete restrict,
  direction  text not null check (direction in ('in','out')),   -- in = داخل لنا | out = خارج منا
  amount     numeric(14,2) not null check (amount > 0),
  method     public.payment_method not null default 'cash',
  note       text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index payments_owner_idx on public.payments(owner_id, created_at desc);
create index payments_party_idx on public.payments(party_id);

-- 3.10 المصروفات (لحساب صافي الربح)
create table public.expenses (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expense_date date not null default current_date,
  category     text not null check (char_length(category) between 1 and 80),
  amount       numeric(14,2) not null check (amount > 0),
  note         text check (note is null or char_length(note) <= 500),
  created_at   timestamptz not null default now()
);
create index expenses_owner_date_idx on public.expenses(owner_id, expense_date desc);

-- 3.11 لقطات النسخ الاحتياطي داخل Supabase
create table public.backups (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label      text check (label is null or char_length(label) <= 120),
  data       jsonb not null,
  created_at timestamptz not null default now()
);

-- 3.12 سجل التدقيق (للقراءة فقط من الواجهة؛ يُكتب بالـ triggers)
create table public.audit_log (
  id         bigint generated always as identity primary key,
  owner_id   uuid not null references auth.users(id) on delete cascade,
  table_name text not null,
  op         text not null,
  row_id     text,
  old_data   jsonb,
  new_data   jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_owner_idx on public.audit_log(owner_id, created_at desc);

create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb; v_new jsonb;
  noise text[] := array['updated_at','stock_qty','avg_cost','balance'];
  r jsonb;
begin
  if current_setting('app.skip_audit', true) = 'on' then return coalesce(new, old); end if;  -- الاستعادة تسجّل نفسها
  if tg_op <> 'INSERT' then v_old := to_jsonb(old) - noise; end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new) - noise; end if;
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;   -- تغيّر حقول الرصيد فقط: لا تسجيل
  r := coalesce(v_new, v_old);
  insert into public.audit_log(owner_id, table_name, op, row_id, old_data, new_data)
  values ((r->>'owner_id')::uuid, tg_table_name, tg_op, coalesce(r->>'id', r->>'owner_id'), v_old, v_new);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

create trigger trg_audit_products   after insert or update or delete on public.products   for each row execute function public.audit_row();
create trigger trg_audit_parties    after insert or update or delete on public.parties    for each row execute function public.audit_row();
create trigger trg_audit_categories after insert or update or delete on public.categories for each row execute function public.audit_row();
create trigger trg_audit_expenses   after insert or update or delete on public.expenses   for each row execute function public.audit_row();
create trigger trg_audit_settings   after insert or update or delete on public.settings   for each row execute function public.audit_row();
create trigger trg_audit_invoices   after insert or delete on public.invoices for each row execute function public.audit_row();
create trigger trg_audit_payments   after insert on public.payments for each row execute function public.audit_row();

alter table public.audit_log enable row level security;
create policy audit_select on public.audit_log for select to authenticated using (owner_id = (select auth.uid()));
grant select on public.audit_log to authenticated;

-- ---------- 4) Triggers ----------
create trigger trg_settings_upd  before update on public.settings  for each row execute function public.set_updated_at();
create trigger trg_products_upd  before update on public.products  for each row execute function public.set_updated_at();
create trigger trg_parties_upd   before update on public.parties   for each row execute function public.set_updated_at();

-- حماية المنتجات: الكمية لا تتغير إلا عبر الدوال، والمالك لا يتغير
create or replace function public.products_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.stock_qty := 0;                      -- الرصيد الافتتاحي عبر adjust_stock فقط
    return new;
  end if;
  new.owner_id := old.owner_id;
  if new.stock_qty is distinct from old.stock_qty
     and coalesce(current_setting('app.bypass_stock_guard', true), '') <> 'on' then
    raise exception 'stock_qty_is_read_only';
  end if;
  return new;
end $$;
create trigger trg_products_guard before insert or update on public.products
  for each row execute function public.products_guard();

-- ---------- 5) الدوال (تعمل كعمليات ذرية Atomic) ----------

-- 5.1 تسجيل فاتورة (بيع/شراء/مرتجع بيع/مرتجع شراء)
-- مثال payload:
-- { "client_uuid":"...", "type":"sale", "party_id":null, "invoice_date":"2026-12-02T10:00:00Z",
--   "discount":0, "tax_rate":14, "paid_amount":100, "payment_method":"cash", "notes":"",
--   "original_invoice_id":null,
--   "items":[{"product_id":"...","qty":2,"unit_price":50,"discount":0,"batch_no":null,"expiry_date":null}] }
create or replace function public.post_invoice(p jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_items     jsonb := p->'items';
  v_type      public.invoice_type;
  v_client    uuid;
  v_id        uuid;
  v_set       public.settings%rowtype;
  v_item      jsonb;
  v_prod      public.products%rowtype;
  v_orig      public.invoices%rowtype;
  v_pid       uuid;
  v_party     uuid;
  v_method    public.payment_method;
  v_date      timestamptz;
  v_qty       numeric;  v_price numeric;  v_ldisc numeric;  v_gross numeric;
  v_subtotal  numeric := 0;
  v_inv_disc  numeric;  v_tax_rate numeric;  v_tax numeric;  v_total numeric;  v_paid numeric;
  v_line_net  numeric;  v_cost numeric;  v_avg numeric;  v_new_avg numeric;
  v_profit    numeric;  v_tot_profit numeric := 0;
  v_before    numeric;  v_after numeric;
  v_orig_qty  numeric;  v_orig_cost numeric;  v_already numeric;
  v_dir       int;      -- اتجاه المخزون: +1 داخل، -1 خارج
  v_pdir      int;      -- اتجاه رصيد الطرف
  v_seq       bigint;   v_num text;  v_prefix text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  perform set_config('app.bypass_stock_guard', 'on', true);

  v_type   := (p->>'type')::public.invoice_type;
  v_client := coalesce(nullif(p->>'client_uuid','')::uuid, gen_random_uuid());

  -- Idempotency: نفس الفاتورة لا تُسجَّل مرتين عند إعادة المزامنة
  select id into v_id from public.invoices where owner_id = v_uid and client_uuid = v_client;
  if found then return v_id; end if;

  if v_items is null or jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) not between 1 and 500 then
    raise exception 'invalid_items';
  end if;

  select * into v_set from public.settings where owner_id = v_uid;
  if not found then
    insert into public.settings(owner_id) values (v_uid) returning * into v_set;
  end if;

  -- المرور الأول: الإجمالي الفرعي
  for v_item in select e from jsonb_array_elements(v_items) e loop
    v_qty   := (v_item->>'qty')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    v_ldisc := coalesce((v_item->>'discount')::numeric, 0);
    if v_qty is null or v_qty <= 0 or v_price is null or v_price < 0
       or v_ldisc < 0 or v_ldisc > v_qty * v_price then
      raise exception 'invalid_item';
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_price - v_ldisc, 2);
  end loop;

  v_inv_disc := coalesce((p->>'discount')::numeric, 0);
  if v_inv_disc < 0 or v_inv_disc > v_subtotal then raise exception 'invalid_discount'; end if;

  v_tax_rate := coalesce((p->>'tax_rate')::numeric, v_set.default_tax_rate);
  if v_tax_rate < 0 or v_tax_rate > 100 then raise exception 'invalid_tax_rate'; end if;

  v_tax   := round((v_subtotal - v_inv_disc) * v_tax_rate / 100, 2);
  v_total := (v_subtotal - v_inv_disc) + v_tax;
  v_paid  := coalesce((p->>'paid_amount')::numeric, v_total);
  if v_paid < 0 or v_paid > v_total then raise exception 'invalid_paid_amount'; end if;

  v_party := nullif(p->>'party_id','')::uuid;
  if v_party is not null
     and not exists (select 1 from public.parties where id = v_party and owner_id = v_uid) then
    raise exception 'invalid_party';
  end if;
  if v_paid < v_total and v_party is null then raise exception 'party_required_for_credit'; end if;

  v_method := coalesce(nullif(p->>'payment_method','')::public.payment_method, 'cash');
  v_date   := coalesce(nullif(p->>'invoice_date','')::timestamptz, now());
  if v_date > now() + interval '1 day' then raise exception 'invalid_date'; end if;

  -- المرتجعات: ربط بالفاتورة الأصلية (اختياري لكن موصى به)
  if v_type in ('sale_return','purchase_return') and nullif(p->>'original_invoice_id','') is not null then
    select * into v_orig from public.invoices
      where id = (p->>'original_invoice_id')::uuid and owner_id = v_uid;
    if not found
       or (v_type = 'sale_return'     and v_orig.type <> 'sale')
       or (v_type = 'purchase_return' and v_orig.type <> 'purchase') then
      raise exception 'invalid_original_invoice';
    end if;
  end if;

  -- ترقيم الفاتورة
  v_prefix := case v_type when 'sale' then 'S' when 'purchase' then 'P'
                          when 'sale_return' then 'SR' else 'PR' end;
  insert into public.counters(owner_id, kind, last_value) values (v_uid, v_type::text, 1)
    on conflict (owner_id, kind) do update set last_value = public.counters.last_value + 1
    returning last_value into v_seq;
  v_num := v_prefix || '-' || lpad(v_seq::text, 6, '0');

  v_dir  := case when v_type in ('sale','purchase_return') then -1 else 1 end;
  v_pdir := case when v_type in ('sale','purchase_return') then  1 else -1 end;

  insert into public.invoices(owner_id, client_uuid, type, number, party_id, original_invoice_id,
         invoice_date, subtotal, discount, tax_rate, tax_amount, total, paid_amount,
         payment_method, status, profit, notes)
  values (v_uid, v_client, v_type, v_num, v_party, v_orig.id,
         v_date, v_subtotal, v_inv_disc, v_tax_rate, v_tax, v_total, v_paid,
         v_method,
         case when v_paid >= v_total then 'paid' when v_paid > 0 then 'partial' else 'unpaid' end,
         0, left(p->>'notes', 1000))
  returning id into v_id;

  -- المرور الثاني: ترتيب بالمنتج لتفادي Deadlock، ثم قفل الصف وتطبيق الحركة
  for v_item in select e from jsonb_array_elements(v_items) e order by e->>'product_id' loop
    v_pid := (v_item->>'product_id')::uuid;
    select * into v_prod from public.products where id = v_pid and owner_id = v_uid and deleted_at is null for update;
    if not found then raise exception 'product_not_found'; end if;

    v_qty   := (v_item->>'qty')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    v_ldisc := coalesce((v_item->>'discount')::numeric, 0);
    v_gross := round(v_qty * v_price - v_ldisc, 2);
    v_line_net := case when v_subtotal > 0
                       then round(v_gross - v_inv_disc * v_gross / v_subtotal, 2) else 0 end;

    v_avg  := v_prod.avg_cost;
    v_cost := v_avg;                                       -- بيع / مرتجع شراء: بالمتوسط الحالي
    if v_type = 'purchase' then
      v_cost := round(v_line_net / v_qty, 4);              -- تكلفة الشراء الفعلية بعد الخصم وقبل الضريبة
    elsif v_orig.id is not null then
      select sum(ii.qty), sum(ii.qty * ii.unit_cost) / nullif(sum(ii.qty), 0)
        into v_orig_qty, v_orig_cost
        from public.invoice_items ii where ii.invoice_id = v_orig.id and ii.product_id = v_pid;
      if v_orig_qty is null then raise exception 'product_not_in_original_invoice'; end if;
      select coalesce(sum(ii.qty), 0) into v_already
        from public.invoice_items ii join public.invoices i on i.id = ii.invoice_id
        where i.original_invoice_id = v_orig.id and ii.product_id = v_pid;
      if v_already + v_qty > v_orig_qty then raise exception 'return_exceeds_original'; end if;
      if v_type = 'sale_return' then v_cost := round(v_orig_cost, 4); end if;  -- يعود بتكلفته الأصلية
    end if;

    if v_prod.track_stock then
      v_before := v_prod.stock_qty;
      v_after  := v_before + v_dir * v_qty;
      if v_after < 0 and not v_set.allow_negative_stock then
        raise exception 'insufficient_stock: %', v_prod.name;
      end if;
      if v_dir = 1 then      -- شراء أو مرتجع بيع: إعادة حساب المتوسط المرجح
        v_new_avg := case when v_before <= 0 then v_cost
                          else round((v_before * v_avg + v_qty * v_cost) / (v_before + v_qty), 4) end;
      else
        v_new_avg := v_avg;
      end if;
      update public.products set stock_qty = v_after, avg_cost = v_new_avg where id = v_pid;
      insert into public.stock_movements(owner_id, product_id, invoice_id, type, qty_change,
                                         qty_before, qty_after, unit_cost, reason)
      values (v_uid, v_pid, v_id, v_type::text::public.movement_type, v_dir * v_qty,
              v_before, v_after, v_cost, v_num);
    end if;

    v_profit := case v_type
                  when 'sale'        then v_line_net - v_qty * v_cost
                  when 'sale_return' then -(v_line_net - v_qty * v_cost)
                  else 0 end;
    v_profit := round(v_profit, 2);
    v_tot_profit := v_tot_profit + v_profit;

    insert into public.invoice_items(owner_id, invoice_id, product_id, product_name, unit, qty,
           unit_price, discount, unit_cost, line_net, line_profit, batch_no, expiry_date)
    values (v_uid, v_id, v_pid, v_prod.name, v_prod.unit, v_qty, v_price, v_ldisc, v_cost,
            v_line_net, v_profit, left(v_item->>'batch_no', 64),
            nullif(v_item->>'expiry_date','')::date);
  end loop;

  update public.invoices set profit = v_tot_profit where id = v_id;

  if v_party is not null and v_total - v_paid <> 0 then
    update public.parties set balance = balance + v_pdir * (v_total - v_paid) where id = v_party;
  end if;

  if v_paid > 0 then
    insert into public.payments(owner_id, party_id, invoice_id, direction, amount, method)
    values (v_uid, v_party, v_id,
            case when v_type in ('sale','purchase_return') then 'in' else 'out' end,
            v_paid, v_method);
  end if;

  return v_id;
end $$;

-- 5.2 تعديل جرد يدوي / رصيد افتتاحي
create or replace function public.adjust_stock(
  p_product_id uuid,
  p_new_qty    numeric,
  p_reason     text    default null,
  p_unit_cost  numeric default null,
  p_opening    boolean default false
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_prod public.products%rowtype;
  v_diff numeric;
  v_new_avg numeric;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'invalid_qty'; end if;
  if not p_opening and coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if p_unit_cost is not null and p_unit_cost < 0 then raise exception 'invalid_cost'; end if;
  perform set_config('app.bypass_stock_guard', 'on', true);

  select * into v_prod from public.products where id = p_product_id and owner_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'product_not_found'; end if;
  if not v_prod.track_stock then raise exception 'product_not_stock_tracked'; end if;

  v_diff := p_new_qty - v_prod.stock_qty;
  if v_diff = 0 then return; end if;

  v_new_avg := v_prod.avg_cost;
  if p_unit_cost is not null and v_diff > 0 then
    v_new_avg := case when v_prod.stock_qty <= 0 then p_unit_cost
                      else round((v_prod.stock_qty * v_prod.avg_cost + v_diff * p_unit_cost)
                                 / (v_prod.stock_qty + v_diff), 4) end;
  end if;

  update public.products set stock_qty = p_new_qty, avg_cost = v_new_avg where id = p_product_id;
  insert into public.stock_movements(owner_id, product_id, type, qty_change, qty_before, qty_after, unit_cost, reason)
  values (v_uid, p_product_id,
          case when p_opening then 'opening'::public.movement_type else 'adjustment'::public.movement_type end,
          v_diff, v_prod.stock_qty, p_new_qty, v_new_avg, left(p_reason, 300));
end $$;

-- 5.3 تحصيل من عميل (in) أو سداد لمورد (out)
create or replace function public.record_payment(
  p_party_id  uuid,
  p_amount    numeric,
  p_direction text,
  p_method    public.payment_method default 'cash',
  p_note      text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  if p_direction not in ('in','out') then raise exception 'invalid_direction'; end if;
  if not exists (select 1 from public.parties where id = p_party_id and owner_id = v_uid) then
    raise exception 'invalid_party';
  end if;

  insert into public.payments(owner_id, party_id, direction, amount, method, note)
  values (v_uid, p_party_id, p_direction, p_amount, p_method, left(p_note, 300))
  returning id into v_id;

  update public.parties
     set balance = balance + case when p_direction = 'in' then -p_amount else p_amount end
   where id = p_party_id and owner_id = v_uid;
  return v_id;
end $$;

-- ---------- 6) Views للتقارير (تحترم RLS) ----------
-- ملاحظة: التاريخ محسوب بتوقيت القاهرة؛ غيّره إن لزم.
create or replace view public.v_daily_summary with (security_invoker = true) as
select i.owner_id,
       (i.invoice_date at time zone 'Africa/Cairo')::date as day,
       sum(case i.type when 'sale'     then i.subtotal - i.discount
                       when 'sale_return' then -(i.subtotal - i.discount) else 0 end) as sales_net,
       sum(case i.type when 'purchase' then i.subtotal - i.discount
                       when 'purchase_return' then -(i.subtotal - i.discount) else 0 end) as purchases_net,
       sum(i.profit) as gross_profit,
       count(*) filter (where i.type = 'sale') as sales_count
from public.invoices i
group by 1, 2;

create or replace view public.v_low_stock with (security_invoker = true) as
select p.*
from public.products p
join public.settings s on s.owner_id = p.owner_id
where p.is_active and p.track_stock
  and p.stock_qty <= coalesce(p.min_stock, s.low_stock_threshold);

create or replace view public.v_inventory_value with (security_invoker = true) as
select owner_id,
       sum(stock_qty * avg_cost) as cost_value,
       sum(stock_qty * sale_price) as retail_value
from public.products
where is_active and track_stock
group by owner_id;

-- ---------- 7) Row Level Security ----------
do $$
declare t text;
begin
  -- جداول يقرأ ويكتب فيها المالك مباشرة
  foreach t in array array['settings','categories','products','parties','expenses','backups'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($f$create policy owner_all on public.%I for all to authenticated
                      using (owner_id = (select auth.uid()))
                      with check (owner_id = (select auth.uid()))$f$, t);
  end loop;

  -- جداول السجل المالي: قراءة فقط؛ الكتابة عبر الدوال فقط
  foreach t in array array['invoices','invoice_items','stock_movements','payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format($f$create policy owner_select on public.%I for select to authenticated
                      using (owner_id = (select auth.uid()))$f$, t);
  end loop;

  -- العدّادات: لا سياسات = لا وصول من الواجهة
  alter table public.counters enable row level security;
end $$;

-- ---------- 8) Grants (دفاع إضافي) ----------
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
revoke insert, update, delete on public.invoices, public.invoice_items,
       public.stock_movements, public.payments, public.counters from authenticated;
revoke all on public.counters from authenticated;

grant execute on function public.post_invoice(jsonb) to authenticated;
grant execute on function public.adjust_stock(uuid, numeric, text, numeric, boolean) to authenticated;
grant execute on function public.record_payment(uuid, numeric, text, public.payment_method, text) to authenticated;

-- صلاحيات صريحة لدور authenticated (مشاريع Supabase الحديثة لا تمنحها تلقائياً للجداول الجديدة؛
-- بدونها يرجع الطلب 403 permission denied رغم نجاح تسجيل الدخول). RLS يبقى هو الحاجز الفعلي.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.settings, public.categories, public.products,
      public.parties, public.expenses, public.backups to authenticated;
grant select on public.invoices, public.invoice_items, public.stock_movements, public.payments to authenticated;
grant select on public.v_daily_summary, public.v_low_stock, public.v_inventory_value to authenticated;

-- منع أي جداول/دوال مستقبلية من أن تُمنح للـ anon تلقائياً
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on functions from anon;

-- =====================================================================
-- تم. الخطوات اليدوية التالية (من لوحة Supabase) مذكورة في ARCHITECTURE.md
-- =====================================================================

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
  perform set_config('app.skip_audit', 'on', true);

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
  insert into public.audit_log(owner_id, table_name, op, new_data) values (v_uid, 'backup', 'RESTORE', v_counts);
  return v_counts;
end $$;

revoke execute on function public._with_owner(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.restore_backup(jsonb) from public, anon;
grant  execute on function public.restore_backup(jsonb) to authenticated;

-- ---------- 8) حذف الفواتير وتنظيف السجلات (عكس الأثر + تدقيق) ----------
-- حذف فاتورة واحدة: يعيد المخزون وأرصدة الطرف تلقائياً ويحذف حركاتها من سجل المخزون (فيبقى السجل مطابقاً للكمية).
create or replace function public.delete_invoice(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invoices%rowtype;
  v_set public.settings%rowtype;
  v_prod public.products%rowtype;
  r record;
  v_dir int; v_pdir int; v_after numeric;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_inv from public.invoices where id = p_id and owner_id = v_uid for update;
  if not found then raise exception 'invoice_not_found'; end if;
  if exists (select 1 from public.invoices where original_invoice_id = p_id and owner_id = v_uid) then
    raise exception 'has_returns';                     -- احذف المرتجعات أولاً
  end if;
  perform set_config('app.bypass_stock_guard', 'on', true);
  select * into v_set from public.settings where owner_id = v_uid;

  v_dir  := case when v_inv.type in ('sale','purchase_return') then -1 else 1 end;
  v_pdir := case when v_inv.type in ('sale','purchase_return') then  1 else -1 end;

  for r in select product_id, sum(qty) as q from public.invoice_items
            where invoice_id = p_id group by product_id order by product_id loop
    select * into v_prod from public.products where id = r.product_id and owner_id = v_uid for update;
    if found and v_prod.track_stock then
      v_after := v_prod.stock_qty - v_dir * r.q;
      if v_after < 0 and not coalesce(v_set.allow_negative_stock, false) then
        raise exception 'insufficient_stock: %', v_prod.name;
      end if;
      update public.products set stock_qty = v_after where id = v_prod.id;
    end if;
  end loop;

  if v_inv.party_id is not null then
    update public.parties set balance = balance - v_pdir * (v_inv.total - v_inv.paid_amount)
     where id = v_inv.party_id and owner_id = v_uid;
  end if;

  delete from public.payments        where invoice_id = p_id and owner_id = v_uid;
  delete from public.stock_movements where invoice_id = p_id and owner_id = v_uid;
  delete from public.invoices        where id = p_id and owner_id = v_uid;   -- البنود تُحذف بالتتالي
end $$;

-- مسح سجلات كاملة: مبيعات / مشتريات / سجل حركات المخزون (للتنظيف بعد التجربة).
-- p_zero_stock: يصفّر الكميات والتكلفة (يتطلب p_stock). غير ذلك تبقى الكميات ويُعاد بناء السجل برصيد افتتاحي.
create or replace function public.purge_history(
  p_sales boolean, p_purchases boolean, p_stock boolean, p_zero_stock boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '180s'
as $$
declare
  v_uid uuid := auth.uid();
  v_types text[] := '{}';
  n_inv bigint := 0; n_mov bigint := 0;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not (coalesce(p_sales,false) or coalesce(p_purchases,false) or coalesce(p_stock,false)) then
    raise exception 'nothing_selected';
  end if;
  if coalesce(p_zero_stock,false) and not coalesce(p_stock,false) then raise exception 'zero_requires_stock'; end if;
  perform set_config('app.bypass_stock_guard', 'on', true);
  perform set_config('app.skip_audit', 'on', true);

  if p_sales     then v_types := v_types || array['sale','sale_return']; end if;
  if p_purchases then v_types := v_types || array['purchase','purchase_return']; end if;

  if cardinality(v_types) > 0 then
    -- أرصدة العملاء/الموردين: نطرح أثر الفواتير المحذوفة فقط (لا نمس الدفعات المستقلة)
    update public.parties p set balance = p.balance - d.x
      from (select i.party_id,
                   sum(case when i.type in ('sale','purchase_return') then 1 else -1 end * (i.total - i.paid_amount)) as x
              from public.invoices i
             where i.owner_id = v_uid and i.type::text = any (v_types) and i.party_id is not null
             group by i.party_id) d
     where p.id = d.party_id and p.owner_id = v_uid;

    -- إن لم نمسح سجل المخزون كاملاً: نعوّض حركات الفواتير المحذوفة بتسوية واحدة لكل منتج ليبقى السجل مطابقاً للكمية
    if not coalesce(p_stock,false) then
      insert into public.stock_movements(owner_id, product_id, type, qty_change, qty_before, qty_after, unit_cost, reason)
      select v_uid, m.product_id, 'adjustment', sum(m.qty_change), pr.stock_qty - sum(m.qty_change), pr.stock_qty,
             pr.avg_cost, 'archived history'
        from public.stock_movements m join public.products pr on pr.id = m.product_id
       where m.owner_id = v_uid
         and m.invoice_id in (select id from public.invoices where owner_id = v_uid and type::text = any (v_types))
       group by m.product_id, pr.stock_qty, pr.avg_cost
      having sum(m.qty_change) <> 0;
    end if;

    delete from public.payments where owner_id = v_uid
      and invoice_id in (select id from public.invoices where owner_id = v_uid and type::text = any (v_types));
    delete from public.stock_movements where owner_id = v_uid
      and invoice_id in (select id from public.invoices where owner_id = v_uid and type::text = any (v_types));
    update public.invoices set original_invoice_id = null where owner_id = v_uid and type::text = any (v_types);
    delete from public.invoices where owner_id = v_uid and type::text = any (v_types);
    get diagnostics n_inv = row_count;
    delete from public.counters where owner_id = v_uid and kind = any (v_types);
  end if;

  if coalesce(p_stock,false) then
    delete from public.stock_movements where owner_id = v_uid;
    get diagnostics n_mov = row_count;
    if coalesce(p_zero_stock,false) then
      update public.products set stock_qty = 0, avg_cost = 0 where owner_id = v_uid and track_stock;
    else
      insert into public.stock_movements(owner_id, product_id, type, qty_change, qty_before, qty_after, unit_cost, reason)
      select v_uid, id, 'opening', stock_qty, 0, stock_qty, avg_cost, 'rebase after purge'
        from public.products where owner_id = v_uid and track_stock and stock_qty <> 0;
    end if;
  end if;

  insert into public.audit_log(owner_id, table_name, op, new_data)
  values (v_uid, 'history', 'PURGE', jsonb_build_object('sales', coalesce(p_sales,false), 'purchases', coalesce(p_purchases,false),
          'stock', coalesce(p_stock,false), 'zero_stock', coalesce(p_zero_stock,false), 'invoices', n_inv, 'movements', n_mov));
  return jsonb_build_object('invoices', n_inv, 'movements', n_mov);
end $$;

revoke execute on function public.delete_invoice(uuid) from public, anon;
revoke execute on function public.purge_history(boolean, boolean, boolean, boolean) from public, anon;
grant  execute on function public.delete_invoice(uuid) to authenticated;
grant  execute on function public.purge_history(boolean, boolean, boolean, boolean) to authenticated;

-- ---------- 9) صفحة الإدارة: صحة النظام وفحص السلامة (قراءة فقط) ----------
create or replace function public.admin_health()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'products',      (select count(*) from public.products  where owner_id = v_uid and deleted_at is null),
      'parties',       (select count(*) from public.parties   where owner_id = v_uid and deleted_at is null),
      'categories',    (select count(*) from public.categories where owner_id = v_uid),
      'invoices',      (select count(*) from public.invoices  where owner_id = v_uid),
      'invoice_items', (select count(*) from public.invoice_items where owner_id = v_uid),
      'stock_movements',(select count(*) from public.stock_movements where owner_id = v_uid),
      'payments',      (select count(*) from public.payments  where owner_id = v_uid),
      'expenses',      (select count(*) from public.expenses  where owner_id = v_uid),
      'audit_log',     (select count(*) from public.audit_log where owner_id = v_uid),
      'backups',       (select count(*) from public.backups   where owner_id = v_uid)),
    'deleted', jsonb_build_object(
      'products', (select count(*) from public.products where owner_id = v_uid and deleted_at is not null),
      'parties',  (select count(*) from public.parties  where owner_id = v_uid and deleted_at is not null)),
    'db_size', pg_database_size(current_database()),
    'last_snapshot', (select max(created_at) from public.backups where owner_id = v_uid),
    'email', (select email from auth.users where id = v_uid),
    'last_sign_in', (select last_sign_in_at from auth.users where id = v_uid));
end $$;

create or replace function public.check_integrity()
returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '60s'
as $$
declare
  v_uid uuid := auth.uid();
  a jsonb; b jsonb; c jsonb; d jsonb; e jsonb; f jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into a from (
    select p.id, p.name, p.stock_qty, coalesce(sum(m.qty_change), 0) as ledger
      from public.products p left join public.stock_movements m on m.product_id = p.id
     where p.owner_id = v_uid and p.track_stock
     group by p.id having p.stock_qty <> coalesce(sum(m.qty_change), 0) limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into b from (
    select * from (
      select pa.id, pa.name, pa.balance,
             coalesce((select sum(case when i.type in ('sale','purchase_return') then 1 else -1 end * (i.total - i.paid_amount))
                         from public.invoices i where i.party_id = pa.id), 0)
           + coalesce((select sum(case when y.direction = 'in' then -y.amount else y.amount end)
                         from public.payments y where y.party_id = pa.id and y.invoice_id is null), 0) as expected
        from public.parties pa where pa.owner_id = v_uid) q
     where q.balance <> q.expected limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into c from (
    select i.id, i.number, i.total, i.subtotal - i.discount as expected_net, coalesce(sum(ii.line_net), 0) as items_net
      from public.invoices i left join public.invoice_items ii on ii.invoice_id = i.id
     where i.owner_id = v_uid
     group by i.id
    having abs(coalesce(sum(ii.line_net), 0) - (i.subtotal - i.discount)) > 0.01 * count(ii.id) + 0.01
        or abs(i.total - (i.subtotal - i.discount + i.tax_amount)) > 0.01
     limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into d from (
    select i.id, i.number, i.paid_amount, coalesce(sum(y.amount), 0) as payments
      from public.invoices i left join public.payments y on y.invoice_id = i.id
     where i.owner_id = v_uid
     group by i.id having i.paid_amount <> coalesce(sum(y.amount), 0) limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into e from (
    select id, name, stock_qty from public.products
     where owner_id = v_uid and track_stock and deleted_at is null and stock_qty < 0 limit 50) x;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into f from (
    select 'party' as kind, id, name, balance as value from public.parties
     where owner_id = v_uid and deleted_at is not null and balance <> 0
    union all
    select 'product', id, name, stock_qty from public.products
     where owner_id = v_uid and deleted_at is not null and stock_qty <> 0
    limit 50) x;

  return jsonb_build_object('stock_ledger', a, 'party_balance', b, 'invoice_totals', c,
                            'invoice_payments', d, 'negative_stock', e, 'deleted_with_value', f,
                            'checked_at', now());
end $$;

revoke execute on function public.admin_health() from public, anon;
revoke execute on function public.check_integrity() from public, anon;
grant  execute on function public.admin_health() to authenticated;
grant  execute on function public.check_integrity() to authenticated;

-- ---------- 10) التحقق بخطوتين (MFA): فرض aal2 لمن فعّله ----------
-- mfa_ok(): true إن كانت الجلسة aal2 أو لم يفعّل المستخدم أي عامل تحقق (فلا يُقفل من لم يفعّله).
create or replace function public.mfa_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                      where f.user_id = (select auth.uid()) and f.status = 'verified');
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

create or replace function public.mfa_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not public.mfa_ok() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return null;
end $$;

create trigger trg_mfa_settings       before insert or update or delete on public.settings for each statement execute function public.mfa_guard();
create trigger trg_mfa_categories     before insert or update or delete on public.categories for each statement execute function public.mfa_guard();
create trigger trg_mfa_products       before insert or update or delete on public.products for each statement execute function public.mfa_guard();
create trigger trg_mfa_parties        before insert or update or delete on public.parties for each statement execute function public.mfa_guard();
create trigger trg_mfa_expenses       before insert or update or delete on public.expenses for each statement execute function public.mfa_guard();
create trigger trg_mfa_backups        before insert or update or delete on public.backups for each statement execute function public.mfa_guard();
create trigger trg_mfa_invoices       before insert or update or delete on public.invoices for each statement execute function public.mfa_guard();
create trigger trg_mfa_invoice_items  before insert or update or delete on public.invoice_items for each statement execute function public.mfa_guard();
create trigger trg_mfa_stock_movements before insert or update or delete on public.stock_movements for each statement execute function public.mfa_guard();
create trigger trg_mfa_payments       before insert or update or delete on public.payments for each statement execute function public.mfa_guard();
create trigger trg_mfa_counters       before insert or update or delete on public.counters for each statement execute function public.mfa_guard();

create policy mfa_select_settings on public.settings as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_categories on public.categories as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_products on public.products as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_parties on public.parties as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_expenses on public.expenses as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_backups on public.backups as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_invoices on public.invoices as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_invoice_items on public.invoice_items as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_stock_movements on public.stock_movements as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_payments on public.payments as restrictive for select to authenticated using (public.mfa_ok());
create policy mfa_select_audit_log on public.audit_log as restrictive for select to authenticated using (public.mfa_ok());
