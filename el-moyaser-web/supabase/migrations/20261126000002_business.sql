-- =============================================================================
-- El Moyaser web — business functions (the only write path for the API)
--
-- Every public function here is SECURITY DEFINER with search_path = '' and starts
-- with app.require(shop, pages): the caller must be an active member of the shop
-- with access to one of those pages. Errors use stable codes ("insufficient_stock",
-- "forbidden", ...) that the UI translates.
-- Calculations mirror the desktop app (see src/lib/calc for the same rules in TS).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------
create or replace function app.fail(p_code text, p_detail text default null)
returns void language plpgsql as $$
begin
  raise exception '%', p_code using detail = coalesce(p_detail, ''), errcode = 'P0001';
end $$;

create or replace function app.require(p_shop uuid, p_pages text[])
returns public.shop_members
language plpgsql stable security definer set search_path = ''
as $$
declare m public.shop_members;
begin
  if (select auth.uid()) is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select * into m from public.shop_members
   where shop_id = p_shop and user_id = (select auth.uid()) and is_active;
  if not found then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if not app.can_any(p_shop, p_pages) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return m;
end $$;

create or replace function app.require_manager(p_shop uuid)
returns public.shop_members
language plpgsql stable security definer set search_path = ''
as $$
declare m public.shop_members;
begin
  m := app.require(p_shop, array['users']);  -- 'users' is manager-only in app.can
  if m.role <> 'manager' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return m;
end $$;

-- Money: NULL/'' -> default; rejects negative and absurd values (same cap as desktop)
create or replace function app.money(p jsonb, p_key text, p_default numeric default 0)
returns numeric language plpgsql immutable as $$
declare v text := p ->> p_key; n numeric;
begin
  if v is null or v = '' then return p_default; end if;
  begin n := v::numeric; exception when others then perform app.fail('invalid_number', p_key); end;
  if n < 0 then perform app.fail('negative_amount', p_key); end if;
  if n > 1000000000 then perform app.fail('amount_too_large', p_key); end if;
  return round(n, 2);
end $$;

create or replace function app.int(p jsonb, p_key text, p_default integer default 0)
returns integer language plpgsql immutable as $$
declare v text := p ->> p_key; n numeric;
begin
  if v is null or v = '' then return p_default; end if;
  begin n := v::numeric; exception when others then perform app.fail('invalid_number', p_key); end;
  if n <> trunc(n) then perform app.fail('integer_required', p_key); end if;
  return n::integer;
end $$;

create or replace function app.txt(p jsonb, p_key text, p_max integer default 1000)
returns text language sql immutable as $$
  select nullif(left(btrim(coalesce(p ->> p_key, '')), p_max), '')
$$;

create or replace function app.date_or_null(p jsonb, p_key text)
returns date language plpgsql immutable as $$
declare v text := nullif(btrim(coalesce(p ->> p_key, '')), '');
begin
  if v is null then return null; end if;
  begin return v::date; exception when others then perform app.fail('invalid_date', p_key); end;
end $$;

create or replace function app.today()
returns date language sql stable as $$ select (now() at time zone 'Africa/Algiers')::date $$;

-- REP-20261126-0001 ... (per shop, per day)
create or replace function app.next_number(p_shop uuid, p_prefix text)
returns text language plpgsql security definer set search_path = '' as $$
declare n integer; d date := app.today();
begin
  insert into public.doc_counters as c (shop_id, prefix, day, last) values (p_shop, p_prefix, d, 1)
  on conflict (shop_id, prefix, day) do update set last = c.last + 1
  returning last into n;
  return p_prefix || '-' || to_char(d, 'YYYYMMDD') || '-' || lpad(n::text, 4, '0');
end $$;

-- Cash ledger append. balance_after = previous balance + amount (per-shop lock keeps it serial).
create or replace function app.cash_add(
  p_shop uuid, p_kind text, p_amount numeric, p_reason text,
  p_ref_id bigint, p_ref_type text, m public.shop_members
) returns numeric
language plpgsql security definer set search_path = '' as $$
declare prev numeric; nb numeric; sh bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('cash:' || p_shop::text, 0));
  select balance_after into prev from public.cash_movements where shop_id = p_shop order by id desc limit 1;
  nb := round(coalesce(prev, 0) + p_amount, 2);
  select id into sh from public.shifts where shop_id = p_shop and status = 'open';
  insert into public.cash_movements (shop_id, kind, amount, balance_after, reason, reference_id, reference_type, shift_id, user_id, user_name)
  values (p_shop, p_kind, round(p_amount, 2), nb, p_reason, p_ref_id, p_ref_type, sh, m.user_id, m.full_name);
  return nb;
end $$;

create or replace function app.cash_balance(p_shop uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select balance_after from public.cash_movements where shop_id = p_shop order by id desc limit 1), 0)
$$;

-- Stock change + log line. p_delta is the signed change to quantity.
create or replace function app.stock_move(
  p_shop uuid, p_product bigint, p_type text, p_delta integer, p_reason text,
  p_ref_id bigint, p_ref_type text, p_unit_price numeric, p_supplier bigint, p_customer bigint,
  m public.shop_members
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.products set quantity = quantity + p_delta, updated_at = now()
   where id = p_product and shop_id = p_shop;
  if not found then perform app.fail('product_not_found'); end if;
  insert into public.stock_movements (shop_id, product_id, movement_type, quantity, reason, reference_id, reference_type,
                                      unit_price, supplier_id, customer_id, user_id, user_name)
  values (p_shop, p_product, p_type, case when p_type = 'adjustment' then p_delta else abs(p_delta) end, p_reason,
          p_ref_id, p_ref_type, p_unit_price, p_supplier, p_customer, m.user_id, m.full_name);
end $$;

-- Remaining on a customer / supplier debt (payments are append-only rows)
create or replace function app.debt_remaining(p_kind text, p_debt bigint)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare amt numeric; paid numeric;
begin
  if p_kind = 'customer' then
    select amount into amt from public.customer_debts where id = p_debt and voided_at is null;
  else
    select amount into amt from public.supplier_debts where id = p_debt and voided_at is null;
  end if;
  if amt is null then return null; end if;
  select coalesce(sum(amount), 0) into paid from public.debt_payments where debt_kind = p_kind and debt_id = p_debt;
  return greatest(round(amt - paid, 2), 0);
end $$;

create or replace function app.customer_open_debt(p_shop uuid, p_customer bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(greatest(d.amount - coalesce((select sum(x.amount) from public.debt_payments x
                                                     where x.debt_kind = 'customer' and x.debt_id = d.id), 0), 0)), 0)
  from public.customer_debts d
  where d.shop_id = p_shop and d.customer_id = p_customer and d.voided_at is null
$$;

create or replace function app.check_customer(p_shop uuid, p_customer bigint)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if p_customer is null then return null; end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop) then
    perform app.fail('customer_not_found');
  end if;
  return p_customer;
end $$;

-- ---------------------------------------------------------------------------
-- Onboarding and members
-- ---------------------------------------------------------------------------
create or replace function public.create_shop(p_slug text, p_name text, p_full_name text, p_username text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); sid uuid; s text := lower(btrim(p_slug));
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if s !~ '^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$' or s in ('www', 'app', 'api', 'admin', 'mail', 'static') then
    perform app.fail('invalid_slug');
  end if;
  if exists (select 1 from public.shops where slug = s) then perform app.fail('slug_taken'); end if;
  if coalesce(btrim(p_name), '') = '' then perform app.fail('shop_name_required'); end if;

  insert into public.shops (slug, name, owner_id) values (s, btrim(p_name), uid) returning id into sid;
  insert into public.shop_members (shop_id, user_id, username, full_name, role)
  values (sid, uid, lower(btrim(p_username)), coalesce(nullif(btrim(p_full_name), ''), btrim(p_name)), 'manager');
  insert into public.shop_settings (shop_id, shop_name) values (sid, btrim(p_name));
  return sid;
end $$;

create or replace function public.touch_login(p_shop uuid)
returns void language sql security definer set search_path = '' as $$
  update public.shop_members set last_login = now()
   where shop_id = p_shop and user_id = (select auth.uid()) and is_active
$$;

