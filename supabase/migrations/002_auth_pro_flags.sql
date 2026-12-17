-- Padel LVL — этап 2: вход через Telegram, профили, Free/Pro, закрытые Pro-данные, голос,
-- отметки администраторов, голосование только для зарегистрированных.
-- Выполняется один раз после 001_init.sql.

-- ============ Профили пользователей ============
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  telegram_id bigint not null unique,
  telegram text not null unique check (telegram ~ '^[a-z0-9_]{4,32}$'),
  display_name text not null,
  pro_until timestamptz,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
$$;

-- Pro = активна подписка или администратор.
create or replace function public.is_pro() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin or coalesce(pro_until > now(), false) from profiles where id = auth.uid()), false)
$$;

alter table public.profiles enable row level security;
drop policy if exists "profiles: own or admin" on public.profiles;
create policy "profiles: own or admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- ============ Игроки: владелец и автор ============
alter table public.players
  add column if not exists owner_id uuid references auth.users (id) on delete set null,
  add column if not exists created_by uuid references auth.users (id) on delete set null;
create unique index if not exists players_owner_uidx on public.players (owner_id) where owner_id is not null;
alter table public.players alter column telegram set not null;

-- ============ Pro-данные: внешние рейтинги и голос (отдельная таблица = закрыта правами) ============
create table if not exists public.player_pro (
  player_id uuid primary key references public.players (id) on delete cascade,
  rankedin_id text check (rankedin_id ~ '^R[0-9]{6,12}$'),
  rankedin_name text,
  rankedin_player_id integer,
  rankedin_skill numeric(7, 2),
  rankedin_fed_skill numeric(7, 2),
  rankedin_fed_name text,
  upf_points numeric(10, 2),
  upf_place integer,
  upf_category text,
  racketid_rating numeric(8, 2),
  pado_elo integer,
  dropball_url text check (dropball_url ~ '^https://dropball\.app/player/[A-Za-z0-9._-]+$'),
  dropball_rating numeric(6, 2),
  voice_path text,
  ext_updated_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Переносим то, что уже было в players (если колонки ещё существуют).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'players' and column_name = 'rankedin_id') then
    insert into public.player_pro (player_id, rankedin_id, rankedin_player_id, rankedin_skill, rankedin_fed_skill, rankedin_fed_name,
      upf_points, upf_place, upf_category, racketid_rating, pado_elo, dropball_url, dropball_rating, ext_updated_at)
    select id, rankedin_id, rankedin_player_id, rankedin_skill, rankedin_fed_skill, rankedin_fed_name,
      upf_points, upf_place, upf_category, racketid_rating, pado_elo, dropball_url, dropball_rating, ext_updated_at
    from public.players
    on conflict (player_id) do nothing;

    alter table public.players
      drop column rankedin_id, drop column rankedin_player_id, drop column rankedin_skill, drop column rankedin_fed_skill,
      drop column rankedin_fed_name, drop column upf_points, drop column upf_place, drop column upf_category,
      drop column racketid_rating, drop column pado_elo, drop column pado_level, drop column dropball_url,
      drop column dropball_rating, drop column dropball_level, drop column ext_updated_at;
  end if;
end $$;

drop trigger if exists player_pro_touch on public.player_pro;
create trigger player_pro_touch before update on public.player_pro
  for each row execute function public.touch_updated_at();

alter table public.player_pro enable row level security;
drop policy if exists "player_pro: pro or owner" on public.player_pro;
create policy "player_pro: pro or owner" on public.player_pro for select to authenticated
  using (public.is_pro() or exists (select 1 from public.players p where p.id = player_id and p.owner_id = auth.uid()));
revoke all on public.player_pro from anon, authenticated;
grant select on public.player_pro to authenticated;

