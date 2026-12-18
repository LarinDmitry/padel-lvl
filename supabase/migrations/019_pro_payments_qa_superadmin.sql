-- 019: Pro двома шляхами й тестовий вхід лише для суперадміна.
--
-- 1) Оплата: вебхук платіжного провайдера (Edge Function з service_role, перевіряє підпис провайдера)
--    викликає pro_apply_payment(...). Платіж записується в журнал; повтор того самого замовлення
--    (провайдери шлють сповіщення по кілька разів) Pro вдруге не продовжує.
-- 2) Промо: суперадмін видає безкоштовно — superadmin_grant_pro (міграція 012), без змін.
-- Обидва шляхи складаються: нова підписка починається з кінця поточної (pro_add).

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('wayforpay', 'liqpay', 'monobank', 'stripe', 'manual')),
  order_id text not null check (char_length(order_id) between 1 and 120),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null default 'UAH' check (currency ~ '^[A-Z]{3}$'),
  days integer not null check (days between 1 and 3660),
  status text not null check (status in ('paid', 'refunded')),
  subscription_id bigint references public.pro_subscriptions (id) on delete set null,
  raw jsonb,
  created_at timestamptz not null default now(),
  unique (provider, order_id)
);
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant all on public.payments to service_role;

-- Застосувати оплачене (або повернуте) замовлення. Лише service_role: викликає вебхук після перевірки підпису.
create or replace function public.pro_apply_payment(
  p_provider text, p_order_id text, p_user uuid, p_amount numeric, p_currency text, p_days integer,
  p_status text default 'paid', p_raw jsonb default null
) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  pay payments%rowtype;
  sub_id bigint;
  until timestamptz;
begin
  select * into pay from payments where provider = p_provider and order_id = p_order_id for update;

  if p_status = 'refunded' then
    if found and pay.status = 'paid' then
      update payments set status = 'refunded', raw = coalesce(p_raw, raw) where id = pay.id;
      update pro_subscriptions set revoked_at = now() where id = pay.subscription_id and revoked_at is null;
    end if;
    return (select pro_until from profiles where id = p_user);
  end if;

  if found then  -- повторне сповіщення про те саме замовлення
    return (select pro_until from profiles where id = pay.user_id);
  end if;

  until := public.pro_add(p_user, 'payment', p_days, p_provider || ':' || p_order_id, null);
  select max(id) into sub_id from pro_subscriptions where user_id = p_user and source = 'payment';
  insert into payments (provider, order_id, user_id, amount, currency, days, status, subscription_id, raw)
  values (p_provider, p_order_id, p_user, p_amount, upper(p_currency), p_days, 'paid', sub_id, p_raw);
  return until;
end $$;
revoke all on function public.pro_apply_payment(text, text, uuid, numeric, text, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.pro_apply_payment(text, text, uuid, numeric, text, integer, text, jsonb) to service_role;

-- Самоактивація тестового Pro більше не потрібна.
drop function if exists public.activate_test_pro();
delete from public.app_settings where key = 'test_pro_self_serve';

-- Тестовий вхід: замість «вікна» функція qa-login перевіряє, що її викликає суперадмін.
drop function if exists public.qa_login_until();
drop function if exists public.superadmin_set_qa_login(integer);
delete from public.app_settings where key = 'qa_login_until';

select
  (select count(*) from pg_proc where proname = 'pro_apply_payment') as apply_fn,
  (select count(*) from pg_proc where proname in ('activate_test_pro', 'qa_login_until', 'superadmin_set_qa_login')) as dropped_left;
