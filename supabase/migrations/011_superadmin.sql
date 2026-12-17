-- Суперадмин (владелец проекта) назначает администраторов по Telegram-нику.
-- Администратор: голос с повышенным весом и отметки игрокам. Доступ к данным Pro — только по подписке.

alter table public.profiles add column if not exists is_superadmin boolean not null default false;
update public.profiles set is_superadmin = true where telegram = 'larin_dmytro' and not is_test;

create or replace function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_superadmin from profiles where id = auth.uid()), false)
$$;

-- Pro = только действующая подписка (администраторство больше не даёт Pro).
create or replace function public.is_pro() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(pro_until > now(), false) from profiles where id = auth.uid()), false)
$$;

-- Назначенные администраторы по нику: работает и для тех, кто ещё ни разу не входил.
create table if not exists public.admin_grants (
  telegram text primary key check (telegram ~ '^[a-z0-9_]{4,32}$'),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
alter table public.admin_grants enable row level security;
revoke all on public.admin_grants from anon, authenticated;
grant all on public.admin_grants to service_role;

insert into public.admin_grants (telegram)
select telegram from public.profiles where is_admin and not is_superadmin
on conflict do nothing;

-- is_admin профиля всегда следует из admin_grants (и суперадмин — тоже администратор).
create or replace function public.profiles_admin_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.is_admin := new.is_superadmin or exists (select 1 from admin_grants g where g.telegram = new.telegram);
  return new;
end $$;
drop trigger if exists profiles_admin_sync on public.profiles;
create trigger profiles_admin_sync before insert or update of telegram, is_superadmin, is_admin on public.profiles
  for each row execute function public.profiles_admin_sync();
update public.profiles set is_admin = is_admin; -- пересчитать по триггеру

-- Профиль видит только сам пользователь.
drop policy if exists "profiles: own or admin" on public.profiles;
drop policy if exists "profiles: own" on public.profiles;
create policy "profiles: own" on public.profiles for select to authenticated using (id = auth.uid());

drop function if exists public.admin_set_user(uuid, integer, boolean);

create or replace function public.superadmin_list_admins()
returns table (telegram text, display_name text, player_id uuid, is_superadmin boolean, has_profile boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return query
    select pr.telegram, pr.display_name, pl.id, true, true, pr.created_at
    from profiles pr left join players pl on pl.owner_id = pr.id
    where pr.is_superadmin
    union all
    select g.telegram, pr.display_name, pl.id, false, pr.id is not null, g.created_at
    from admin_grants g
    left join profiles pr on pr.telegram = g.telegram
    left join players pl on pl.owner_id = pr.id
    order by 4 desc, 6;
end $$;

create or replace function public.superadmin_add_admin(p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(trim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if tg !~ '^[a-z0-9_]{4,32}$' then raise exception 'Невірний Telegram-нік'; end if;
  if exists (select 1 from profiles where telegram = tg and is_superadmin) then raise exception 'Це суперадміністратор'; end if;
  insert into admin_grants (telegram, created_by) values (tg, auth.uid()) on conflict do nothing;
  update profiles set is_admin = true where telegram = tg;
end $$;

create or replace function public.superadmin_remove_admin(p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from admin_grants where telegram = lower(p_telegram);
  update profiles set is_admin = false where telegram = lower(p_telegram);
end $$;

revoke all on function public.superadmin_list_admins() from public;
revoke all on function public.superadmin_add_admin(text) from public;
revoke all on function public.superadmin_remove_admin(text) from public;
grant execute on function public.superadmin_list_admins() to authenticated;
grant execute on function public.superadmin_add_admin(text) to authenticated;
grant execute on function public.superadmin_remove_admin(text) to authenticated;

-- Отметку нельзя поставить самому себе.
create or replace function public.add_flag(p_player uuid, p_direction text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  if p_direction not in ('under', 'over') then raise exception 'Невідомий напрямок'; end if;
  if exists (select 1 from players where id = p_player and owner_id = auth.uid()) then
    raise exception 'Собі позначку поставити не можна';
  end if;
  update player_flags set removed_at = now()
    where player_id = p_player and admin_id = auth.uid() and removed_at is null;
  insert into player_flags (player_id, direction, admin_id) values (p_player, p_direction, auth.uid());
end $$;