-- Какие источники привязаны (без значений) — видно всем, чтобы Free видел, что данные есть.
create or replace view public.player_sources as
select player_id,
  rankedin_id is not null as has_rankedin,
  upf_points is not null as has_upf,
  racketid_rating is not null as has_racketid,
  pado_elo is not null as has_pado,
  dropball_rating is not null or dropball_url is not null as has_dropball,
  voice_path is not null as has_voice
from public.player_pro;
grant select on public.player_sources to anon, authenticated;

-- ============ Права на игроков ============
-- Читать могут все; добавлять — вошедшие; менять — владелец, автор (пока профиль не занят) или админ.
-- Самооценку меняет только владелец; owner_id/created_by выставляются сервером.
create or replace function public.players_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_tg text;
begin
  if uid is null then
    return new; -- service role / SQL editor
  end if;
  select telegram into my_tg from profiles where id = uid;
  if tg_op = 'INSERT' then
    new.created_by := uid;
    new.owner_id := null;
    if my_tg is not null and new.telegram = my_tg and not exists (select 1 from players where owner_id = uid) then
      new.owner_id := uid; -- саморегистрация
    elsif new.self_level is not null then
      new.self_level := null; -- самооценку ставит только сам игрок
    end if;
    return new;
  end if;
  -- UPDATE
  new.owner_id := old.owner_id;
  new.created_by := old.created_by;
  if new.self_level is distinct from old.self_level and old.owner_id is distinct from uid then
    raise exception 'Самооцінку може змінити лише сам гравець';
  end if;
  if old.owner_id is not null and new.telegram is distinct from old.telegram and not public.is_admin() then
    raise exception 'Telegram зареєстрованого гравця змінити не можна';
  end if;
  return new;
end $$;

drop trigger if exists players_guard on public.players;
create trigger players_guard before insert or update on public.players
  for each row execute function public.players_guard();

drop policy if exists "players: insert all" on public.players;
drop policy if exists "players: update all" on public.players;
drop policy if exists "players: insert authenticated" on public.players;
create policy "players: insert authenticated" on public.players for insert to authenticated with check (true);
drop policy if exists "players: update owner creator admin" on public.players;
create policy "players: update owner creator admin" on public.players for update to authenticated
  using (owner_id = auth.uid() or (owner_id is null and created_by = auth.uid()) or public.is_admin())
  with check (true);
revoke insert, update, delete on public.players from anon;
grant select on public.players to anon;
grant select, insert, update on public.players to authenticated;

-- Сохранение ссылок и ручных значений (Pro-таблица). Автополя заполняет функция sync-player.
create or replace function public.save_player_links(
  p_player uuid, p_rankedin_id text, p_dropball_url text, p_racketid numeric, p_pado_elo integer
) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  pl players%rowtype;
  cur player_pro%rowtype;
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select * into pl from players where id = p_player;
  if not found then raise exception 'Гравця не знайдено'; end if;
  if not (pl.owner_id = uid or (pl.owner_id is null and pl.created_by = uid) or public.is_pro()) then
    raise exception 'Недостатньо прав';
  end if;
  select * into cur from player_pro where player_id = p_player;
  insert into player_pro (player_id, rankedin_id, dropball_url, racketid_rating, pado_elo)
  values (p_player, p_rankedin_id, p_dropball_url, p_racketid, p_pado_elo)
  on conflict (player_id) do update set
    rankedin_id = excluded.rankedin_id,
    dropball_url = excluded.dropball_url,
    racketid_rating = excluded.racketid_rating,
    pado_elo = excluded.pado_elo;
  -- Сменился профиль Rankedin — старые автоданные больше не относятся к игроку.
  if cur.player_id is not null and cur.rankedin_id is distinct from p_rankedin_id then
    update player_pro set rankedin_name = null, rankedin_player_id = null, rankedin_skill = null,
      rankedin_fed_skill = null, rankedin_fed_name = null, upf_points = null, upf_place = null, upf_category = null
    where player_id = p_player;
  end if;
  if cur.player_id is not null and cur.dropball_url is distinct from p_dropball_url then
    update player_pro set dropball_rating = null where player_id = p_player;
  end if;
