-- Padel LVL — схема бази, етап 1 (відкрита таблиця без реєстрації).
-- Виконати один раз: Supabase Dashboard → SQL Editor → вставити файл повністю → Run.

-- ============ Гравці ============
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 120),
  telegram text unique check (telegram ~ '^[a-z0-9_]{4,32}$'),
  photo_url text not null check (photo_url <> ''),
  city text check (char_length(city) <= 80),
  gender text check (gender in ('m', 'f')),
  self_level smallint check (self_level between 1 and 9),

  rankedin_id text check (rankedin_id ~ '^R[0-9]{6,12}$'),
  rankedin_player_id integer,
  rankedin_skill numeric(7, 2),
  rankedin_fed_skill numeric(7, 2),
  rankedin_fed_name text,

  upf_points numeric(10, 2),
  upf_place integer,
  upf_category text,

  racketid_rating numeric(8, 2),
  pado_elo integer,
  pado_level numeric(5, 2),

  dropball_url text check (dropball_url ~ '^https://dropball\.app/player/[A-Za-z0-9._-]+$'),
  dropball_rating numeric(6, 2),
  dropball_level text,

  ext_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists players_full_name_idx on public.players (lower(full_name));

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists players_touch on public.players;
create trigger players_touch before update on public.players
  for each row execute function public.touch_updated_at();

-- ============ Оцінки ============
-- Таблиця закрита від прямого читання: назовні віддаються лише агрегати (view player_stats).
-- role = 'admin' з'явиться на 2-му етапі разом з реєстрацією; admin_name — публічний підпис адміністратора.
create table if not exists public.votes (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  voter_key text not null check (char_length(voter_key) between 16 and 64),
  role text not null default 'community' check (role in ('community', 'admin')),
  admin_name text,
  level smallint not null check (level between 1 and 9),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, voter_key)
);

create index if not exists votes_player_idx on public.votes (player_id);

-- ============ Агрегати ============
create or replace view public.player_stats as
select
  p.id as player_id,
  count(v.id)::int as votes_count,
  (count(v.id) filter (where v.role = 'community'))::int as community_count,
  (count(v.id) filter (where v.role = 'admin'))::int as admin_count,
  round(avg(v.level) filter (where v.role = 'community'), 2) as community_avg,
  round(avg(v.level) filter (where v.role = 'admin'), 2) as admin_avg,
  (
    select array_agg(coalesce(c.n, 0)::int order by g)
    from generate_series(1, 9) g
    left join (
      select level, count(*) as n from public.votes where player_id = p.id group by level
    ) c on c.level = g
  ) as distribution
from public.players p
left join public.votes v on v.player_id = p.id
group by p.id;

-- ============ Голосування ============
-- Єдиний спосіб записати голос: функція з security definer.
-- Один voter_key = один голос за гравця; повторний виклик змінює оцінку, p_level = null видаляє її.
create or replace function public.cast_vote(p_player uuid, p_level smallint, p_voter_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_voter_key is null or char_length(p_voter_key) < 16 then
    raise exception 'invalid voter key';
  end if;
  if p_level is null then
    delete from votes where player_id = p_player and voter_key = p_voter_key and role = 'community';
    return;
  end if;
  insert into votes (player_id, voter_key, level)
  values (p_player, p_voter_key, p_level)
  on conflict (player_id, voter_key)
  do update set level = excluded.level, updated_at = now()
  where votes.role = 'community';
end $$;

revoke all on function public.cast_vote(uuid, smallint, text) from public;
grant execute on function public.cast_vote(uuid, smallint, text) to anon, authenticated;

-- ============ Доступ (RLS) ============
alter table public.players enable row level security;
alter table public.votes enable row level security;

-- Етап 1: таблиця відкрита всім на читання, додавання й правку. Видаляти можна лише з Dashboard.
drop policy if exists "players: read all" on public.players;
create policy "players: read all" on public.players for select to anon, authenticated using (true);
drop policy if exists "players: insert all" on public.players;
create policy "players: insert all" on public.players for insert to anon, authenticated with check (true);
drop policy if exists "players: update all" on public.players;
create policy "players: update all" on public.players for update to anon, authenticated using (true) with check (true);

-- Явні права для Data API (у нових проєктах автогрант таблиць може бути вимкнено).
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.players to anon, authenticated;

-- votes: політик немає, отже прямий доступ закритий (працює лише через cast_vote і player_stats).
revoke all on public.votes from anon, authenticated;
grant select on public.player_stats to anon, authenticated;

-- ============ Фото ============
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "photos: upload" on storage.objects;
create policy "photos: upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'photos');
