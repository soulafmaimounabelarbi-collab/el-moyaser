-- =============================================================================
-- El Moyaser web — dashboard, reports, backup / restore, file storage
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Dashboard (desktop reportController.getDashboard, cancelled sales excluded)
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['dashboard']); st public.shop_settings; d date := app.today();
begin
  select * into st from public.shop_settings where shop_id = p_shop;
  return jsonb_build_object(
    'today_revenue', (select coalesce(sum(final_amount), 0) from public.sales
                       where shop_id = p_shop and cancelled_at is null and (created_at at time zone 'Africa/Algiers')::date = d),
    'today_sales_count', (select count(*) from public.sales
                       where shop_id = p_shop and cancelled_at is null and (created_at at time zone 'Africa/Algiers')::date = d),
    'repairs_in_progress', (select count(*) from public.repairs where shop_id = p_shop and status in ('received', 'checking', 'repairing')),
    'repairs_ready', (select count(*) from public.repairs where shop_id = p_shop and status = 'ready'),
    'low_stock', (select count(*) from public.products where shop_id = p_shop and is_active
                   and quantity <= greatest(coalesce(nullif(min_quantity, 0), st.low_stock_threshold), 0)),
    'expiring', (select count(*) from public.products where shop_id = p_shop and is_active and expiry_date is not null
                  and expiry_date > d and expiry_date <= d + st.expiring_days_threshold),
    'expired', (select count(*) from public.products where shop_id = p_shop and is_active and quantity > 0
                 and expiry_date is not null and expiry_date <= d),
    'customers', (select count(*) from public.customers where shop_id = p_shop),
    'week', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'total', coalesce(s.total, 0)) order by g.day), '[]'::jsonb)
             from generate_series(d - 6, d, interval '1 day') as g(day)
             left join lateral (
               select sum(final_amount) as total from public.sales x
               where x.shop_id = p_shop and x.cancelled_at is null
                 and (x.created_at at time zone 'Africa/Algiers')::date = g.day::date
             ) s on true),
    'recent_sales', (select coalesce(jsonb_agg(r order by r.id desc), '[]'::jsonb) from (
                      select id, invoice_number, final_amount, created_at, cancelled_at from public.sales
                      where shop_id = p_shop order by id desc limit 5) r),
    'recent_repairs', (select coalesce(jsonb_agg(r order by r.id desc), '[]'::jsonb) from (
                      select r.id, r.ticket_number, r.device_type, r.device_model, r.status, r.created_at, c.full_name as customer_name
                      from public.repairs r left join public.customers c on c.id = r.customer_id
                      where r.shop_id = p_shop order by r.id desc limit 5) r)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Reports. Dates are local (Africa/Algiers) calendar days, both ends included.
-- ---------------------------------------------------------------------------
create or replace function public.report_sales(p_shop uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['reports']);
begin
  return (
    with s as (
      select * from public.sales
      where shop_id = p_shop and cancelled_at is null
        and (created_at at time zone 'Africa/Algiers')::date between p_from and p_to
    ), r as (
      select * from public.sale_returns
      where shop_id = p_shop and (created_at at time zone 'Africa/Algiers')::date between p_from and p_to
    )
    select jsonb_build_object(
      'count', (select count(*) from s),
      'gross', (select coalesce(sum(total_amount), 0) from s),
      'discounts', (select coalesce(sum(discount_amount), 0) from s),
      'tax', (select coalesce(sum(tax_amount), 0) from s),
      'revenue', (select coalesce(sum(final_amount), 0) from s),
      'collected', (select coalesce(sum(paid_amount), 0) from s),
      'returns', (select coalesce(sum(total_refund_amount), 0) from r),
      'net', (select coalesce(sum(final_amount), 0) from s) - (select coalesce(sum(total_refund_amount), 0) from r),
      'by_method', (select coalesce(jsonb_object_agg(payment_method, t), '{}'::jsonb)
                    from (select payment_method, sum(final_amount) t from s group by payment_method) x),
      'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'count', c, 'total', t) order by day), '[]'::jsonb)
                 from (select (created_at at time zone 'Africa/Algiers')::date as day, count(*) c, sum(final_amount) t
                       from s group by 1) x),
      'cancelled', (select count(*) from public.sales where shop_id = p_shop and cancelled_at is not null
                     and (created_at at time zone 'Africa/Algiers')::date between p_from and p_to)
    )
  );