end $$;
revoke all on function public.save_player_links(uuid, text, text, numeric, integer) from public;
grant execute on function public.save_player_links(uuid, text, text, numeric, integer) to authenticated;

-- ============ Голосование (только зарегистрированные игроки) ============
drop view if exists public.player_stats;
drop function if exists public.cast_vote(uuid, smallint, text);
drop table if exists public.votes;

create table public.votes (
  player_id uuid not null references public.players (id) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  level smallint not null check (level between 1 and 9),
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (player_id, voter_id)
);
create index votes_voter_idx on public.votes (voter_id);

alter table public.votes enable row level security;
create policy "votes: own" on public.votes for select to authenticated using (voter_id = auth.uid());
revoke all on public.votes from anon, authenticated;
grant select on public.votes to authenticated;

create view public.player_stats as
select
  p.id as player_id,
  count(v.player_id)::int as votes_count,
  (count(v.player_id) filter (where not v.is_admin))::int as community_count,
  (count(v.player_id) filter (where v.is_admin))::int as admin_count,
  round(avg(v.level) filter (where not v.is_admin), 2) as community_avg,
  round(avg(v.level) filter (where v.is_admin), 2) as admin_avg,
  (
    select array_agg(coalesce(c.n, 0)::int order by g)
    from generate_series(1, 9) g
    left join (select level, count(*) as n from public.votes where player_id = p.id group by level) c on c.level = g
  ) as distribution
from public.players p
left join public.votes v on v.player_id = p.id
group by p.id;
grant select on public.player_stats to anon, authenticated;

-- Оценки администраторов открыты всем: администратор отвечает за свою оценку.
create view public.admin_votes as
select v.player_id, pr.display_name as admin_name, v.level, v.updated_at
from public.votes v join public.profiles pr on pr.id = v.voter_id
where v.is_admin;
grant select on public.admin_votes to anon, authenticated;

create or replace function public.cast_vote(p_player uuid, p_level smallint)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
begin
  if uid is null then raise exception 'Щоб голосувати, увійдіть через Telegram'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб голосувати, створіть свій профіль гравця з фото'; end if;
  if my_player = p_player then raise exception 'За себе не голосують: вкажіть самооцінку у своєму профілі'; end if;
  if p_level is null then
    delete from votes where player_id = p_player and voter_id = uid;
    return;
  end if;
  insert into votes (player_id, voter_id, level, is_admin)
  values (p_player, uid, p_level, public.is_admin())
  on conflict (player_id, voter_id)
  do update set level = excluded.level, is_admin = excluded.is_admin, updated_at = now();
end $$;
revoke all on function public.cast_vote(uuid, smallint) from public;
grant execute on function public.cast_vote(uuid, smallint) to authenticated;

