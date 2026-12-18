-- 022 (18.12.2026):
-- 1) лічильник відгуків для всіх (тизер Pro на картці);
-- 2) тестові гравці приховані: їх бачать лише тестові акаунти й суперадмін, взаємодіють вони лише між собою;
-- 3) сесія живе не довше 3 діб (на Free немає «Time-box user sessions», тому чистимо auth.sessions за розкладом);
-- 4) гігієна прав: тригерні функції не можна викликати напряму.

-- ============ 1. Скільки відгуків про гравця ============
create or replace function public.player_comments_count(p_player uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from player_comments where player_id = p_player and hidden_at is null;
$$;
revoke all on function public.player_comments_count(uuid) from public;
grant execute on function public.player_comments_count(uuid) to anon, authenticated;

-- ============ 2. Тестові гравці ============
alter table public.players add column if not exists is_test boolean not null default false;
update public.players pl set is_test = true
from public.profiles pr where pr.id = pl.owner_id and pr.is_test and not pl.is_test;

-- Чи бачить поточний користувач тестові дані: тестовий акаунт або суперадмін.
create or replace function public.sees_test()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_test or is_superadmin from profiles where id = auth.uid()), false);
$$;
revoke all on function public.sees_test() from public;
grant execute on function public.sees_test() to anon, authenticated;

drop policy if exists "players: read all" on public.players;
create policy "players: read all" on public.players for select to anon, authenticated
  using (not is_test or public.sees_test());

-- Гравець, якого вніс тестовий акаунт, теж тестовий; клієнт цей прапорець не змінює.
create or replace function public.players_test_mark()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new; -- SQL Editor / service role
  end if;
  if tg_op = 'INSERT' then
    new.is_test := coalesce((select is_test from profiles where id = auth.uid()), false);
  else
    new.is_test := old.is_test;
  end if;
  return new;
end $$;
drop trigger if exists players_test_mark on public.players;
create trigger players_test_mark before insert or update on public.players
  for each row execute function public.players_test_mark();

-- Оцінки, навички, відгуки й позначки: тестові акаунти — лише тестовим гравцям, звичайні — лише звичайним.
-- Суперадмін може все.
create or replace function public.test_isolation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  actor_test boolean;
  actor_super boolean;
  target_test boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  select is_test, is_superadmin into actor_test, actor_super from profiles where id = auth.uid();
  if coalesce(actor_super, false) then
    return new;
  end if;
  select is_test into target_test from players where id = new.player_id;
  if coalesce(target_test, false) <> coalesce(actor_test, false) then
    if coalesce(actor_test, false) then
      raise exception 'Тестовий акаунт може взаємодіяти лише з тестовими гравцями';
    end if;
    raise exception 'Гравця не знайдено';
  end if;
  return new;
end $$;

drop trigger if exists test_isolation on public.votes;
create trigger test_isolation before insert or update on public.votes for each row execute function public.test_isolation();
drop trigger if exists test_isolation on public.skill_votes;
create trigger test_isolation before insert or update on public.skill_votes for each row execute function public.test_isolation();
drop trigger if exists test_isolation on public.player_comments;
create trigger test_isolation before insert or update on public.player_comments for each row execute function public.test_isolation();
drop trigger if exists test_isolation on public.player_flags;
create trigger test_isolation before insert or update on public.player_flags for each row execute function public.test_isolation();

-- ============ 3. Сесії не довше 3 діб ============
-- Access-токен живе 1 годину (налаштування Auth за замовчуванням) і оновлюється refresh-токеном із сесії.
-- Видаливши сесію, ми гасимо її refresh-токени: щонайбільше за годину користувач має увійти через Telegram знову.
create extension if not exists pg_cron;
select cron.schedule('auth-sessions-3-days', '7 * * * *',
  $$delete from auth.sessions where created_at < now() - interval '3 days'$$);

-- ============ 4. Гігієна прав ============
revoke all on function public.players_guard() from public, anon, authenticated;
revoke all on function public.pro_sync() from public, anon, authenticated;
revoke all on function public.profiles_admin_sync() from public, anon, authenticated;
revoke all on function public.votes_log() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.players_test_mark() from public, anon, authenticated;
revoke all on function public.test_isolation() from public, anon, authenticated;