create or replace function public.member_set_prefs(p_shop uuid, p_language text, p_theme text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.shop_members
     set language = coalesce(nullif(p_language, ''), language),
         theme = coalesce(nullif(p_theme, ''), theme)
   where shop_id = p_shop and user_id = (select auth.uid());
end $$;

-- Valid page keys a manager can grant (users and backup stay manager-only)
create or replace function app.grantable_pages()
returns text[] language sql immutable as $$
  select array['dashboard', 'pos', 'repairs', 'inventory', 'stock_log', 'customers', 'debts', 'trade_in',
               'suppliers', 'cash', 'reports', 'zakat', 'settings']
$$;

create or replace function public.member_update(p_shop uuid, p_user uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare me public.shop_members := app.require_manager(p_shop);
        cur public.shop_members; new_role text; new_active boolean; new_pages text[];
begin
  select * into cur from public.shop_members where shop_id = p_shop and user_id = p_user;
  if not found then perform app.fail('member_not_found'); end if;
  new_role := coalesce(app.txt(p, 'role', 20), cur.role);
  if new_role not in ('manager', 'cashier', 'technician') then perform app.fail('invalid_role'); end if;
  new_active := coalesce((p ->> 'is_active')::boolean, cur.is_active);

  if p ? 'pages' then
    if jsonb_typeof(p -> 'pages') = 'null' then new_pages := null;
    else
      select array_agg(distinct v) into new_pages
        from jsonb_array_elements_text(p -> 'pages') v where v = any (app.grantable_pages());
      if new_pages is null then perform app.fail('pages_required'); end if;
    end if;
  else
    new_pages := cur.pages;
  end if;
  if new_role = 'manager' then new_pages := null; end if;

  if p_user = me.user_id and (new_role <> 'manager' or not new_active) then
    perform app.fail('cannot_demote_self');
  end if;
  if cur.role = 'manager' and cur.is_active and (new_role <> 'manager' or not new_active)
     and not exists (select 1 from public.shop_members where shop_id = p_shop and role = 'manager'
                     and is_active and user_id <> p_user) then
    perform app.fail('last_manager');
  end if;

  update public.shop_members set
    role = new_role, is_active = new_active, pages = new_pages,
    full_name = coalesce(app.txt(p, 'full_name', 120), full_name)
  where shop_id = p_shop and user_id = p_user;
end $$;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create or replace function public.settings_save(p_shop uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['settings']);
begin
  update public.shop_settings s set
    shop_name = coalesce(app.txt(p, 'shop_name', 120), s.shop_name),
    shop_address = case when p ? 'shop_address' then coalesce(app.txt(p, 'shop_address', 300), '') else s.shop_address end,
    shop_phone = case when p ? 'shop_phone' then coalesce(app.txt(p, 'shop_phone', 40), '') else s.shop_phone end,
    shop_email = case when p ? 'shop_email' then coalesce(app.txt(p, 'shop_email', 120), '') else s.shop_email end,
    shop_tax_number = case when p ? 'shop_tax_number' then coalesce(app.txt(p, 'shop_tax_number', 60), '') else s.shop_tax_number end,
    logo_path = case when p ? 'logo_path' then app.txt(p, 'logo_path', 300) else s.logo_path end,
    currency_symbol = coalesce(app.txt(p, 'currency_symbol', 10), s.currency_symbol),
    tax_rate = case when p ? 'tax_rate' then app.money(p, 'tax_rate') else s.tax_rate end,
    paper_size = coalesce(app.txt(p, 'paper_size', 10), s.paper_size),
    receipt_footer = case when p ? 'receipt_footer' then coalesce(app.txt(p, 'receipt_footer', 300), '') else s.receipt_footer end,
    low_stock_threshold = coalesce(app.int(p, 'low_stock_threshold', null), s.low_stock_threshold),
    expiring_days_threshold = coalesce(app.int(p, 'expiring_days_threshold', null), s.expiring_days_threshold),
    default_message_language = coalesce(app.txt(p, 'default_message_language', 2), s.default_message_language),
    repair_default_payment_terms = coalesce(app.txt(p, 'repair_default_payment_terms', 20), s.repair_default_payment_terms),
    whatsapp_country_code = coalesce(app.txt(p, 'whatsapp_country_code', 4), s.whatsapp_country_code),
    sms_enabled = coalesce((p ->> 'sms_enabled')::boolean, s.sms_enabled),
    zakat_nisab_gold = case when p ? 'zakat_nisab_gold' then app.money(p, 'zakat_nisab_gold') else s.zakat_nisab_gold end,
    gold_price_per_gram = case when p ? 'gold_price_per_gram' then app.money(p, 'gold_price_per_gram') else s.gold_price_per_gram end,
    updated_at = now()
  where s.shop_id = p_shop;
  if p ? 'shop_name' then
    update public.shops set name = coalesce(app.txt(p, 'shop_name', 120), name) where id = p_shop;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Categories and products
-- ---------------------------------------------------------------------------
create or replace function public.category_save(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']); cid bigint := (p ->> 'id')::bigint;
begin
  if app.txt(p, 'name_ar', 100) is null then perform app.fail('name_required'); end if;
  if cid is null then
    insert into public.categories (shop_id, name_ar, name_fr, name_en)
    values (p_shop, app.txt(p, 'name_ar', 100), app.txt(p, 'name_fr', 100), app.txt(p, 'name_en', 100))
    returning id into cid;
  else
    update public.categories set name_ar = app.txt(p, 'name_ar', 100), name_fr = app.txt(p, 'name_fr', 100),
           name_en = app.txt(p, 'name_en', 100)
     where id = cid and shop_id = p_shop;
    if not found then perform app.fail('category_not_found'); end if;
  end if;
  return cid;
end $$;

create or replace function public.category_delete(p_shop uuid, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']);
begin
  delete from public.categories where id = p_id and shop_id = p_shop;
end $$;

create or replace function public.product_save(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']);
        pid bigint := (p ->> 'id')::bigint; cur public.products;
        bc text := app.txt(p, 'barcode', 64); qty integer := app.int(p, 'quantity', 0);
        cat bigint := nullif(p ->> 'category_id', '')::bigint; sup bigint := nullif(p ->> 'supplier_id', '')::bigint;
begin
  if app.txt(p, 'name_ar', 200) is null then perform app.fail('name_required'); end if;
  if qty < 0 then perform app.fail('negative_amount', 'quantity'); end if;
  if cat is not null and not exists (select 1 from public.categories where id = cat and shop_id = p_shop) then
    perform app.fail('category_not_found'); end if;
  if sup is not null and not exists (select 1 from public.suppliers where id = sup and shop_id = p_shop) then
    perform app.fail('supplier_not_found'); end if;
  if bc is not null and exists (select 1 from public.products where shop_id = p_shop and barcode = bc
                                and id is distinct from pid) then
    perform app.fail('barcode_taken');
  end if;

  if pid is null then
    if exists (select 1 from public.products where shop_id = p_shop and lower(btrim(name_ar)) = lower(app.txt(p, 'name_ar', 200))) then
      perform app.fail('product_name_taken');
    end if;
    insert into public.products (shop_id, barcode, name_ar, name_fr, name_en, category_id, supplier_id, purchase_price,
                                 selling_price, quantity, min_quantity, unit, pieces_per_carton, expiry_date,
                                 is_spare_part, is_used, description)
    values (p_shop, bc, app.txt(p, 'name_ar', 200), app.txt(p, 'name_fr', 200), app.txt(p, 'name_en', 200), cat, sup,
            app.money(p, 'purchase_price'), app.money(p, 'selling_price'), 0, app.int(p, 'min_quantity', 5),
            coalesce(app.txt(p, 'unit', 30), 'قطعة'), greatest(app.int(p, 'pieces_per_carton', 1), 1),
            app.date_or_null(p, 'expiry_date'), coalesce((p ->> 'is_spare_part')::boolean, false),
            coalesce((p ->> 'is_used')::boolean, false), app.txt(p, 'description', 1000))
    returning id into pid;
    if qty > 0 then
      perform app.stock_move(p_shop, pid, 'in', qty, 'رصيد افتتاحي', null, 'opening', app.money(p, 'purchase_price'), sup, null, m);
    end if;
  else
    select * into cur from public.products where id = pid and shop_id = p_shop for update;
    if not found then perform app.fail('product_not_found'); end if;
    update public.products set
      barcode = bc, name_ar = app.txt(p, 'name_ar', 200), name_fr = app.txt(p, 'name_fr', 200), name_en = app.txt(p, 'name_en', 200),
      category_id = cat, supplier_id = sup, purchase_price = app.money(p, 'purchase_price'),
      selling_price = app.money(p, 'selling_price'), min_quantity = app.int(p, 'min_quantity', 5),
      unit = coalesce(app.txt(p, 'unit', 30), 'قطعة'), pieces_per_carton = greatest(app.int(p, 'pieces_per_carton', 1), 1),
      expiry_date = app.date_or_null(p, 'expiry_date'), is_spare_part = coalesce((p ->> 'is_spare_part')::boolean, false),
      is_used = coalesce((p ->> 'is_used')::boolean, false), is_active = coalesce((p ->> 'is_active')::boolean, true),
      description = app.txt(p, 'description', 1000), updated_at = now()
    where id = pid;
    -- A quantity typed in the edit form is recorded as an adjustment in the stock log
    if p ? 'quantity' and qty <> cur.quantity then
      perform app.stock_move(p_shop, pid, 'adjustment', qty - cur.quantity,
                             coalesce(app.txt(p, 'adjust_reason', 300), 'تعديل الكمية من بطاقة المنتج'),
                             null, 'edit', null, null, null, m);
    end if;
  end if;
  return pid;
end $$;

-- Products with a stock history cannot disappear (the log is append-only): they are deactivated.
create or replace function public.product_delete(p_shop uuid, p_id bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']);
begin
  if not exists (select 1 from public.products where id = p_id and shop_id = p_shop) then perform app.fail('product_not_found'); end if;
  if exists (select 1 from public.stock_movements where product_id = p_id)
     or exists (select 1 from public.sale_items where product_id = p_id) then
    update public.products set is_active = false, updated_at = now() where id = p_id;
    return 'deactivated';
  end if;
  delete from public.products where id = p_id;
  return 'deleted';
end $$;

create or replace function public.product_add_stock(p_shop uuid, p jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory', 'suppliers']);
        pid bigint := (p ->> 'id')::bigint; qty integer := app.int(p, 'quantity', 0); cur public.products;
        sup bigint := nullif(p ->> 'supplier_id', '')::bigint;
begin
  if qty <= 0 then perform app.fail('quantity_required'); end if;
  select * into cur from public.products where id = pid and shop_id = p_shop for update;
  if not found then perform app.fail('product_not_found'); end if;
  update public.products set
    purchase_price = case when p ? 'purchase_price' and p ->> 'purchase_price' <> '' then app.money(p, 'purchase_price') else purchase_price end,
    selling_price = case when p ? 'selling_price' and p ->> 'selling_price' <> '' then app.money(p, 'selling_price') else selling_price end,
    expiry_date = case when p ? 'expiry_date' then app.date_or_null(p, 'expiry_date') else expiry_date end,
    supplier_id = coalesce(sup, supplier_id)
  where id = pid;
  perform app.stock_move(p_shop, pid, 'in', qty, coalesce(app.txt(p, 'reason', 300), 'إضافة كمية جديدة للمخزون (توريد)'),
                         null, 'restock', coalesce(app.money(p, 'purchase_price', null), cur.purchase_price), sup, null, m);
  return cur.quantity + qty;
end $$;

-- Set the counted quantity; the difference goes to the log with the reason
create or replace function public.product_adjust(p_shop uuid, p_id bigint, p_new_quantity integer, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']); cur public.products;
begin
  if coalesce(btrim(p_reason), '') = '' then perform app.fail('reason_required'); end if;
  if p_new_quantity < 0 then perform app.fail('negative_amount', 'quantity'); end if;
  select * into cur from public.products where id = p_id and shop_id = p_shop for update;
  if not found then perform app.fail('product_not_found'); end if;
  if p_new_quantity = cur.quantity then return; end if;
  perform app.stock_move(p_shop, p_id, 'adjustment', p_new_quantity - cur.quantity, left(btrim(p_reason), 300), null, 'adjustment', null, null, null, m);
end $$;

create or replace function public.product_dispose_expired(p_shop uuid, p_id bigint, p_quantity integer, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']); cur public.products; q integer;
begin
  select * into cur from public.products where id = p_id and shop_id = p_shop for update;
  if not found then perform app.fail('product_not_found'); end if;
  if cur.quantity <= 0 then perform app.fail('nothing_to_dispose'); end if;
  q := coalesce(p_quantity, cur.quantity);
  if q <= 0 or q > cur.quantity then perform app.fail('invalid_quantity'); end if;
  perform app.stock_move(p_shop, p_id, 'out', -q, coalesce(nullif(btrim(p_reason), ''), 'إتلاف منتج منتهي الصلاحية'),
                         null, 'disposal', cur.purchase_price, null, null, m);
end $$;

-- Excel import: rows were validated in the app (per-cell report); here each row is re-checked
-- and applied in its own savepoint. Same rules as the desktop import: an existing product
-- (barcode, then Arabic name) gets its quantity ADDED; a new one is created.
create or replace function public.products_import(p_shop uuid, p_rows jsonb, p_file_hash text, p_file_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['inventory']);
        r jsonb; pid bigint; cur public.products; qty integer; res jsonb := '[]'::jsonb;
        created integer := 0; updated integer := 0; skipped integer := 0; failed integer := 0;
        cat bigint; sup bigint;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      if app.txt(r, 'name_ar', 200) is null then perform app.fail('name_required'); end if;
      qty := app.int(r, 'quantity', 0);
      if qty < 0 then perform app.fail('negative_amount', 'quantity'); end if;
      cat := (select id from public.categories c where c.shop_id = p_shop and app.txt(r, 'category', 100) is not null
               and lower(app.txt(r, 'category', 100)) in (lower(c.name_ar), lower(coalesce(c.name_fr, '')), lower(coalesce(c.name_en, ''))) limit 1);
      sup := (select id from public.suppliers s where s.shop_id = p_shop and app.txt(r, 'supplier', 120) is not null
               and lower(app.txt(r, 'supplier', 120)) in (lower(s.company_name), lower(coalesce(s.contact_name, ''))) limit 1);
      pid := null;
      if app.txt(r, 'barcode', 64) is not null then
        select id into pid from public.products where shop_id = p_shop and barcode = app.txt(r, 'barcode', 64);
      end if;
      if pid is null then
        select id into pid from public.products where shop_id = p_shop and lower(btrim(name_ar)) = lower(app.txt(r, 'name_ar', 200)) limit 1;
      end if;

      if pid is null then
        insert into public.products (shop_id, barcode, name_ar, name_fr, name_en, category_id, supplier_id, purchase_price,
                                     selling_price, quantity, min_quantity, unit, pieces_per_carton, expiry_date, is_spare_part,
                                     is_used, description)
        values (p_shop, app.txt(r, 'barcode', 64), app.txt(r, 'name_ar', 200), app.txt(r, 'name_fr', 200), app.txt(r, 'name_en', 200),
                cat, sup, app.money(r, 'purchase_price'), app.money(r, 'selling_price'), 0, app.int(r, 'min_quantity', 5),
                coalesce(app.txt(r, 'unit', 30), 'قطعة'), greatest(app.int(r, 'pieces_per_carton', 1), 1), app.date_or_null(r, 'expiry_date'),
                coalesce((r ->> 'is_spare_part')::boolean, false), coalesce((r ->> 'is_used')::boolean, false), app.txt(r, 'description', 1000))
        returning id into pid;
        if qty > 0 then
          perform app.stock_move(p_shop, pid, 'in', qty, 'رصيد افتتاحي (استيراد Excel)', null, 'import', app.money(r, 'purchase_price'), sup, null, m);
        end if;
        created := created + 1;
        res := res || jsonb_build_object('row', r -> 'row', 'outcome', 'created', 'name', app.txt(r, 'name_ar', 200));
      else
        select * into cur from public.products where id = pid for update;
        if qty = 0 and coalesce(r ->> 'purchase_price', '') = '' and coalesce(r ->> 'selling_price', '') = '' and coalesce(r ->> 'expiry_date', '') = '' then
          skipped := skipped + 1;
          res := res || jsonb_build_object('row', r -> 'row', 'outcome', 'skipped', 'reason', 'no_change', 'name', cur.name_ar);
        else
          update public.products set
            purchase_price = case when coalesce(r ->> 'purchase_price', '') <> '' then app.money(r, 'purchase_price') else purchase_price end,
            selling_price = case when coalesce(r ->> 'selling_price', '') <> '' then app.money(r, 'selling_price') else selling_price end,
            expiry_date = coalesce(app.date_or_null(r, 'expiry_date'), expiry_date),
            supplier_id = coalesce(sup, supplier_id), category_id = coalesce(category_id, cat),
            barcode = coalesce(barcode, app.txt(r, 'barcode', 64)), updated_at = now()
          where id = pid;
          if qty > 0 then
            perform app.stock_move(p_shop, pid, 'in', qty, 'استيراد Excel - زيادة رصيد مخزون', null, 'import',
                                   coalesce(app.money(r, 'purchase_price', null), cur.purchase_price), sup, null, m);
          end if;
          updated := updated + 1;
          res := res || jsonb_build_object('row', r -> 'row', 'outcome', 'updated', 'name', cur.name_ar,
                                           'added', qty, 'newQuantity', cur.quantity + qty);
        end if;
      end if;
    exception when others then
      failed := failed + 1;
      res := res || jsonb_build_object('row', r -> 'row', 'outcome', 'failed', 'code', sqlerrm);
    end;
  end loop;

  if created + updated > 0 and coalesce(p_file_hash, '') <> '' then
    insert into public.import_log (shop_id, kind, file_hash, file_name, imported, user_id, user_name)
    values (p_shop, 'products', p_file_hash, left(p_file_name, 255), created + updated, m.user_id, m.full_name);
  end if;
  return jsonb_build_object('created', created, 'updated', updated, 'imported', created + updated,
                            'skipped', skipped, 'failed', failed, 'details', res);
end $$;

-- ---------------------------------------------------------------------------
-- Customers and suppliers
-- ---------------------------------------------------------------------------
create or replace function public.customer_save(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['customers', 'pos', 'repairs', 'debts', 'trade_in']);
        cid bigint := (p ->> 'id')::bigint; lang text := app.txt(p, 'message_language', 2);
begin
  if app.txt(p, 'full_name', 120) is null then perform app.fail('name_required'); end if;
  if lang is not null and lang not in ('ar', 'fr', 'en') then perform app.fail('invalid_language'); end if;
  if cid is null then
    insert into public.customers (shop_id, full_name, phone, email, address, debt_limit, notes, message_language)
    values (p_shop, app.txt(p, 'full_name', 120), app.txt(p, 'phone', 30), app.txt(p, 'email', 120), app.txt(p, 'address', 300),
            app.money(p, 'debt_limit'), app.txt(p, 'notes', 1000), lang)
    returning id into cid;
  else
    update public.customers set full_name = app.txt(p, 'full_name', 120), phone = app.txt(p, 'phone', 30),
      email = app.txt(p, 'email', 120), address = app.txt(p, 'address', 300), debt_limit = app.money(p, 'debt_limit'),
      notes = app.txt(p, 'notes', 1000), message_language = lang, updated_at = now()
    where id = cid and shop_id = p_shop;
    if not found then perform app.fail('customer_not_found'); end if;
  end if;
  return cid;
end $$;

create or replace function public.customer_delete(p_shop uuid, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['customers']);
begin
  if exists (select 1 from public.repairs where customer_id = p_id)
     or exists (select 1 from public.customer_debts where customer_id = p_id)
     or exists (select 1 from public.sales where customer_id = p_id) then
    perform app.fail('customer_in_use');
  end if;
  delete from public.customers where id = p_id and shop_id = p_shop;
end $$;

create or replace function public.supplier_save(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['suppliers', 'inventory']); sid bigint := (p ->> 'id')::bigint;
begin
  if app.txt(p, 'company_name', 120) is null then perform app.fail('name_required'); end if;
  if sid is null then
    insert into public.suppliers (shop_id, company_name, contact_name, phone, email, address, notes)
    values (p_shop, app.txt(p, 'company_name', 120), app.txt(p, 'contact_name', 120), app.txt(p, 'phone', 30),
            app.txt(p, 'email', 120), app.txt(p, 'address', 300), app.txt(p, 'notes', 1000))
    returning id into sid;
  else
    update public.suppliers set company_name = app.txt(p, 'company_name', 120), contact_name = app.txt(p, 'contact_name', 120),
      phone = app.txt(p, 'phone', 30), email = app.txt(p, 'email', 120), address = app.txt(p, 'address', 300),
      notes = app.txt(p, 'notes', 1000)
    where id = sid and shop_id = p_shop;
    if not found then perform app.fail('supplier_not_found'); end if;
  end if;
  return sid;
end $$;

create or replace function public.supplier_delete(p_shop uuid, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['suppliers']);
begin
  if exists (select 1 from public.purchases where supplier_id = p_id)
     or exists (select 1 from public.supplier_debts where supplier_id = p_id) then
    perform app.fail('supplier_in_use');
  end if;
  delete from public.suppliers where id = p_id and shop_id = p_shop;
end $$;

-- Purchase: stock in, cost price updated, paid part out of the cash register, rest becomes a supplier debt
create or replace function public.purchase_create(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['suppliers', 'inventory']);
        sup bigint := (p ->> 'supplier_id')::bigint; it jsonb; pid bigint; qty integer; cost numeric;
        total numeric := 0; paid numeric := app.money(p, 'paid_amount'); purch bigint; num text; pname text;
begin
  if not exists (select 1 from public.suppliers where id = sup and shop_id = p_shop) then perform app.fail('supplier_not_found'); end if;
  if jsonb_array_length(coalesce(p -> 'items', '[]'::jsonb)) = 0 then perform app.fail('items_required'); end if;
  num := app.next_number(p_shop, 'PUR');
  insert into public.purchases (shop_id, purchase_number, supplier_id, supplier_invoice, total_amount, paid_amount, notes, user_id, user_name)
  values (p_shop, num, sup, app.txt(p, 'supplier_invoice', 60), 0, 0, app.txt(p, 'notes', 1000), m.user_id, m.full_name)
  returning id into purch;

  for it in select * from jsonb_array_elements(p -> 'items') loop
    qty := app.int(it, 'quantity', 0);
    cost := app.money(it, 'unit_cost');
    if qty <= 0 then perform app.fail('quantity_required'); end if;
    pid := nullif(it ->> 'product_id', '')::bigint;
    if pid is null then
      pname := app.txt(it, 'name', 200);
      if pname is null then perform app.fail('name_required'); end if;
      select id into pid from public.products where shop_id = p_shop and lower(btrim(name_ar)) = lower(pname) limit 1;
      if pid is null then
        insert into public.products (shop_id, barcode, name_ar, purchase_price, selling_price, quantity, supplier_id)
        values (p_shop, app.txt(it, 'barcode', 64), pname, cost, coalesce(app.money(it, 'selling_price', null), round(cost * 1.25, 2)), 0, sup)
        returning id into pid;
      end if;
    elsif not exists (select 1 from public.products where id = pid and shop_id = p_shop) then
      perform app.fail('product_not_found');
    end if;
    select name_ar into pname from public.products where id = pid;
    update public.products set purchase_price = cost, supplier_id = sup,
      selling_price = case when coalesce(it ->> 'selling_price', '') <> '' then app.money(it, 'selling_price') else selling_price end
    where id = pid;
    perform app.stock_move(p_shop, pid, 'in', qty, 'شراء ' || num, purch, 'purchase', cost, sup, null, m);
    insert into public.purchase_items (shop_id, purchase_id, product_id, product_name, quantity, unit_cost, subtotal)
    values (p_shop, purch, pid, pname, qty, cost, round(qty * cost, 2));
    total := total + round(qty * cost, 2);
  end loop;

  if paid > total then perform app.fail('paid_exceeds_total'); end if;
  update public.purchases set total_amount = total, paid_amount = paid where id = purch;
  if paid > 0 then
    perform app.cash_add(p_shop, 'withdrawal', -paid, 'دفعة شراء ' || num, purch, 'purchase', m);
  end if;
  if total - paid > 0 then
    insert into public.supplier_debts (shop_id, supplier_id, purchase_id, amount, notes, user_id, user_name)
    values (p_shop, sup, purch, total - paid, 'دين عن فاتورة شراء ' || num, m.user_id, m.full_name);
  end if;
  return purch;
end $$;

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
-- Totals rule (desktop POSModule.updateTotals):
--   line = round(qty * price * (1 - line_discount%/100), 2); subtotal = sum(lines)
--   discount: percent -> subtotal * min(value,100)/100 ; fixed -> min(value, subtotal)
--   tax = (subtotal - discount) * tax_rate/100 ; final = subtotal - discount + tax   (each rounded to 2)
create or replace function public.sale_create(p_shop uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['pos']);
        st public.shop_settings; it jsonb; pid bigint; prod public.products; qty integer; price numeric; ldisc numeric;
        line numeric; subtotal numeric := 0; disc_type text := coalesce(app.txt(p, 'discount_type', 10), 'percent');
        disc_val numeric := app.money(p, 'discount_value'); disc numeric; tax numeric; final numeric;
        method text := coalesce(app.txt(p, 'payment_method', 10), 'cash'); paid numeric; remaining numeric;
        status text; cust bigint := app.check_customer(p_shop, nullif(p ->> 'customer_id', '')::bigint);
        sid bigint; num text; items jsonb := '[]'::jsonb; cust_row public.customers;
begin
  if method not in ('cash', 'credit', 'pending') then perform app.fail('invalid_payment_method'); end if;
  if disc_type not in ('percent', 'fixed') then perform app.fail('invalid_discount_type'); end if;
  if jsonb_array_length(coalesce(p -> 'items', '[]'::jsonb)) = 0 then perform app.fail('cart_empty'); end if;
  select * into st from public.shop_settings where shop_id = p_shop;

  -- Lines (priced from the catalogue unless the cashier changed the price on the line)
  for it in select * from jsonb_array_elements(p -> 'items') loop
    qty := app.int(it, 'quantity', 0);
    if qty <= 0 then perform app.fail('invalid_quantity'); end if;
    ldisc := least(app.money(it, 'discount_percent'), 100);
    pid := nullif(it ->> 'product_id', '')::bigint;
    if pid is not null then
      select * into prod from public.products where id = pid and shop_id = p_shop for update;
      if not found then perform app.fail('product_not_found'); end if;
      if prod.quantity < qty then perform app.fail('insufficient_stock', prod.name_ar); end if;
      price := coalesce(app.money(it, 'unit_price', null), prod.selling_price);
      items := items || jsonb_build_object('product_id', pid, 'name', prod.name_ar, 'qty', qty, 'price', price,
                                           'cost', prod.purchase_price, 'disc', ldisc);
    else
      if app.txt(it, 'name', 200) is null then perform app.fail('name_required'); end if;
      price := app.money(it, 'unit_price');
      items := items || jsonb_build_object('product_id', null, 'name', app.txt(it, 'name', 200), 'qty', qty, 'price', price,
                                           'cost', 0, 'disc', ldisc);
    end if;
    subtotal := subtotal + round(qty * price * (1 - ldisc / 100), 2);
  end loop;

  subtotal := round(subtotal, 2);
  disc := case when disc_type = 'percent' then round(subtotal * least(disc_val, 100) / 100, 2) else least(disc_val, subtotal) end;
  tax := case when st.tax_rate > 0 then round((subtotal - disc) * st.tax_rate / 100, 2) else 0 end;
  final := greatest(round(subtotal - disc + tax, 2), 0);

  -- Payment: cash defaults to paying in full; what is given above the total is change, not income
  paid := case when method = 'cash' then coalesce(app.money(p, 'paid_amount', null), final)
               else coalesce(app.money(p, 'paid_amount', null), 0) end;
  paid := least(paid, final);
  remaining := round(final - paid, 2);
  status := case when method = 'pending' then 'pending'
                 when paid >= final then 'paid' when paid > 0 then 'partial' else 'pending' end;

  if remaining > 0 then
    if cust is null then perform app.fail('customer_required_for_debt'); end if;
    select * into cust_row from public.customers where id = cust;
    if cust_row.debt_limit > 0 and app.customer_open_debt(p_shop, cust) + remaining > cust_row.debt_limit then
      perform app.fail('debt_limit_exceeded');
    end if;
  end if;

  num := app.next_number(p_shop, 'INV');
  insert into public.sales (shop_id, invoice_number, customer_id, total_amount, discount_type, discount_value, discount_amount,
                            tax_rate, tax_amount, final_amount, paid_amount, payment_method, payment_status, notes, user_id, user_name)
  values (p_shop, num, cust, subtotal, disc_type, disc_val, disc, st.tax_rate, tax, final, paid, method, status,
          app.txt(p, 'notes', 500), m.user_id, m.full_name)
  returning id into sid;

  for it in select * from jsonb_array_elements(items) loop
    insert into public.sale_items (shop_id, sale_id, product_id, product_name, quantity, unit_price, unit_cost, discount_percent, subtotal)
    values (p_shop, sid, nullif(it ->> 'product_id', '')::bigint, it ->> 'name', (it ->> 'qty')::integer, (it ->> 'price')::numeric,
            (it ->> 'cost')::numeric, (it ->> 'disc')::numeric,
            round((it ->> 'qty')::integer * (it ->> 'price')::numeric * (1 - (it ->> 'disc')::numeric / 100), 2));
    if it ->> 'product_id' is not null then
      perform app.stock_move(p_shop, (it ->> 'product_id')::bigint, 'out', -(it ->> 'qty')::integer, 'فاتورة مبيعات ' || num,
                             sid, 'sale', (it ->> 'price')::numeric, null, cust, m);
    end if;
  end loop;

  if paid > 0 then
    perform app.cash_add(p_shop, 'sale', paid,
      case when method = 'pending' then 'دفعة بيع معلق فاتورة ' || num
           when method = 'credit' then 'دفعة مقدمة مبيعات آجل فاتورة ' || num
           else 'مبيعات فاتورة ' || num end, sid, 'sale', m);
  end if;
  if remaining > 0 then
    insert into public.customer_debts (shop_id, customer_id, sale_id, amount, notes, user_id, user_name)
    values (p_shop, cust, sid, remaining, 'دين عن فاتورة ' || num, m.user_id, m.full_name);
  end if;

  return jsonb_build_object('id', sid, 'invoice_number', num, 'subtotal', subtotal, 'discount_amount', disc,
                            'tax_amount', tax, 'final_amount', final, 'paid_amount', paid, 'remaining', remaining,
                            'payment_status', status);
end $$;

create or replace function public.sale_cancel(p_shop uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['pos']); s public.sales; it public.sale_items; cash_in numeric; d record;
begin
  select * into s from public.sales where id = p_id and shop_id = p_shop for update;
  if not found then perform app.fail('sale_not_found'); end if;
  if s.cancelled_at is not null then perform app.fail('sale_already_cancelled'); end if;
  if exists (select 1 from public.sale_returns where sale_id = p_id) then perform app.fail('sale_has_returns'); end if;
  for d in select id from public.customer_debts where sale_id = p_id and voided_at is null loop
    if exists (select 1 from public.debt_payments where debt_kind = 'customer' and debt_id = d.id) then
      perform app.fail('sale_debt_has_payments');
    end if;
  end loop;

  for it in select * from public.sale_items where sale_id = p_id loop
    if it.product_id is not null then
      perform app.stock_move(p_shop, it.product_id, 'in', it.quantity, 'إلغاء فاتورة ' || s.invoice_number, s.id,
                             'sale_cancel', it.unit_price, null, s.customer_id, m);
    end if;
  end loop;

  select coalesce(sum(amount), 0) into cash_in from public.cash_movements
   where shop_id = p_shop and reference_type = 'sale' and reference_id = s.id and kind = 'sale';
  if cash_in > 0 then
    perform app.cash_add(p_shop, 'refund', -cash_in, 'استرجاع إلغاء فاتورة ' || s.invoice_number, s.id, 'sale_cancel', m);
  end if;

  update public.customer_debts set voided_at = now(), void_reason = 'إلغاء فاتورة ' || s.invoice_number
   where sale_id = p_id and voided_at is null;
  update public.sales set payment_status = 'pending', cancelled_at = now(),
         cancel_reason = coalesce(nullif(btrim(p_reason), ''), 'تم الإلغاء')
   where id = p_id;
end $$;

create or replace function public.sale_return_create(p_shop uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['pos']); s public.sales; it jsonb; si public.sale_items;
        q integer; already integer; refund numeric := 0; line numeric; rid bigint; num text;
        method text := coalesce(app.txt(p, 'refund_method', 20), 'cash'); d record; ded numeric; leftover numeric; restock boolean;
begin
  select * into s from public.sales where id = (p ->> 'sale_id')::bigint and shop_id = p_shop for update;
  if not found then perform app.fail('sale_not_found'); end if;
  if s.cancelled_at is not null then perform app.fail('sale_cancelled'); end if;
  if method not in ('cash', 'credit_reduction') then perform app.fail('invalid_refund_method'); end if;

  num := app.next_number(p_shop, 'RET');
  insert into public.sale_returns (shop_id, return_number, sale_id, customer_id, total_refund_amount, refund_method, reason, user_id, user_name)
  values (p_shop, num, s.id, s.customer_id, 0, method, coalesce(app.txt(p, 'reason', 500), 'إرجاع بضاعة من قبل العميل'), m.user_id, m.full_name)
  returning id into rid;

  for it in select * from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) loop
    q := app.int(it, 'quantity', 0);
    continue when q <= 0;
    select * into si from public.sale_items where id = (it ->> 'sale_item_id')::bigint and sale_id = s.id;
    if not found then perform app.fail('sale_item_not_found'); end if;
    select coalesce(sum(quantity), 0) into already from public.sale_return_items where sale_item_id = si.id;
    if q > si.quantity - already then perform app.fail('return_exceeds_sold', si.product_name); end if;
    line := round(q * si.unit_price * (1 - si.discount_percent / 100), 2);
    restock := coalesce((it ->> 'restock')::boolean, true);
    insert into public.sale_return_items (shop_id, return_id, sale_item_id, product_id, product_name, quantity, unit_price, refund_subtotal, restock)
    values (p_shop, rid, si.id, si.product_id, si.product_name, q, si.unit_price, line, restock);
    if restock and si.product_id is not null then
      perform app.stock_move(p_shop, si.product_id, 'in', q, 'استرجاع بضاعة ' || num || ' من فاتورة ' || s.invoice_number,
                             rid, 'sale_return', si.unit_price, null, s.customer_id, m);
    end if;
    refund := refund + line;
  end loop;
  if refund <= 0 then perform app.fail('return_items_required'); end if;
  update public.sale_returns set total_refund_amount = refund where id = rid;

  leftover := refund;
  if method = 'credit_reduction' and s.customer_id is not null then
    for d in select id from public.customer_debts where sale_id = s.id and voided_at is null loop
      ded := least(coalesce(app.debt_remaining('customer', d.id), 0), leftover);
      if ded > 0 then
        insert into public.debt_payments (shop_id, debt_kind, debt_id, amount, method, notes, user_id, user_name)
        values (p_shop, 'customer', d.id, ded, 'return_credit', 'خصم مرتجع ' || num, m.user_id, m.full_name);
        leftover := leftover - ded;
      end if;
    end loop;
  end if;
  if leftover > 0 then
    perform app.cash_add(p_shop, 'refund', -leftover, 'استرجاع مرتجع ' || num || ' فاتورة ' || s.invoice_number, rid, 'sale_return', m);
  end if;
  return jsonb_build_object('id', rid, 'return_number', num, 'refund', refund, 'cash_refund', leftover);
end $$;

-- ---------------------------------------------------------------------------
-- Repairs (same rules as the desktop repairController)
-- ---------------------------------------------------------------------------
create or replace function app.repair_terms(p jsonb, p_default text)
returns text language plpgsql immutable as $$
declare t text := coalesce(app.txt(p, 'payment_terms', 20), p_default);
begin
  if t is not null and t not in ('on_delivery', 'advance_balance', 'full_upfront', 'installments', 'credit', 'custom') then
    perform app.fail('invalid_payment_terms');
  end if;
  return t;
end $$;

create or replace function public.repair_create(p_shop uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['repairs']); st public.shop_settings;
        cust bigint := app.check_customer(p_shop, nullif(p ->> 'customer_id', '')::bigint);
        terms text; note text := app.txt(p, 'payment_terms_note', 500); due date := app.date_or_null(p, 'payment_due_date');
        lang text := app.txt(p, 'message_language', 2); adv numeric := app.money(p, 'advance_paid');
        rid bigint; num text; labor numeric := app.money(p, 'labor_cost'); parts numeric := app.money(p, 'parts_cost');
        prio text := coalesce(app.txt(p, 'priority', 10), 'normal'); tech uuid := nullif(p ->> 'technician_id', '')::uuid;
begin
  select * into st from public.shop_settings where shop_id = p_shop;
  if cust is null then perform app.fail('customer_required'); end if;
  if app.txt(p, 'device_type', 100) is null then perform app.fail('device_required'); end if;
  if app.txt(p, 'problem_description', 2000) is null then perform app.fail('problem_required'); end if;
  if prio not in ('low', 'normal', 'high', 'urgent') then perform app.fail('invalid_priority'); end if;
  terms := app.repair_terms(p, st.repair_default_payment_terms);
  if terms = 'custom' and note is null then perform app.fail('terms_note_required'); end if;
  if terms = 'credit' and due is null then perform app.fail('due_date_required'); end if;
  if lang is not null and lang not in ('ar', 'fr', 'en') then perform app.fail('invalid_language'); end if;
  if tech is not null and not exists (select 1 from public.shop_members where shop_id = p_shop and user_id = tech) then
    perform app.fail('technician_not_found'); end if;

  if lang is not null and coalesce((p ->> 'save_language_to_customer')::boolean, false) then
    update public.customers set message_language = lang where id = cust;
  end if;

  num := app.next_number(p_shop, 'REP');
  insert into public.repairs (shop_id, ticket_number, customer_id, device_type, device_brand, device_model, device_serial, accessories,
    problem_description, technician_notes, priority, estimated_cost, labor_cost, parts_cost, total_cost, advance_paid,
    payment_terms, payment_terms_note, payment_due_date, message_language, technician_id, user_id, expected_delivery)
  values (p_shop, num, cust, app.txt(p, 'device_type', 100), app.txt(p, 'device_brand', 60), app.txt(p, 'device_model', 100),
    app.txt(p, 'device_serial', 100), app.txt(p, 'accessories', 500), app.txt(p, 'problem_description', 2000),
    app.txt(p, 'technician_notes', 1000), prio, app.money(p, 'estimated_cost', null), labor, parts, labor + parts, adv,
    terms, note, due, lang, tech, m.user_id, app.date_or_null(p, 'expected_delivery'))
  returning id into rid;

  insert into public.repair_status_log (shop_id, repair_id, old_status, new_status, notes, user_id, user_name)
  values (p_shop, rid, null, 'received', 'استلام الجهاز من العميل', m.user_id, m.full_name);
  if adv > 0 then
    perform app.cash_add(p_shop, 'deposit', adv, 'عربون صيانة تذكرة ' || num, rid, 'repair_advance', m);
  end if;
  return jsonb_build_object('id', rid, 'ticket_number', num);
end $$;

create or replace function public.repair_update(p_shop uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['repairs']); cur public.repairs;
        terms text; note text; due date; lang text; labor numeric; parts numeric; tech uuid;
begin
  select * into cur from public.repairs where id = (p ->> 'id')::bigint and shop_id = p_shop for update;
  if not found then perform app.fail('repair_not_found'); end if;
  if cur.status in ('delivered', 'cancelled') then perform app.fail('repair_locked'); end if;
  if p ? 'device_type' and app.txt(p, 'device_type', 100) is null then perform app.fail('device_required'); end if;
  if p ? 'problem_description' and app.txt(p, 'problem_description', 2000) is null then perform app.fail('problem_required'); end if;

  terms := case when p ? 'payment_terms' then app.repair_terms(p, null) else cur.payment_terms end;
  note := case when p ? 'payment_terms_note' then app.txt(p, 'payment_terms_note', 500) else cur.payment_terms_note end;
  due := case when p ? 'payment_due_date' then app.date_or_null(p, 'payment_due_date') else cur.payment_due_date end;
  if terms = 'custom' and note is null then perform app.fail('terms_note_required'); end if;
  if terms = 'credit' and due is null then perform app.fail('due_date_required'); end if;
  lang := case when p ? 'message_language' then app.txt(p, 'message_language', 2) else cur.message_language end;
  labor := case when p ? 'labor_cost' then app.money(p, 'labor_cost') else cur.labor_cost end;
  parts := case when p ? 'parts_cost' then app.money(p, 'parts_cost') else cur.parts_cost end;
  tech := case when p ? 'technician_id' then nullif(p ->> 'technician_id', '')::uuid else cur.technician_id end;

  if p ? 'customer_id' then perform app.check_customer(p_shop, (p ->> 'customer_id')::bigint); end if;
  if lang is not null and coalesce((p ->> 'save_language_to_customer')::boolean, false) then
    update public.customers set message_language = lang where id = coalesce((p ->> 'customer_id')::bigint, cur.customer_id);
  end if;

  -- advance_paid is not editable here: it is tied to cash register entries
  update public.repairs set
    customer_id = coalesce((p ->> 'customer_id')::bigint, customer_id),
    device_type = coalesce(app.txt(p, 'device_type', 100), device_type),
    device_brand = case when p ? 'device_brand' then app.txt(p, 'device_brand', 60) else device_brand end,
    device_model = case when p ? 'device_model' then app.txt(p, 'device_model', 100) else device_model end,
    device_serial = case when p ? 'device_serial' then app.txt(p, 'device_serial', 100) else device_serial end,
    accessories = case when p ? 'accessories' then app.txt(p, 'accessories', 500) else accessories end,
    problem_description = coalesce(app.txt(p, 'problem_description', 2000), problem_description),
    technician_notes = case when p ? 'technician_notes' then app.txt(p, 'technician_notes', 1000) else technician_notes end,
    priority = coalesce(app.txt(p, 'priority', 10), priority),
    estimated_cost = case when p ? 'estimated_cost' then app.money(p, 'estimated_cost', null) else estimated_cost end,
    labor_cost = labor, parts_cost = parts, total_cost = labor + parts,
    technician_id = tech,
    expected_delivery = case when p ? 'expected_delivery' then app.date_or_null(p, 'expected_delivery') else expected_delivery end,
    payment_terms = terms, payment_terms_note = note, payment_due_date = due, message_language = lang,
    updated_at = now()
  where id = cur.id;
end $$;

-- Money that really went into the register as an advance for this ticket
create or replace function app.repair_recorded_advance(p_shop uuid, p_repair bigint)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.cash_movements
   where shop_id = p_shop and reference_type = 'repair_advance' and reference_id = p_repair
$$;

create or replace function public.repair_set_status(p_shop uuid, p_id bigint, p_status text, p_notes text, p_collected numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['repairs']); cur public.repairs;
        remaining numeric; collected numeric; refundable numeric; unpaid numeric := 0;
begin
  if p_status not in ('received', 'checking', 'repairing', 'ready', 'delivered', 'cancelled') then perform app.fail('invalid_status'); end if;
  select * into cur from public.repairs where id = p_id and shop_id = p_shop for update;
  if not found then perform app.fail('repair_not_found'); end if;
  if cur.status = p_status then return jsonb_build_object('unchanged', true); end if;
  if cur.status = 'delivered' then perform app.fail('repair_delivered_locked'); end if;
  if cur.status = 'cancelled' then perform app.fail('repair_cancelled_locked'); end if;
  if p_collected is not null and p_collected < 0 then perform app.fail('negative_amount', 'collected'); end if;

  update public.repairs set status = p_status,
         technician_notes = coalesce(nullif(btrim(p_notes), ''), technician_notes),
         delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
         updated_at = now()
   where id = p_id;
  insert into public.repair_status_log (shop_id, repair_id, old_status, new_status, notes, user_id, user_name)
  values (p_shop, p_id, cur.status, p_status, nullif(btrim(p_notes), ''), m.user_id, m.full_name);

  if p_status = 'delivered' then
    remaining := greatest(round(cur.total_cost - cur.advance_paid, 2), 0);
    collected := coalesce(round(p_collected, 2), remaining);
    if collected > 0 then
      perform app.cash_add(p_shop, 'sale', collected, 'استلام تكلفة صيانة تذكرة ' || cur.ticket_number, p_id, 'repair_delivery', m);
    end if;
    -- Web addition: an unpaid balance at hand-over becomes a customer debt instead of being lost
    unpaid := greatest(remaining - collected, 0);
    if unpaid > 0 then
      insert into public.customer_debts (shop_id, customer_id, repair_id, amount, notes, due_date, user_id, user_name)
      values (p_shop, cur.customer_id, p_id, unpaid, 'باقي تكلفة صيانة تذكرة ' || cur.ticket_number, cur.payment_due_date,
              m.user_id, m.full_name);
    end if;
  end if;

  if p_status = 'cancelled' then
    refundable := least(cur.advance_paid, app.repair_recorded_advance(p_shop, p_id));
    if refundable > 0 then
      perform app.cash_add(p_shop, 'withdrawal', -refundable, 'إرجاع عربون عند إلغاء تذكرة ' || cur.ticket_number, p_id, 'repair_cancel', m);
    end if;
  end if;
  return jsonb_build_object('status', p_status, 'unpaid_debt', unpaid);
end $$;

create or replace function public.repair_delete(p_shop uuid, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['repairs']); cur public.repairs;
begin
  select * into cur from public.repairs where id = p_id and shop_id = p_shop for update;
  if not found then perform app.fail('repair_not_found'); end if;
  if cur.status = 'delivered' then perform app.fail('repair_delivered_no_delete'); end if;
  if app.repair_recorded_advance(p_shop, p_id) > 0 and cur.status <> 'cancelled' then
    perform app.fail('repair_has_advance');
  end if;
  if cur.status = 'cancelled' and exists (select 1 from public.cash_movements where reference_id = p_id
                                          and reference_type in ('repair_advance', 'repair_cancel') and shop_id = p_shop) then
    perform app.fail('repair_has_cash_history');  -- keep the ticket the cash lines point to
  end if;
  delete from public.repairs where id = p_id;
end $$;

create or replace function public.repair_mark_notified(p_shop uuid, p_id bigint, p_channel text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['repairs']); cur public.repairs;
begin
  select * into cur from public.repairs where id = p_id and shop_id = p_shop;
  if not found then perform app.fail('repair_not_found'); end if;
  update public.repairs set sms_sent = true, updated_at = now() where id = p_id;
  insert into public.repair_status_log (shop_id, repair_id, old_status, new_status, notes, user_id, user_name)
  values (p_shop, p_id, cur.status, cur.status, 'تم إشعار الزبون عبر ' || coalesce(nullif(p_channel, ''), 'whatsapp'), m.user_id, m.full_name);
end $$;

-- ---------------------------------------------------------------------------
-- Debts
-- ---------------------------------------------------------------------------
create or replace function public.debt_add_manual(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['debts']); kind text := app.txt(p, 'kind', 10);
        person bigint := (p ->> 'person_id')::bigint; amt numeric := app.money(p, 'amount'); did bigint;
begin
  if amt <= 0 then perform app.fail('amount_required'); end if;
  if kind = 'customer' then
    perform app.check_customer(p_shop, person);
    insert into public.customer_debts (shop_id, customer_id, amount, notes, due_date, user_id, user_name)
    values (p_shop, person, amt, app.txt(p, 'notes', 500), app.date_or_null(p, 'due_date'), m.user_id, m.full_name)
    returning id into did;
  elsif kind = 'supplier' then
    if not exists (select 1 from public.suppliers where id = person and shop_id = p_shop) then perform app.fail('supplier_not_found'); end if;
    insert into public.supplier_debts (shop_id, supplier_id, amount, notes, due_date, user_id, user_name)
    values (p_shop, person, amt, app.txt(p, 'notes', 500), app.date_or_null(p, 'due_date'), m.user_id, m.full_name)
    returning id into did;
  else
    perform app.fail('invalid_debt_kind');
  end if;
  return did;
end $$;

create or replace function public.debt_add_payment(p_shop uuid, p jsonb)
returns numeric language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['debts', 'customers', 'suppliers']);
        kind text := app.txt(p, 'kind', 10); did bigint := (p ->> 'debt_id')::bigint; amt numeric := app.money(p, 'amount');
        method text := coalesce(app.txt(p, 'method', 20), 'cash'); rem numeric; owner bigint; pay_id bigint;
begin
  if kind not in ('customer', 'supplier') then perform app.fail('invalid_debt_kind'); end if;
  if method not in ('cash', 'card', 'transfer') then perform app.fail('invalid_payment_method'); end if;
  if amt <= 0 then perform app.fail('amount_required'); end if;
  if kind = 'customer' then
    select customer_id into owner from public.customer_debts where id = did and shop_id = p_shop and voided_at is null for update;
  else
    select supplier_id into owner from public.supplier_debts where id = did and shop_id = p_shop and voided_at is null for update;
  end if;
  if owner is null then perform app.fail('debt_not_found'); end if;
  rem := app.debt_remaining(kind, did);
  if rem <= 0 then perform app.fail('debt_already_paid'); end if;
  if amt > rem then perform app.fail('amount_exceeds_remaining', rem::text); end if;

  insert into public.debt_payments (shop_id, debt_kind, debt_id, amount, method, notes, user_id, user_name)
  values (p_shop, kind, did, amt, method, app.txt(p, 'notes', 500), m.user_id, m.full_name)
  returning id into pay_id;
  if method = 'cash' then
    if kind = 'customer' then
      perform app.cash_add(p_shop, 'deposit', amt, 'تسديد دين زبون #' || owner, pay_id, 'debt_payment', m);
    else
      perform app.cash_add(p_shop, 'withdrawal', -amt, 'تسديد دين مورد #' || owner, pay_id, 'supplier_debt_payment', m);
    end if;
  end if;
  return rem - amt;
end $$;

-- A wrong payment is never edited: a reversing entry is added (and its cash reversed) with a reason
create or replace function public.debt_payment_reverse(p_shop uuid, p_payment bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['debts']); pay public.debt_payments;
begin
  if coalesce(btrim(p_reason), '') = '' then perform app.fail('reason_required'); end if;
  select * into pay from public.debt_payments where id = p_payment and shop_id = p_shop;
  if not found then perform app.fail('payment_not_found'); end if;
  if pay.amount <= 0 or pay.method in ('correction', 'return_credit') then perform app.fail('payment_not_reversible'); end if;
  if exists (select 1 from public.debt_payments where shop_id = p_shop and method = 'correction'
             and notes like '#' || p_payment || ' %') then perform app.fail('payment_already_reversed'); end if;
  insert into public.debt_payments (shop_id, debt_kind, debt_id, amount, method, notes, user_id, user_name)
  values (p_shop, pay.debt_kind, pay.debt_id, -pay.amount, 'correction', '#' || p_payment || ' ' || left(btrim(p_reason), 400),
          m.user_id, m.full_name);
  if pay.method = 'cash' then
    if pay.debt_kind = 'customer' then
      perform app.cash_add(p_shop, 'adjustment', -pay.amount, 'تصحيح تسديد دين #' || p_payment || ': ' || left(btrim(p_reason), 200), p_payment, 'debt_payment_reversal', m);
    else
      perform app.cash_add(p_shop, 'adjustment', pay.amount, 'تصحيح تسديد دين مورد #' || p_payment || ': ' || left(btrim(p_reason), 200), p_payment, 'debt_payment_reversal', m);
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Trade-in (desktop exchangeController.createExchange)
--   difference = new price - old value (> 0 customer pays, < 0 shop pays)
--   profit/loss = new price - new product cost (or the amount typed by the user)
-- ---------------------------------------------------------------------------
create or replace function public.exchange_create(p_shop uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['trade_in']);
        old_val numeric := app.money(p, 'old_product_estimated_value'); new_price numeric := app.money(p, 'new_product_price');
        resale numeric := app.money(p, 'old_product_resale_price'); diff numeric; profit numeric; cost numeric := 0;
        np bigint := nullif(p ->> 'new_product_id', '')::bigint; prod public.products; eid bigint; num text; used bigint;
        cust bigint := app.check_customer(p_shop, nullif(p ->> 'customer_id', '')::bigint);
        cond text := coalesce(app.txt(p, 'old_product_condition', 20), 'fair'); method text := coalesce(app.txt(p, 'payment_method', 10), 'cash');
begin
  if app.txt(p, 'old_product_description', 300) is null then perform app.fail('old_device_required'); end if;
  if cond not in ('excellent', 'good', 'fair', 'poor') then perform app.fail('invalid_condition'); end if;
  if method not in ('cash', 'card') then perform app.fail('invalid_payment_method'); end if;
  if np is not null then
    select * into prod from public.products where id = np and shop_id = p_shop for update;
    if not found then perform app.fail('product_not_found'); end if;
    if prod.quantity < 1 then perform app.fail('insufficient_stock', prod.name_ar); end if;
    cost := prod.purchase_price;
    if coalesce(p ->> 'new_product_price', '') = '' then new_price := prod.selling_price; end if;
  end if;
  diff := round(new_price - old_val, 2);
  profit := case when coalesce(p ->> 'profit_loss', '') <> '' then round((p ->> 'profit_loss')::numeric, 2)
                 when np is not null then round(new_price - cost, 2) else 0 end;

  num := app.next_number(p_shop, 'EXC');
  insert into public.exchanges (shop_id, exchange_number, customer_id, old_product_description, old_product_condition,
    old_product_estimated_value, old_product_resale_price, new_product_id, new_product_name, new_product_price, new_product_cost,
    price_difference, profit_loss, payment_method, notes, user_id, user_name)
  values (p_shop, num, cust, app.txt(p, 'old_product_description', 300), cond, old_val, resale, np,
    coalesce(prod.name_ar, app.txt(p, 'new_product_name', 200)), new_price, cost, diff, profit, method, app.txt(p, 'notes', 1000),
    m.user_id, m.full_name)
  returning id into eid;

  if np is not null then
    perform app.stock_move(p_shop, np, 'out', -1, 'عملية استبدال رقم ' || num, eid, 'exchange', new_price, null, cust, m);
  end if;
  -- The old device can go into stock as a used product (desktop "add to inventory")
  if coalesce((p ->> 'add_to_inventory')::boolean, false) then
    insert into public.products (shop_id, barcode, name_ar, purchase_price, selling_price, quantity, is_used, description)
    values (p_shop, 'USED-' || replace(num, 'EXC-', ''), app.txt(p, 'old_product_description', 200), old_val,
            case when resale > 0 then resale else round(old_val * 1.25, 2) end, 0, true, 'جهاز مستعمل من عملية استبدال ' || num)
    returning id into used;
    perform app.stock_move(p_shop, used, 'in', 1, 'جهاز مستعمل من عملية استبدال ' || num, eid, 'exchange', old_val, null, cust, m);
    update public.exchanges set used_product_id = used where id = eid;
  end if;
  if method = 'cash' and diff > 0 then
    perform app.cash_add(p_shop, 'sale', diff, 'فرق استبدال ' || num, eid, 'exchange', m);
  elsif method = 'cash' and diff < 0 then
    perform app.cash_add(p_shop, 'withdrawal', diff, 'دفع فرق استبدال للزبون ' || num, eid, 'exchange', m);
  end if;
  return jsonb_build_object('id', eid, 'exchange_number', num, 'price_difference', diff, 'profit_loss', profit);
end $$;

-- ---------------------------------------------------------------------------
-- Cash register
-- Ledger stays consistent: balance = running sum of amounts. Opening a shift records the
-- difference between the counted opening cash and the current balance; closing records the
-- difference between the counted cash and the expected balance (shown as the shift difference).
-- ---------------------------------------------------------------------------
create or replace function public.cash_open_shift(p_shop uuid, p_opening numeric)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['cash']); sid bigint; bal numeric;
begin
  if p_opening is null or p_opening < 0 then perform app.fail('negative_amount', 'opening'); end if;
  perform pg_advisory_xact_lock(hashtextextended('cash:' || p_shop::text, 0));
  if exists (select 1 from public.shifts where shop_id = p_shop and status = 'open') then perform app.fail('shift_already_open'); end if;
  insert into public.shifts (shop_id, opening_balance, opened_by, opened_by_name)
  values (p_shop, round(p_opening, 2), m.user_id, m.full_name) returning id into sid;
  bal := app.cash_balance(p_shop);
  perform app.cash_add(p_shop, 'open_shift', round(p_opening, 2) - bal, 'فتح وردية جديدة', sid, 'shift', m);
  return sid;
end $$;

create or replace function public.cash_close_shift(p_shop uuid, p_counted numeric, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['cash']); sh public.shifts; expected numeric; diff numeric;
begin
  if p_counted is null or p_counted < 0 then perform app.fail('negative_amount', 'closing'); end if;
  perform pg_advisory_xact_lock(hashtextextended('cash:' || p_shop::text, 0));
  select * into sh from public.shifts where shop_id = p_shop and status = 'open' for update;
  if not found then perform app.fail('no_open_shift'); end if;
  expected := app.cash_balance(p_shop);
  diff := round(p_counted - expected, 2);
  perform app.cash_add(p_shop, 'close_shift', diff, coalesce(nullif(btrim(p_notes), ''), 'إغلاق الوردية'), sh.id, 'shift', m);
  update public.shifts set status = 'closed', expected_balance = expected, closing_balance = round(p_counted, 2), difference = diff,
         notes = nullif(btrim(p_notes), ''), closed_by = m.user_id, closed_by_name = m.full_name, closed_at = now()
   where id = sh.id;
  return jsonb_build_object('expected', expected, 'counted', round(p_counted, 2), 'difference', diff);
end $$;

create or replace function public.cash_deposit(p_shop uuid, p_amount numeric, p_reason text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['cash']);
begin
  if p_amount is null or p_amount <= 0 then perform app.fail('amount_required'); end if;
  if p_amount > 1000000000 then perform app.fail('amount_too_large'); end if;
  return app.cash_add(p_shop, 'deposit', round(p_amount, 2), coalesce(nullif(btrim(p_reason), ''), 'إيداع نقدي'), null, null, m);
end $$;

create or replace function public.cash_withdraw(p_shop uuid, p_amount numeric, p_reason text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['cash']);
begin
  if p_amount is null or p_amount <= 0 then perform app.fail('amount_required'); end if;
  if p_amount > 1000000000 then perform app.fail('amount_too_large'); end if;
  return app.cash_add(p_shop, 'withdrawal', -round(p_amount, 2), coalesce(nullif(btrim(p_reason), ''), 'سحب نقدي / مصاريف'), null, null, m);
end $$;

-- Reconciliation: set the balance to what was counted; the difference is logged with the reason
create or replace function public.cash_adjust(p_shop uuid, p_counted numeric, p_reason text)
returns numeric language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['cash']); bal numeric;
begin
  if coalesce(btrim(p_reason), '') = '' then perform app.fail('reason_required'); end if;
  if p_counted is null then perform app.fail('amount_required'); end if;
  perform pg_advisory_xact_lock(hashtextextended('cash:' || p_shop::text, 0));
  bal := app.cash_balance(p_shop);
  if round(p_counted, 2) = bal then return bal; end if;
  return app.cash_add(p_shop, 'adjustment', round(p_counted, 2) - bal, left(btrim(p_reason), 300), null, null, m);
end $$;

-- ---------------------------------------------------------------------------
-- Zakat (desktop zakatController.calculate)
--   net = max(0, inventory + cash + customer debts - supplier debts)
--   due when net >= nisab (gold price x nisab grams) ; zakat = net x 2.5 %
-- ---------------------------------------------------------------------------
create or replace function public.zakat_compute(p_shop uuid, p jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['zakat']); st public.shop_settings;
        method text := coalesce(app.txt(p, 'valuation_method', 10), 'selling');
        inv numeric; cash numeric; cdebt numeric; sdebt numeric; gold numeric; nisab_g numeric; nisab numeric; net numeric; due boolean;
begin
  select * into st from public.shop_settings where shop_id = p_shop;
  inv := coalesce(app.money(p, 'inventory_value', null),
         (select coalesce(sum(quantity * case when method = 'cost' then purchase_price else selling_price end), 0)
            from public.products where shop_id = p_shop and is_active and quantity > 0));
  cash := coalesce(app.money(p, 'cash_amount', null), greatest(app.cash_balance(p_shop), 0));
  cdebt := coalesce(app.money(p, 'customer_debts_total', null),
           (select coalesce(sum(app.debt_remaining('customer', id)), 0) from public.customer_debts where shop_id = p_shop and voided_at is null));
  sdebt := coalesce(app.money(p, 'supplier_debts_total', null),
           (select coalesce(sum(app.debt_remaining('supplier', id)), 0) from public.supplier_debts where shop_id = p_shop and voided_at is null));
  gold := coalesce(nullif(app.money(p, 'gold_price', null), 0), st.gold_price_per_gram);
  nisab_g := coalesce(nullif(app.money(p, 'nisab_grams', null), 0), st.zakat_nisab_gold);
  nisab := round(gold * nisab_g, 2);
  net := greatest(round(inv + cash + cdebt - sdebt, 2), 0);
  due := net >= nisab and nisab > 0;
  return jsonb_build_object('inventory_value', round(inv, 2), 'cash_amount', round(cash, 2), 'customer_debts_total', round(cdebt, 2),
    'supplier_debts_total', round(sdebt, 2), 'net_zakatable_amount', net, 'gold_price', gold, 'nisab_grams', nisab_g,
    'nisab_value', nisab, 'is_due', due, 'zakat_amount', case when due then round(net * 0.025, 2) else 0 end,
    'valuation_method', method);
end $$;

create or replace function public.zakat_save(p_shop uuid, p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['zakat']); z jsonb := public.zakat_compute(p_shop, p); zid bigint;
begin
  insert into public.zakat_records (shop_id, hijri_year, inventory_value, cash_amount, customer_debts_total, supplier_debts_total,
    net_zakatable_amount, gold_price, nisab_grams, nisab_value, zakat_amount, is_due, notes, user_id, user_name)
  values (p_shop, app.txt(p, 'hijri_year', 20), (z ->> 'inventory_value')::numeric, (z ->> 'cash_amount')::numeric,
    (z ->> 'customer_debts_total')::numeric, (z ->> 'supplier_debts_total')::numeric, (z ->> 'net_zakatable_amount')::numeric,
    (z ->> 'gold_price')::numeric, (z ->> 'nisab_grams')::numeric, (z ->> 'nisab_value')::numeric, (z ->> 'zakat_amount')::numeric,
    (z ->> 'is_due')::boolean, app.txt(p, 'notes', 1000), m.user_id, m.full_name)
  returning id into zid;
  return zid;
end $$;

create or replace function public.zakat_set_paid(p_shop uuid, p_id bigint, p_paid boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['zakat']);
begin
  update public.zakat_records set is_paid = p_paid where id = p_id and shop_id = p_shop;
end $$;

create or replace function public.zakat_delete(p_shop uuid, p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['zakat']);
begin
  delete from public.zakat_records where id = p_id and shop_id = p_shop;
end $$;

-- ---------------------------------------------------------------------------
-- Execute rights: business functions are for signed-in users only
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
  -- Private helpers run inside the definer functions above (as their owner). Signed-in users only
  -- need the four membership checks that the RLS policies call.
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function app.member(uuid), app.is_member(uuid), app.can(uuid, text), app.can_any(uuid, text[])
  to authenticated, service_role;