-- Кто и как голосовал — только для Pro.
create or replace function public.player_voters(p_player uuid)
returns table (voter_name text, voter_telegram text, voter_player_id uuid, level smallint, is_admin boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_pro() then raise exception 'Доступно в Pro'; end if;
  return query
    select pr.display_name, pr.telegram, pl.id, v.level, v.is_admin, v.updated_at
    from votes v
    join profiles pr on pr.id = v.voter_id
    left join players pl on pl.owner_id = v.voter_id
    where v.player_id = p_player
    order by v.updated_at desc;
end $$;
revoke all on function public.player_voters(uuid) from public;
grant execute on function public.player_voters(uuid) to authenticated;

-- ============ Отметки администраторов ============
create table if not exists public.player_flags (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  severity text not null check (severity in ('yellow', 'red')),
  direction text not null check (direction in ('under', 'over')),
  note text check (char_length(note) <= 500),
  admin_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index if not exists player_flags_player_idx on public.player_flags (player_id);
alter table public.player_flags enable row level security;
revoke all on public.player_flags from anon, authenticated;

create or replace view public.player_flags_public as
select f.id, f.player_id, f.severity, f.direction, f.note, pr.display_name as admin_name, f.created_at
from public.player_flags f left join public.profiles pr on pr.id = f.admin_id
where f.removed_at is null;
grant select on public.player_flags_public to anon, authenticated;

create or replace function public.add_flag(p_player uuid, p_severity text, p_direction text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  insert into player_flags (player_id, severity, direction, note, admin_id)
  values (p_player, p_severity, p_direction, nullif(trim(p_note), ''), auth.uid());
end $$;

create or replace function public.remove_flag(p_flag bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  update player_flags set removed_at = now() where id = p_flag;
end $$;
revoke all on function public.add_flag(uuid, text, text, text) from public;
revoke all on function public.remove_flag(bigint) from public;
grant execute on function public.add_flag(uuid, text, text, text) to authenticated;
grant execute on function public.remove_flag(bigint) to authenticated;

-- ============ Подписка (тестовый режим) и управление ролями ============
create table if not exists public.app_settings (key text primary key, value jsonb not null);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('test_pro_self_serve', 'true') on conflict (key) do nothing;

-- Пока нет оплаты: Pro на 30 дней по кнопке (выключается настройкой test_pro_self_serve).
create or replace function public.activate_test_pro()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  res timestamptz;
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  if coalesce((select value::text::boolean from app_settings where key = 'test_pro_self_serve'), false) is not true then
    raise exception 'Тестова активація Pro вимкнена';
  end if;
  update profiles set pro_until = greatest(coalesce(pro_until, now()), now()) + interval '30 days', updated_at = now()
  where id = auth.uid() returning pro_until into res;
  return res;
end $$;

create or replace function public.admin_set_user(p_user uuid, p_pro_days integer, p_is_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  update profiles set
    pro_until = case
      when p_pro_days is null then pro_until
      when p_pro_days <= 0 then null
      else greatest(coalesce(pro_until, now()), now()) + make_interval(days => p_pro_days)
    end,
    is_admin = coalesce(p_is_admin, is_admin),
    updated_at = now()
  where id = p_user;
end $$;
revoke all on function public.activate_test_pro() from public;
revoke all on function public.admin_set_user(uuid, integer, boolean) from public;
grant execute on function public.activate_test_pro() to authenticated;
grant execute on function public.admin_set_user(uuid, integer, boolean) to authenticated;

-- ============ Хранилище ============
-- Фото загружают только вошедшие.
drop policy if exists "photos: upload" on storage.objects;
create policy "photos: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos');

-- Голос: приватный бакет. Пишет владелец профиля в папку <player_id>/, слушают Pro и сам владелец.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voices', 'voices', false, 5242880, array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'])
on conflict (id) do nothing;

drop policy if exists "voices: owner upload" on storage.objects;
create policy "voices: owner upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] in (select id::text from public.players where owner_id = auth.uid())
  );
drop policy if exists "voices: pro or owner read" on storage.objects;
create policy "voices: pro or owner read" on storage.objects for select to authenticated
  using (
    bucket_id = 'voices'
    and (public.is_pro() or (storage.foldername(name))[1] in (select id::text from public.players where owner_id = auth.uid()))
  );

create or replace function public.set_my_voice(p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  my_player uuid;
begin
  select id into my_player from players where owner_id = auth.uid();
  if my_player is null then raise exception 'Спочатку створіть свій профіль'; end if;
  if split_part(p_path, '/', 1) <> my_player::text then raise exception 'Невірний шлях'; end if;
  insert into player_pro (player_id, voice_path) values (my_player, p_path)
  on conflict (player_id) do update set voice_path = excluded.voice_path;
end $$;
revoke all on function public.set_my_voice(text) from public;
grant execute on function public.set_my_voice(text) to authenticated;
