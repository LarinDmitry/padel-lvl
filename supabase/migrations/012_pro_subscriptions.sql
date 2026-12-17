-- Pro как подписка: у каждой выдачи есть дата начала и окончания, источник и кто выдал.
-- profiles.pro_until — кэш «до какого числа действует Pro», его поддерживает триггер.
-- Отметки администраторов видят только Pro и администраторы.

create table if not exists public.pro_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('payment', 'promo', 'test')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  note text check (char_length(note) <= 200),
  granted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists pro_subscriptions_user_idx on public.pro_subscriptions (user_id);
alter table public.pro_subscriptions enable row level security;
revoke all on public.pro_subscriptions from anon, authenticated;
grant all on public.pro_subscriptions to service_role;

-- уже выданный тестовый Pro переносим в подписки
insert into public.pro_subscriptions (user_id, source, starts_at, ends_at, note)
select id, 'test', least(now(), pro_until - interval '30 days'), pro_until, 'перенесено'
from public.profiles p
where pro_until > now() and not exists (select 1 from public.pro_subscriptions s where s.user_id = p.id);

create or replace function public.pro_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := coalesce(new.user_id, old.user_id);
begin
  update profiles set pro_until = (
    select max(ends_at) from pro_subscriptions where user_id = uid and revoked_at is null
  ), updated_at = now()
  where id = uid;
  return null;
end $$;
drop trigger if exists pro_sync on public.pro_subscriptions;
create trigger pro_sync after insert or update or delete on public.pro_subscriptions
  for each row execute function public.pro_sync();

-- новая подписка начинается с конца текущей (продление) или с текущего момента
create or replace function public.pro_add(p_user uuid, p_source text, p_days integer, p_note text, p_by uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  st timestamptz;
  en timestamptz;
begin
  select greatest(now(), coalesce(max(ends_at), now())) into st
  from pro_subscriptions where user_id = p_user and revoked_at is null;
  en := st + make_interval(days => p_days);
  insert into pro_subscriptions (user_id, source, starts_at, ends_at, note, granted_by)
  values (p_user, p_source, st, en, nullif(trim(coalesce(p_note, '')), ''), p_by);
  return en;
end $$;
revoke all on function public.pro_add(uuid, text, integer, text, uuid) from public, anon, authenticated;

create or replace function public.activate_test_pro()
returns timestamptz language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  if coalesce((select value::text::boolean from app_settings where key = 'test_pro_self_serve'), false) is not true then
    raise exception 'Тестова активація Pro вимкнена';
  end if;
  return public.pro_add(auth.uid(), 'test', 30, null, auth.uid());
end $$;

create or replace function public.superadmin_grant_pro(p_telegram text, p_days integer, p_note text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(trim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
  target uuid;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if p_days is null or p_days < 1 or p_days > 3660 then raise exception 'Невірний строк'; end if;
  select id into target from profiles where telegram = tg;
  if target is null then raise exception 'Користувач @% ще не входив на сайт', tg; end if;
  return public.pro_add(target, 'promo', p_days, p_note, auth.uid());
end $$;

create or replace function public.superadmin_revoke_pro(p_subscription bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  update pro_subscriptions set revoked_at = now() where id = p_subscription and revoked_at is null;
end $$;

create or replace function public.superadmin_list_pro()
returns table (id bigint, telegram text, display_name text, player_id uuid, source text,
               starts_at timestamptz, ends_at timestamptz, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return query
    select s.id, pr.telegram, pr.display_name, pl.id, s.source, s.starts_at, s.ends_at, s.note
    from pro_subscriptions s
    join profiles pr on pr.id = s.user_id
    left join players pl on pl.owner_id = s.user_id
    where s.revoked_at is null and s.ends_at > now()
    order by s.ends_at;
end $$;

revoke all on function public.superadmin_grant_pro(text, integer, text) from public;
revoke all on function public.superadmin_revoke_pro(bigint) from public;
revoke all on function public.superadmin_list_pro() from public;
grant execute on function public.superadmin_grant_pro(text, integer, text) to authenticated;
grant execute on function public.superadmin_revoke_pro(bigint) to authenticated;
grant execute on function public.superadmin_list_pro() to authenticated;

-- Отметки администраторов: только для Pro и администраторов (остальным — пусто, без намёка на существование).
drop view if exists public.player_flags_public;
create view public.player_flags_public as
select f.player_id,
       f.direction,
       count(*)::int as admins,
       min(f.created_at) as first_at,
       max(f.created_at) as last_at,
       case when count(*) >= 3 then 'red' else 'yellow' end as severity,
       coalesce(bool_or(f.admin_id = auth.uid()), false) as mine
from public.player_flags f
where f.removed_at is null and (public.is_pro() or public.is_admin())
group by f.player_id, f.direction;
grant select on public.player_flags_public to anon, authenticated;
grant all on public.player_flags_public to service_role;
