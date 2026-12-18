-- 022 (18.12.2026):
-- 1) счётчик отзывов для всех (тизер Pro на карточке);
-- 2) тестовые игроки скрыты: их видят только тестовые аккаунты и суперадмин, взаимодействуют они только между собой;
-- 3) сессия живёт не дольше 3 суток (на Free нет «Time-box user sessions», поэтому чистим auth.sessions по расписанию);
-- 4) гигиена прав: триггерные функции нельзя вызывать напрямую.

-- ============ 1. Сколько отзывов о гравці ============
create or replace function public.player_comments_count(p_player uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from player_comments where player_id = p_player and hidden_at is null;
$$;
revoke all on function public.player_comments_count(uuid) from public;
grant execute on function public.player_comments_count(uuid) to anon, authenticated;

-- ============ 2. Тестовые игроки ============
alter table public.players add column if not exists is_test boolean not null default false;
update public.players pl set is_test = true
from public.profiles pr where pr.id = pl.owner_id and pr.is_test and not pl.is_test;

-- Видит ли текущий пользователь тестовые данные: тестовый аккаунт или суперадмин.
create or replace function public.sees_test()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_test or is_superadmin from profiles where id = auth.uid()), false);
$$;
revoke all on function public.sees_test() from public;
grant execute on function public.sees_test() to anon, authenticated;

drop policy if exists "players: read all" on public.players;
create policy "players: read all" on public.players for select to anon, authenticated
  using (not is_test or public.sees_test());

-- Игрок, которого внёс тестовый аккаунт, тоже тестовый; клиент этот флаг не меняет.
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

-- Оценки, навыки, отзывы и отметки: тестовые аккаунты — только тестовым игрокам, обычные — только обычным.
-- Суперадмин может всё.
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

-- ============ 3. Сессии не дольше 3 суток ============
-- Access-токен живёт 1 час (настройка Auth по умолчанию) и обновляется refresh-токеном из сессии.
-- Удалив сессию, мы гасим её refresh-токены: максимум через час пользователь должен войти через Telegram заново.
create extension if not exists pg_cron;
select cron.schedule('auth-sessions-3-days', '7 * * * *',
  $$delete from auth.sessions where created_at < now() - interval '3 days'$$);

-- ============ 4. Гигиена прав ============
revoke all on function public.players_guard() from public, anon, authenticated;
revoke all on function public.pro_sync() from public, anon, authenticated;
revoke all on function public.profiles_admin_sync() from public, anon, authenticated;
revoke all on function public.votes_log() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.players_test_mark() from public, anon, authenticated;
revoke all on function public.test_isolation() from public, anon, authenticated;
