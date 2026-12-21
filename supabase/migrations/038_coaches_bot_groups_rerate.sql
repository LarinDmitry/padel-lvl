-- 038. Три задачі разом:
--   #12 — тренери й довідник клубів (плашка «T» біля імені, клуб у профілі тренера; веде лише суперадмін);
--   #10 — бот у групових чатах: /lvl, /check, пошук гравця у вбудованому режимі (журнал команд, ліміт на чат);
--   #11 — переоцінка: бот раз на тиждень пропонує оновити оцінки, яким понад 90 днів.

-- ================= #12 Клуби й тренери =================
-- Довідник клубів (Україна). Початковий список — з PADO (pado.app), звірений з мапою «KYIV PADEL MAP» і Padel Scout.
create table if not exists public.clubs (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  city text not null check (char_length(btrim(city)) between 2 and 60),
  region text references public.regions (name) on update cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists clubs_name_city_uq on public.clubs (lower(name), lower(city));
alter table public.clubs enable row level security;
drop policy if exists "clubs: read" on public.clubs;
create policy "clubs: read" on public.clubs for select using (true);
revoke all on public.clubs from anon, authenticated;
grant select on public.clubs to anon, authenticated;
grant all on public.clubs to service_role;

-- Тренер ↔ клуб. Тренер — гравець з бази, у якого є хоч один клуб. Плашку видає лише суперадмін.
create table if not exists public.coach_clubs (
  player_id uuid not null references public.players (id) on delete cascade,
  club_id bigint not null references public.clubs (id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  primary key (player_id, club_id)
);
create index if not exists coach_clubs_club_idx on public.coach_clubs (club_id);
alter table public.coach_clubs enable row level security;
drop policy if exists "coach clubs: read" on public.coach_clubs;
create policy "coach clubs: read" on public.coach_clubs for select using (true);
revoke all on public.coach_clubs from anon, authenticated;
grant select (player_id, club_id) on public.coach_clubs to anon, authenticated;
grant all on public.coach_clubs to service_role;

-- Значки гравця: + тренер. Тренер прив'язаний до профілю гравця, тому плашка видна й до першого входу.
create or replace view public.player_badges as
select p.id as player_id,
       coalesce(pr.is_admin, false) as is_admin,
       coalesce(pr.pro_until > now(), false) as is_pro,
       exists (select 1 from public.coach_clubs c where c.player_id = p.id) as is_coach
from public.players p
left join public.profiles pr on pr.id = p.owner_id
where coalesce(pr.is_admin, false) or coalesce(pr.pro_until > now(), false)
   or exists (select 1 from public.coach_clubs c where c.player_id = p.id);
grant select on public.player_badges to anon, authenticated;
grant all on public.player_badges to service_role;

create or replace function public.superadmin_add_club(p_name text, p_city text, p_region text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  nid bigint;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть назву клубу'; end if;
  if char_length(btrim(coalesce(p_city, ''))) < 2 then raise exception 'Вкажіть місто'; end if;
  if exists (select 1 from clubs where lower(name) = lower(btrim(p_name)) and lower(city) = lower(btrim(p_city))) then
    raise exception 'Такий клуб у цьому місті вже є';
  end if;
  insert into clubs (name, city, region) values (btrim(p_name), btrim(p_city), nullif(btrim(coalesce(p_region, '')), ''))
  returning id into nid;
  return nid;
end $$;

create or replace function public.superadmin_update_club(p_id bigint, p_name text, p_city text, p_region text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть назву клубу'; end if;
  if char_length(btrim(coalesce(p_city, ''))) < 2 then raise exception 'Вкажіть місто'; end if;
  update clubs set name = btrim(p_name), city = btrim(p_city), region = nullif(btrim(coalesce(p_region, '')), '') where id = p_id;
exception when unique_violation then
  raise exception 'Такий клуб у цьому місті вже є';
end $$;

create or replace function public.superadmin_delete_club(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from clubs where id = p_id; -- прив'язки тренерів видаляються каскадом
end $$;

-- Додати тренера до клубу за Telegram-ніком гравця (гравець має бути в базі).
create or replace function public.superadmin_add_coach(p_club bigint, p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(btrim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
  pid uuid;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if not exists (select 1 from clubs where id = p_club) then raise exception 'Клуб не знайдено'; end if;
  select id into pid from players where telegram = tg and not is_test;
  if pid is null then raise exception 'Гравця @% немає в базі — спершу додайте його', tg; end if;
  insert into coach_clubs (player_id, club_id, created_by) values (pid, p_club, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.superadmin_remove_coach(p_club bigint, p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from coach_clubs where club_id = p_club and player_id = p_player;
end $$;

revoke all on function public.superadmin_add_club(text, text, text) from public;
revoke all on function public.superadmin_update_club(bigint, text, text, text) from public;
revoke all on function public.superadmin_delete_club(bigint) from public;
revoke all on function public.superadmin_add_coach(bigint, text) from public;
revoke all on function public.superadmin_remove_coach(bigint, uuid) from public;
grant execute on function public.superadmin_add_club(text, text, text) to authenticated;
grant execute on function public.superadmin_update_club(bigint, text, text, text) to authenticated;
grant execute on function public.superadmin_delete_club(bigint) to authenticated;
grant execute on function public.superadmin_add_coach(bigint, text) to authenticated;
grant execute on function public.superadmin_remove_coach(bigint, uuid) to authenticated;

insert into public.clubs (name, city, region) values
  -- Київ і область
  ('A7 Padel', 'Київ', 'Київська область'),
  ('ALL IN', 'Київ', 'Київська область'),
  ('CLUB22', 'Київ', 'Київська область'),
  ('Dream Padel by Rejo', 'Київ', 'Київська область'),
  ('Elit Courts', 'Київ', 'Київська область'),
  ('Grand Prix Evolution', 'Київ', 'Київська область'),
  ('iGym Sport', 'Київ', 'Київська область'),
  ('Midgard Sports Academy', 'Київ', 'Київська область'),
  ('Misto Sportu', 'Київ', 'Київська область'),
  ('P12 Padel Club', 'Київ', 'Київська область'),
  ('Padel Park Kyiv', 'Київ', 'Київська область'),
  ('PadelBaza Kyiv', 'Київ', 'Київська область'),
  ('PADELSVIT', 'Київ', 'Київська область'),
  ('Power Padel', 'Київ', 'Київська область'),
  ('Racket Sports Park Kyoto', 'Київ', 'Київська область'),
  ('Racket Sports Park Nyvky', 'Київ', 'Київська область'),
  ('Rejo VDNG', 'Київ', 'Київська область'),
  ('Respublika (ЖК, для мешканців)', 'Київ', 'Київська область'),
  ('River Padel by Rejo', 'Київ', 'Київська область'),
  ('RSP Poznyaky', 'Київ', 'Київська область'),
  ('SportLife Троєщина', 'Київ', 'Київська область'),
  ('STREET ARENA', 'Київ', 'Київська область'),
  ('SVITO Padel Club', 'Київ', 'Київська область'),
  ('Tennis Park 2.0', 'Київ', 'Київська область'),
  ('UNIT.Padel', 'Київ', 'Київська область'),
  ('UTA Padel & Tennis', 'Київ', 'Київська область'),
  ('Файна Таун (ЖК, для мешканців)', 'Київ', 'Київська область'),
  ('Padel One Bucha', 'Буча', 'Київська область'),
  ('Vorzel Padel Club', 'Ворзель', 'Київська область'),
  ('Riviera Zoloche Resort & Spa', 'Вишеньки', 'Київська область'),
  ('Hill Residence', 'Кременище', 'Київська область'),
  ('Kolos Padel Kovalivka', 'Ковалівка', 'Київська область'),
  ('PadelBaza Kriukivshchyna', 'Крюківщина', 'Київська область'),
  ('SHELEST', 'Лебедівка', 'Київська область'),
  ('Lisnyky Padel Club', 'Лісники', 'Київська область'),
  ('Seven Lakes', 'Нижні Сади', 'Київська область'),
  ('Morewell', 'Толокунь', 'Київська область'),
  -- Одеса
  ('Beat Padel Club', 'Одеса', 'Одеська область'),
  ('Beat Padel Club Fontan', 'Одеса', 'Одеська область'),
  ('Dynamica Odesa', 'Одеса', 'Одеська область'),
  ('JustPadel', 'Одеса', 'Одеська область'),
  ('Padel Point', 'Одеса', 'Одеська область'),
  ('Under Air Padel Club', 'Одеса', 'Одеська область'),
  ('Yellow Padel Club', 'Одеса', 'Одеська область'),
  -- Львів
  ('Green Padel House', 'Львів', 'Львівська область'),
  ('LEV Padel Club', 'Львів', 'Львівська область'),
  ('Lviv Racket Sport Park', 'Львів', 'Львівська область'),
  -- Чернівці
  ('Padel Park Club', 'Чернівці', 'Чернівецька область'),
  ('Padelbaza Chernivtsi', 'Чернівці', 'Чернівецька область'),
  ('Tennis Hub', 'Чернівці', 'Чернівецька область'),
  ('Wellten', 'Чернівці', 'Чернівецька область'),
  -- Дніпро
  ('Barto Padel Space', 'Дніпро', 'Дніпропетровська область'),
  ('R.Court Padel Club', 'Самар', 'Дніпропетровська область'),
  ('SunRay Padel Court', 'Підгородне', 'Дніпропетровська область'),
  ('Ribolove', 'Кривий Ріг', 'Дніпропетровська область'),
  ('SF Spa&Padel', 'Кривий Ріг', 'Дніпропетровська область'),
  -- Захід і центр
  ('Padel Club UZH', 'Ужгород', 'Закарпатська область'),
  ('SMASH racket centre', 'Ужгород', 'Закарпатська область'),
  ('Apartel Kosyno Family Resort', 'Берегове', 'Закарпатська область'),
  ('Arkan Arena', 'Івано-Франківськ', 'Івано-Франківська область'),
  ('Padel Club Karpaty', 'Івано-Франківськ', 'Івано-Франківська область'),
  ('X Padel Club', 'Хмельницький', 'Хмельницька область'),
  ('Atmosfera', 'Житомир', 'Житомирська область'),
  ('Aivengo Hotel & Restaurant', 'Рівне', 'Рівненська область'),
  ('Hotel Sofia Rivne', 'Рівне', 'Рівненська область'),
  ('Makis Hotel & Restaurant', 'Луцьк', 'Волинська область'),
  ('R1', 'Вінниця', 'Вінницька область'),
  ('Tennis Hall', 'Вінниця', 'Вінницька область'),
  ('Sett Hall Padel', 'Черкаси', 'Черкаська область'),
  -- Схід і південь
  ('Padel Court Sumy', 'Суми', 'Сумська область'),
  ('Tennis Park 3.0', 'Суми', 'Сумська область'),
  ('Padel Kharkiv', 'Харків', 'Харківська область'),
  ('Тенісний клуб «СКІТЕНС»', 'Полтава', 'Полтавська область'),
  ('Verholy Relax Park', 'Полтава', 'Полтавська область'),
  ('Kozak Padel', 'Запоріжжя', 'Запорізька область')
on conflict do nothing;

-- ================= #10 Бот у групових чатах =================
-- Чати, куди додали бота (для аналітики: скільки чатів підключили).
create table if not exists public.bot_chats (
  chat_id bigint primary key,
  type text not null,
  title text,
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.bot_chats enable row level security;
revoke all on public.bot_chats from anon, authenticated;
grant all on public.bot_chats to service_role;

-- Журнал команд бота (і подій переоцінки #11). Зберігаємо 60 днів. Без текстів повідомлень і без імен.
create table if not exists public.bot_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  chat_id bigint,
  chat_type text, -- private | group | supergroup | inline
  cmd text not null, -- lvl | check | inline | rerate_prompt | rerate_keep | rerate_skip | limit
  found integer
);
create index if not exists bot_log_chat_idx on public.bot_log (chat_id, at);
create index if not exists bot_log_at_idx on public.bot_log (at);
alter table public.bot_log enable row level security;
revoke all on public.bot_log from anon, authenticated;
grant all on public.bot_log to service_role;

-- Чи можна ще відповідати в цьому чаті: не більше p_max команд за годину.
create or replace function public.bot_allowed(p_chat bigint, p_max integer default 20)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.02 then delete from bot_log where at < now() - interval '60 days'; end if;
  return (select count(*) from bot_log where chat_id = p_chat and cmd in ('lvl', 'check') and at > now() - interval '1 hour') < p_max;
end $$;
revoke all on function public.bot_allowed(bigint, integer) from public;
grant execute on function public.bot_allowed(bigint, integer) to service_role;

-- Гравці для бота: лише те, що бачить гість на сайті (рівень системи, кількість оцінок, самооцінка, область, тренер).
create or replace function public.bot_players()
returns table (id uuid, full_name text, telegram text, city text, self_level smallint, n_votes integer, level numeric, clubs text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.telegram, p.city, p.self_level,
         coalesce(v.n, 0)::int,
         v.lvl,
         (select string_agg(c.name, ', ' order by c.name) from coach_clubs cc join clubs c on c.id = cc.club_id where cc.player_id = p.id)
  from players p
  left join (
    select player_id, count(*) n,
           sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end) lvl
    from votes group by player_id
  ) v on v.player_id = p.id
  where not p.is_test
$$;
revoke all on function public.bot_players() from public;
grant execute on function public.bot_players() to service_role;

-- Аналітика бота для суперадміна.
create or replace function public.bot_stats(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 60));
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return jsonb_build_object(
    'groups_active', (select count(*) from bot_chats where type in ('group', 'supergroup') and removed_at is null),
    'groups_total', (select count(*) from bot_chats where type in ('group', 'supergroup')),
    'commands', (select coalesce(jsonb_agg(jsonb_build_object('cmd', cmd, 'chat', chat_type, 'n', n, 'found', f) order by n desc), '[]'::jsonb)
                 from (select cmd, chat_type, count(*) n, count(*) filter (where found > 0) f
                       from bot_log where at >= since group by 1, 2) x),
    'chats', (select coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'added_at', c.added_at, 'removed', c.removed_at is not null,
                                                           'commands', (select count(*) from bot_log l where l.chat_id = c.chat_id and l.at >= since))
                                        order by c.added_at desc), '[]'::jsonb)
              from bot_chats c where c.type in ('group', 'supergroup'))
  );
end $$;
revoke all on function public.bot_stats(integer) from public, anon;
grant execute on function public.bot_stats(integer) to authenticated;

-- ================= #11 Переоцінка =================
-- «Без змін» не змінює оцінку, лише ставить дату підтвердження.
alter table public.votes add column if not exists checked_at timestamptz;
alter table public.skill_votes add column if not exists checked_at timestamptz;

-- «Давно не грали» — більше не нагадувати про цього гравця.
create table if not exists public.rerate_skip (
  voter_id uuid not null references auth.users (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (voter_id, player_id)
);
alter table public.rerate_skip enable row level security;
revoke all on public.rerate_skip from anon, authenticated;
grant all on public.rerate_skip to service_role;

alter table public.notify_prefs add column if not exists rerate boolean not null default true; -- перемикач на сайті
alter table public.notify_prefs add column if not exists rerate_at timestamptz;                -- коли надіслали останнє нагадування

-- Кого запропонувати переоцінити: ваші оцінки (рівень або навички), яких ви не змінювали й не підтверджували понад 90 днів.
-- Спершу найдавніші, до 5 гравців.
create or replace function public.rerate_candidates(p_user uuid, p_limit integer default 5)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.player_id, 'name', x.full_name, 'level', x.level) order by x.last), '[]'::jsonb)
  from (
    select t.player_id, p.full_name, max(t.at) last, max(t.level) level
    from (
      select player_id, greatest(updated_at, coalesce(checked_at, updated_at)) at, level::int level from votes where voter_id = p_user
      union all
      select player_id, greatest(updated_at, coalesce(checked_at, updated_at)), null from skill_votes where voter_id = p_user
    ) t
    join players p on p.id = t.player_id and not p.is_test and p.owner_id is distinct from p_user
    where not exists (select 1 from rerate_skip s where s.voter_id = p_user and s.player_id = t.player_id)
    group by t.player_id, p.full_name
    having max(t.at) < now() - interval '90 days'
    order by max(t.at)
    limit p_limit
  ) x
$$;
revoke all on function public.rerate_candidates(uuid, integer) from public;

-- Кому вже можна надіслати нагадування: не частіше разу на тиждень, ≤ 1 повідомлення на годину, не вимкнено.
create or replace function public.rerate_due_users(p_limit integer default 50)
returns table (user_id uuid, telegram_id bigint)
language sql stable security definer set search_path = public as $$
  select pr.id, pr.telegram_id
  from profiles pr
  left join notify_prefs n on n.user_id = pr.id
  where not pr.is_test and pr.telegram_id is not null
    and not coalesce(n.stopped, false) and not coalesce(n.blocked, false) and coalesce(n.rerate, true)
    and (n.rerate_at is null or n.rerate_at < now() - interval '7 days')
    and (n.last_sent_at is null or n.last_sent_at < now() - interval '1 hour')
    and exists (
      select 1 from (
        select v.player_id from votes v where v.voter_id = pr.id
          and greatest(v.updated_at, coalesce(v.checked_at, v.updated_at)) < now() - interval '90 days'
        union
        select s.player_id from skill_votes s where s.voter_id = pr.id
          and greatest(s.updated_at, coalesce(s.checked_at, s.updated_at)) < now() - interval '90 days'
      ) old
      where not exists (select 1 from rerate_skip k where k.voter_id = pr.id and k.player_id = old.player_id)
    )
  limit p_limit
$$;
revoke all on function public.rerate_due_users(integer) from public;

-- Узяти на відправку (для notify-send): позначаємо «надіслано» одразу, щоб два виклики не надіслали двічі.
create or replace function public.rerate_take(p_limit integer default 30)
returns table (user_id uuid, telegram_id bigint, players jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  r record;
  pl jsonb;
begin
  if not public.notify_daytime() then return; end if;
  for r in select * from public.rerate_due_users(p_limit) loop
    pl := public.rerate_candidates(r.user_id, 5);
    if jsonb_array_length(pl) = 0 then
      -- лишилися тільки тестові гравці чи власний профіль — не перевіряємо цього користувача тиждень
      insert into notify_prefs (user_id, rerate_at) values (r.user_id, now())
        on conflict (user_id) do update set rerate_at = now();
      continue;
    end if;
    insert into notify_prefs (user_id, rerate_at, last_sent_at) values (r.user_id, now(), now())
      on conflict (user_id) do update set rerate_at = now(), last_sent_at = now();
    user_id := r.user_id;
    telegram_id := r.telegram_id;
    players := pl;
    return next;
  end loop;
end $$;
revoke all on function public.rerate_take(integer) from public;
grant execute on function public.rerate_take(integer) to service_role;

-- Результат відправки: 'ok' | 'blocked' | 'retry' (спробувати знову за годину).
create or replace function public.rerate_done(p_user uuid, p_result text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_result = 'blocked' then
    update notify_prefs set blocked = true, updated_at = now() where user_id = p_user;
  elsif p_result = 'retry' then
    update notify_prefs set rerate_at = null where user_id = p_user;
  end if;
end $$;
revoke all on function public.rerate_done(uuid, text) from public;
grant execute on function public.rerate_done(uuid, text) to service_role;

-- Кнопки під повідомленням: 'keep' — «Без змін», 'skip' — «Давно не грали». Повертає ім'я гравця або null.
create or replace function public.rerate_action(p_telegram_id bigint, p_player uuid, p_action text)
returns text language plpgsql security definer set search_path = public as $$
declare
  u uuid;
  nm text;
begin
  select id into u from profiles where telegram_id = p_telegram_id;
  select full_name into nm from players where id = p_player;
  if u is null or nm is null then return null; end if;
  if p_action = 'keep' then
    update votes set checked_at = now() where voter_id = u and player_id = p_player;
    update skill_votes set checked_at = now() where voter_id = u and player_id = p_player;
  elsif p_action = 'skip' then
    insert into rerate_skip (voter_id, player_id) values (u, p_player) on conflict do nothing;
  else
    return null;
  end if;
  return nm;
end $$;
revoke all on function public.rerate_action(bigint, uuid, text) from public;
grant execute on function public.rerate_action(bigint, uuid, text) to service_role;

-- Налаштування сповіщень на сайті: + перемикач «Переоцінка».
create or replace function public.get_notify_prefs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pr notify_prefs;
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  select * into pr from notify_prefs where user_id = auth.uid();
  return jsonb_build_object(
    'votes', coalesce(pr.votes, true),
    'card', coalesce(pr.card, true),
    'level', coalesce(pr.level, true),
    'rerate', coalesce(pr.rerate, true),
    'stopped', coalesce(pr.stopped, false),
    'blocked', coalesce(pr.blocked, false),
    'last_sent_at', pr.last_sent_at
  );
end $$;
revoke all on function public.get_notify_prefs() from public;
grant execute on function public.get_notify_prefs() to authenticated;

create or replace function public.set_notify_rerate(p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  insert into notify_prefs (user_id, rerate) values (auth.uid(), coalesce(p_on, true))
  on conflict (user_id) do update set rerate = excluded.rerate, updated_at = now();
end $$;
revoke all on function public.set_notify_rerate(boolean) from public;
grant execute on function public.set_notify_rerate(boolean) to authenticated;

-- Розклад: notify-send кличемо й тоді, коли комусь пора нагадати про переоцінку.
create or replace function public.notify_kick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.notify_daytime() then return; end if;
  if not exists (
    select 1 from notify_queue q left join notify_prefs pr on pr.user_id = q.user_id
    where q.sent_at is null and q.claimed_at is null
      and not coalesce(pr.stopped, false) and not coalesce(pr.blocked, false)
      and (pr.last_sent_at is null or pr.last_sent_at < now() - interval '1 hour')
  ) and not exists (select 1 from public.rerate_due_users(1)) then
    return;
  end if;
  perform net.http_post(
    url := 'https://ukqflzakelwvxioghlsg.supabase.co/functions/v1/notify-send',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 30000
  );
end $$;
revoke all on function public.notify_kick() from public;

select 'ok' as migration_038, (select count(*) from public.clubs) as clubs;