end $$;

-- Profit uses the cost price recorded at the moment of sale, minus returned quantities
create or replace function public.report_profit(p_shop uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['reports']);
begin
  return (
    with lines as (
      select si.product_id, si.product_name, si.quantity - coalesce(ret.q, 0) as qty,
             si.subtotal - coalesce(ret.amount, 0) as revenue,
             (si.quantity - coalesce(ret.q, 0)) * si.unit_cost as cost
      from public.sale_items si
      join public.sales s on s.id = si.sale_id
      left join lateral (select sum(ri.quantity) q, sum(ri.refund_subtotal) amount
                         from public.sale_return_items ri where ri.sale_item_id = si.id) ret on true
      where s.shop_id = p_shop and s.cancelled_at is null
        and (s.created_at at time zone 'Africa/Algiers')::date between p_from and p_to
    ), prod as (
      select coalesce(product_id::text, product_name) as k, max(product_name) as name, sum(qty) as qty_sold,
             round(sum(revenue), 2) as revenue, round(sum(cost), 2) as cost, round(sum(revenue - cost), 2) as profit
      from lines group by 1
    ), rep as (
      select coalesce(sum(total_cost), 0) as revenue, coalesce(sum(parts_cost), 0) as parts
      from public.repairs where shop_id = p_shop and status = 'delivered'
        and (delivered_at at time zone 'Africa/Algiers')::date between p_from and p_to
    ), exc as (
      select coalesce(sum(profit_loss), 0) as profit from public.exchanges
      where shop_id = p_shop and (created_at at time zone 'Africa/Algiers')::date between p_from and p_to
    )
    select jsonb_build_object(
      'sales_revenue', (select coalesce(sum(revenue), 0) from prod),
      'sales_cost', (select coalesce(sum(cost), 0) from prod),
      'sales_profit', (select coalesce(sum(profit), 0) from prod),
      'repairs_revenue', (select revenue from rep),
      'repairs_parts', (select parts from rep),
      'repairs_profit', (select revenue - parts from rep),
      'trade_in_profit', (select profit from exc),
      'total_profit', (select coalesce(sum(profit), 0) from prod) + (select revenue - parts from rep) + (select profit from exc),
      'products', (select coalesce(jsonb_agg(to_jsonb(prod) - 'k' order by profit desc), '[]'::jsonb) from prod)
    )
  );
end $$;

create or replace function public.report_repairs(p_shop uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require(p_shop, array['reports']);
begin
  return (
    with r as (
      select * from public.repairs where shop_id = p_shop
        and (created_at at time zone 'Africa/Algiers')::date between p_from and p_to
    )
    select jsonb_build_object(
      'total', (select count(*) from r),
      'completed', (select count(*) from r where status = 'delivered'),
      'pending', (select count(*) from r where status in ('received', 'checking', 'repairing', 'ready')),
      'cancelled', (select count(*) from r where status = 'cancelled'),
      'revenue', (select coalesce(sum(total_cost), 0) from r where status = 'delivered'),
      'by_status', (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) from (select status, count(*) c from r group by status) x),
      'by_technician', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(mm.full_name, '—'), 'count', x.c, 'delivered', x.d)), '[]'::jsonb)
                        from (select technician_id, count(*) c, count(*) filter (where status = 'delivered') d from r group by technician_id) x
                        left join public.shop_members mm on mm.shop_id = p_shop and mm.user_id = x.technician_id)
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- Backup: every row of the shop as JSON (manager only). Restore replaces the shop's data
-- with the file's content, in one transaction, after the UI's confirmation step.
-- ---------------------------------------------------------------------------
create or replace function app.backup_tables()
returns text[] language sql immutable as $$
  -- parents first (restore order); members, counters and the import log are not restored
  select array['shop_settings', 'categories', 'suppliers', 'products', 'customers', 'shifts', 'sales', 'sale_items',
               'sale_returns', 'sale_return_items', 'repairs', 'repair_status_log', 'purchases', 'purchase_items',
               'customer_debts', 'supplier_debts', 'debt_payments', 'exchanges', 'stock_movements', 'cash_movements',
               'zakat_records']
