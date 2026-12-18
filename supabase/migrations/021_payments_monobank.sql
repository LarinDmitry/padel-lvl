-- 021: подготовка оплаты Pro через интернет-эквайринг monobank.
-- Решения (18.12.2026): разовая покупка без автосписания; 250 грн / 31 день и 2500 грн / 365 дней;
-- новый срок начинается после текущего (pro_add). Данных карт у нас нет: человек платит на странице mono,
-- mono сообщает результат вебхуком; функция pay-webhook перепроверяет статус в API mono и только тогда
-- включает Pro через pro_apply_payment (миграция 019). Цена берётся из pro_plans на сервере, не с клиента.

create table if not exists public.pro_plans (
  code text primary key check (code ~ '^[a-z0-9_]{2,20}$'),
  title text not null,
  amount integer not null check (amount > 0),          -- в копейках
  currency text not null default 'UAH' check (currency ~ '^[A-Z]{3}$'),
  days integer not null check (days between 1 and 3660),
  sort smallint not null default 0,
  active boolean not null default true
);
alter table public.pro_plans enable row level security;
drop policy if exists "pro_plans: read active" on public.pro_plans;
create policy "pro_plans: read active" on public.pro_plans for select to anon, authenticated using (active);
revoke all on public.pro_plans from anon, authenticated;
grant select on public.pro_plans to anon, authenticated;
grant all on public.pro_plans to service_role;

insert into public.pro_plans (code, title, amount, currency, days, sort) values
  ('month', 'Pro на місяць', 25000, 'UAH', 31, 1),
  ('year', 'Pro на рік', 250000, 'UAH', 365, 2)
on conflict (code) do update set title = excluded.title, amount = excluded.amount, currency = excluded.currency,
  days = excluded.days, sort = excluded.sort;

-- Заказ: создаётся до перехода на оплату; статусы — как у mono.
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan text not null references public.pro_plans (code),
  amount integer not null check (amount > 0),
  currency text not null,
  days integer not null,
  provider text not null default 'monobank',
  invoice_id text unique,
  page_url text,
  status text not null default 'new'
    check (status in ('new', 'created', 'processing', 'hold', 'success', 'failure', 'reversed', 'expired', 'error')),
  failure_reason text,
  pro_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payment_orders_user_idx on public.payment_orders (user_id, created_at desc);
alter table public.payment_orders enable row level security;
drop policy if exists "payment_orders: own" on public.payment_orders;
create policy "payment_orders: own" on public.payment_orders for select to authenticated using (user_id = auth.uid());
revoke all on public.payment_orders from anon, authenticated;
grant select on public.payment_orders to authenticated;
grant all on public.payment_orders to service_role;

-- Выключатель: пока ФОП/эквайринг не подключены, кнопки оплаты неактивны.
insert into public.app_settings (key, value) values ('payments_enabled', 'false'::jsonb)
on conflict (key) do nothing;

create or replace function public.payments_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value::text::boolean from app_settings where key = 'payments_enabled'), false)
$$;
revoke all on function public.payments_enabled() from public;
grant execute on function public.payments_enabled() to anon, authenticated;

create or replace function public.superadmin_set_payments(p_enabled boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  insert into app_settings (key, value) values ('payments_enabled', to_jsonb(coalesce(p_enabled, false)))
  on conflict (key) do update set value = excluded.value;
  return coalesce(p_enabled, false);
end $$;
revoke all on function public.superadmin_set_payments(boolean) from public;
grant execute on function public.superadmin_set_payments(boolean) to authenticated;

-- Оплаты в суперадминке
create or replace function public.superadmin_list_orders(p_limit integer default 50)
returns table (id uuid, telegram text, display_name text, plan text, amount integer, currency text, status text,
               invoice_id text, failure_reason text, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return query
    select o.id, pr.telegram, pr.display_name, o.plan, o.amount, o.currency, o.status, o.invoice_id, o.failure_reason, o.created_at, o.updated_at
    from payment_orders o left join profiles pr on pr.id = o.user_id
    where o.status <> 'new'
    order by o.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 500);
end $$;
revoke all on function public.superadmin_list_orders(integer) from public;
grant execute on function public.superadmin_list_orders(integer) to authenticated;

select (select count(*) from public.pro_plans) as plans, public.payments_enabled() as enabled;