$$;

create or replace function public.backup_export(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.shop_members := app.require_manager(p_shop); t text; rows jsonb; out jsonb;
begin
  out := jsonb_build_object('format', 'el-moyaser-backup', 'version', 1, 'shop_id', p_shop,
                            'shop_slug', (select slug from public.shops where id = p_shop),
                            'exported_at', now(), 'exported_by', m.full_name);
  foreach t in array app.backup_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by %s), ''[]''::jsonb) from public.%I x where x.shop_id = $1',
                   case when t = 'shop_settings' then 'shop_id' else 'id' end, t)
      into rows using p_shop;
    out := out || jsonb_build_object(t, rows);
  end loop;
  return out;
end $$;

create or replace function public.backup_restore(p_shop uuid, p_data jsonb, p_confirm text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.shop_members := app.require_manager(p_shop); t text; i integer; counts jsonb := '{}'::jsonb; n integer;
        tables text[] := app.backup_tables();
begin
  if coalesce(p_data ->> 'format', '') <> 'el-moyaser-backup' then perform app.fail('backup_invalid'); end if;
  if (p_data ->> 'shop_id')::uuid is distinct from p_shop then perform app.fail('backup_other_shop'); end if;
  if p_confirm is distinct from (select slug from public.shops where id = p_shop) then perform app.fail('backup_confirm_mismatch'); end if;

  perform set_config('app.restore', 'on', true);
  perform pg_advisory_xact_lock(hashtextextended('cash:' || p_shop::text, 0));
  -- delete children first
  for i in reverse array_length(tables, 1) .. 1 loop
    if tables[i] <> 'shop_settings' then
      execute format('delete from public.%I where shop_id = $1', tables[i]) using p_shop;
    end if;
  end loop;
  -- products/customers referenced by stock movements etc. are re-inserted in parent order
  foreach t in array tables loop
    if t = 'shop_settings' then
      if jsonb_array_length(coalesce(p_data -> t, '[]'::jsonb)) = 1 then
        delete from public.shop_settings where shop_id = p_shop;
        insert into public.shop_settings select * from jsonb_populate_recordset(null::public.shop_settings, p_data -> t) x
          where x.shop_id = p_shop;
      end if;
      continue;
    end if;
    execute format('insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1) x where x.shop_id = $2', t)
      using coalesce(p_data -> t, '[]'::jsonb), p_shop;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  perform set_config('app.restore', 'off', true);
  return counts;
end $$;

-- ---------------------------------------------------------------------------
-- Storage: logos (public read, path = <shop_id>/...) and invoice photos (private)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
       ('invoices', 'invoices', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy logos_write on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and (select app.can(((storage.foldername(name))[1])::uuid, 'settings')));
create policy logos_update on storage.objects for update to authenticated
  using (bucket_id = 'logos' and (select app.can(((storage.foldername(name))[1])::uuid, 'settings')));
create policy logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and (select app.can(((storage.foldername(name))[1])::uuid, 'settings')));

create policy invoices_read on storage.objects for select to authenticated
  using (bucket_id = 'invoices' and (select app.can_any(((storage.foldername(name))[1])::uuid, array['inventory', 'suppliers'])));
create policy invoices_write on storage.objects for insert to authenticated
  with check (bucket_id = 'invoices' and (select app.can_any(((storage.foldername(name))[1])::uuid, array['inventory', 'suppliers'])));

-- ---------------------------------------------------------------------------
-- Execute rights for the functions of this migration
-- ---------------------------------------------------------------------------
revoke execute on function public.dashboard_summary(uuid), public.report_sales(uuid, date, date),
  public.report_profit(uuid, date, date), public.report_repairs(uuid, date, date), public.backup_export(uuid),
  public.backup_restore(uuid, jsonb, text) from public, anon;
grant execute on function public.dashboard_summary(uuid), public.report_sales(uuid, date, date),
  public.report_profit(uuid, date, date), public.report_repairs(uuid, date, date), public.backup_export(uuid),
  public.backup_restore(uuid, jsonb, text) to authenticated, service_role;
revoke execute on function app.backup_tables() from public, anon, authenticated;
