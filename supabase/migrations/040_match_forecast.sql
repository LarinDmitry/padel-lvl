-- #13 «Прогноз матчу»: суперадмін у групі запускає /match, чат голосує кнопками, після таймера бот надсилає відео-постер.
-- Сторінки матчу на сайті немає: у базі лише матч, його таймер і голоси.
-- Відео рендерить GitHub Actions (poster.yml) і кладе в приватний бакет match-video лише на час відправки:
-- функція match-tick надсилає його в Telegram і одразу видаляє (у Telegram лишається своя копія).
--
-- Хід матчу (status):
--   open      — голосування йде (кнопки під постом);
--   rendering — таймер сплив, пост відредаговано «готуємо постер…», запущено рендер;
--   rendered  — відео в бакеті, чекає на відправку;
--   sending   — функція надсилає відео;
--   sent      — відео в чаті (finished_at — коли пост остаточно відредаговано);
--   failed    — постер не вийшов (finished_at null — ще треба відредагувати пост).

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  chat_id bigint not null,
  chat_title text,
  message_id bigint,                -- пост із кнопками
  created_by bigint not null,       -- Telegram id суперадміна
  theme text not null default 'led-vogon' check (theme in ('led-vogon', 'lazer')),
  event text not null,              -- заголовок постера
  nicks text[] not null check (array_length(nicks, 1) = 4),  -- a1, a2, b1, b2: нік без @, малими
  post_text text,                   -- HTML поста (щоб дописати «закрито»)
  caption text,                     -- HTML підпису до відео
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'rendering', 'rendered', 'sending', 'sent', 'failed')),
  attempts smallint not null default 0,
  dispatched_at timestamptz,        -- коли востаннє запускали рендер
  render_started_at timestamptz,    -- коли раннер узяв матч
  video_path text,
  error text,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  finished_at timestamptz
);
create index if not exists matches_status_idx on public.matches (status, ends_at);
alter table public.matches enable row level security;
revoke all on public.matches from anon, authenticated;
grant all on public.matches to service_role;

create table if not exists public.match_votes (
  match_id uuid not null references public.matches (id) on delete cascade,
  tg_user bigint not null,
  side text not null check (side in ('a', 'b')),
  voted_at timestamptz not null default now(),
  primary key (match_id, tg_user)
);
alter table public.match_votes enable row level security;
revoke all on public.match_votes from anon, authenticated;
grant all on public.match_votes to service_role;

-- Відео живе тут лише до відправки (секунди). Читає й пише тільки service role / secret key.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('match-video', 'match-video', false, 31457280, array['video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Гравці за ніками (без тестових): для поста й попередження суперадміну.
create or replace function public.match_lookup(p_nicks text[])
returns table (nick text, id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select n.nick, p.id, p.full_name
  from unnest(p_nicks) with ordinality n (nick, i)
  left join players p on p.telegram = lower(n.nick) and not p.is_test
  order by n.i
$$;
revoke all on function public.match_lookup(text[]) from public;
grant execute on function public.match_lookup(text[]) to service_role;

-- Голос кнопкою: один на Telegram-акаунт, змінити можна до кінця таймера.
-- 'new' | 'same' | 'changed' | 'closed'
create or replace function public.match_vote(p_match uuid, p_user bigint, p_side text)
returns text language plpgsql security definer set search_path = public as $$
declare
  m matches;
  prev text;
begin
  if p_side not in ('a', 'b') then return 'closed'; end if;
  select * into m from matches where id = p_match;
  if m.id is null or m.status <> 'open' or m.ends_at <= now() then return 'closed'; end if;
  select side into prev from match_votes where match_id = p_match and tg_user = p_user;
  if prev = p_side then return 'same'; end if;
  insert into match_votes (match_id, tg_user, side) values (p_match, p_user, p_side)
    on conflict (match_id, tg_user) do update set side = excluded.side, voted_at = now();
  return case when prev is null then 'new' else 'changed' end;
end $$;
revoke all on function public.match_vote(uuid, bigint, text) from public;
grant execute on function public.match_vote(uuid, bigint, text) to service_role;

-- Дані постера на цю мить (формат poster/README.md): правила «система → самооцінка → прочерк».
-- Гравця, якого не було в базі на старті, шукаємо ще раз — раптом зареєструвався.
create or replace function public.match_poster_data(p_match uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  m matches;
  players_json jsonb;
begin
  select * into m from matches where id = p_match;
  if m.id is null then return null; end if;
  select jsonb_agg(x.j order by x.i) into players_json
  from (
    select n.i,
      case when p.id is null then
        jsonb_build_object('surname', '@' || n.nick, 'first', '', 'inBase', false,
                           'level', null, 'levelSrc', null, 'skills', null, 'skillsSrc', null, 'cut', null)
      else
        jsonb_build_object(
          'surname', split_part(btrim(p.full_name), ' ', 1),
          'first', btrim(substr(btrim(p.full_name), length(split_part(btrim(p.full_name), ' ', 1)) + 1)),
          'inBase', true,
          'level', coalesce(round(v.lvl, 2), p.self_level),
          'levelSrc', case when v.lvl is not null then 'system' when p.self_level is not null then 'self' end,
          'skills', case
            when sv.n > 0 then jsonb_build_array(sv.attack, sv.defense, sv.technique, sv.tactics, sv.speed, sv.mental)
            when ss.player_id is not null then jsonb_build_array(ss.attack, ss.defense, ss.technique, ss.tactics, ss.speed, ss.mental)
          end,
          'skillsSrc', case when sv.n > 0 then 'others' when ss.player_id is not null then 'self' end,
          'cut', case when cu.cutout_url is not null and cu.cutout_photo_url is not distinct from p.photo_url then cu.cutout_url end
        )
      end as j
    from unnest(m.nicks) with ordinality n (nick, i)
    left join players p on p.telegram = n.nick and not p.is_test
    left join lateral (
      select sum(level * case when is_admin then 2 else 1 end)::numeric / nullif(sum(case when is_admin then 2 else 1 end), 0) as lvl
      from votes where player_id = p.id
    ) v on true
    left join lateral (
      select count(*) as n,
             round(avg(attack), 1) as attack, round(avg(defense), 1) as defense, round(avg(technique), 1) as technique,
             round(avg(tactics), 1) as tactics, round(avg(speed), 1) as speed, round(avg(mental), 1) as mental
      from skill_votes where player_id = p.id
    ) sv on true
    left join player_self_skills ss on ss.player_id = p.id
    left join player_cutouts cu on cu.player_id = p.id
  ) x;

  return jsonb_build_object(
    'event', m.event,
    'asOf', 'Дані Padel LVL на ' || to_char(now() at time zone 'Europe/Kyiv', 'DD.MM, HH24:MI'),
    'votes', jsonb_build_object(
      'a', (select count(*) from match_votes where match_id = m.id and side = 'a'),
      'b', (select count(*) from match_votes where match_id = m.id and side = 'b')),
    'a', jsonb_build_array(players_json -> 0, players_json -> 1),
    'b', jsonb_build_array(players_json -> 2, players_json -> 3)
  );
end $$;
revoke all on function public.match_poster_data(uuid) from public;
grant execute on function public.match_poster_data(uuid) to service_role;

-- Таймер сплив: закрити голосування (функція match-tick редагує пост і запускає рендер).
create or replace function public.match_close_take()
returns table (id uuid, chat_id bigint, message_id bigint, post_text text)
language sql security definer set search_path = public as $$
  update matches m set status = 'rendering', closed_at = now()
  where m.status = 'open' and m.ends_at <= now()
  returning m.id, m.chat_id, m.message_id, m.post_text
$$;
revoke all on function public.match_close_take() from public;
grant execute on function public.match_close_take() to service_role;

-- Чи треба запускати рендер (workflow poster.yml): є матч, який чекає, а запуск не робили останні 6 хвилин.
-- Раннер, що завис, — через 10 хвилин матч можна брати знову (до 3 спроб).
create or replace function public.match_dispatch_take()
returns boolean language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update matches set dispatched_at = now()
  where status = 'rendering' and attempts < 3
    and (dispatched_at is null or dispatched_at < now() - interval '6 minutes')
    and (render_started_at is null or render_started_at < now() - interval '10 minutes');
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.match_dispatch_take() from public;
grant execute on function public.match_dispatch_take() to service_role;

-- Черга для раннера (poster.yml, ключ github_cutout): матч і дані постера на цю мить.
create or replace function public.match_render_queue(p_limit integer default 5)
returns table (id uuid, theme text, data jsonb)
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    update matches m set render_started_at = now(), attempts = m.attempts + 1
    where m.id in (
      select x.id from matches x
      where x.status = 'rendering' and x.attempts < 3
        and (x.render_started_at is null or x.render_started_at < now() - interval '10 minutes')
      order by x.closed_at limit p_limit for update skip locked)
    returning m.id, m.theme
  loop
    id := r.id; theme := r.theme; data := public.match_poster_data(r.id);
    return next;
  end loop;
end $$;
revoke all on function public.match_render_queue(integer) from public;
grant execute on function public.match_render_queue(integer) to service_role;

-- Раннер закінчив: p_path — файл у match-video (або null, якщо рендер не вдався). Одразу будимо match-tick.
create or replace function public.match_rendered(p_match uuid, p_path text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_path is not null then
    update matches set status = 'rendered', video_path = p_path, error = null where id = p_match and status = 'rendering';
  else
    update matches set status = case when attempts >= 3 then 'failed' else 'rendering' end,
                       render_started_at = null, dispatched_at = null, error = left(p_error, 500)
      where id = p_match and status = 'rendering';
  end if;
  perform public.match_kick();
end $$;
revoke all on function public.match_rendered(uuid, text, text) from public;
grant execute on function public.match_rendered(uuid, text, text) to service_role;

-- Відео готове: функція надсилає його в чат.
create or replace function public.match_send_take()
returns table (id uuid, chat_id bigint, message_id bigint, video_path text, caption text, post_text text)
language sql security definer set search_path = public as $$
  update matches m set status = 'sending'
  where m.status = 'rendered'
  returning m.id, m.chat_id, m.message_id, m.video_path, m.caption, m.post_text
$$;
revoke all on function public.match_send_take() from public;
grant execute on function public.match_send_take() to service_role;

-- Постер не вийшов (3 спроби або 30 хвилин без результату): функція редагує пост.
create or replace function public.match_fail_take()
returns table (id uuid, chat_id bigint, message_id bigint, created_by bigint, post_text text, video_path text)
language sql security definer set search_path = public as $$
  update matches m set status = 'failed', finished_at = now(), error = coalesce(m.error, 'timeout')
  where (m.status = 'failed' and m.finished_at is null)
     or (m.status in ('rendering', 'rendered', 'sending') and m.closed_at < now() - interval '30 minutes')
  returning m.id, m.chat_id, m.message_id, m.created_by, m.post_text, m.video_path
$$;
revoke all on function public.match_fail_take() from public;
grant execute on function public.match_fail_take() to service_role;

create or replace function public.match_finish(p_match uuid, p_ok boolean, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update matches set status = case when p_ok then 'sent' else 'failed' end,
                     finished_at = case when p_ok then now() end,
                     video_path = null, error = case when p_ok then null else left(p_error, 500) end
  where id = p_match
$$;
revoke all on function public.match_finish(uuid, boolean, text) from public;
grant execute on function public.match_finish(uuid, boolean, text) to service_role;

-- pg_cron щохвилини: будимо match-tick лише коли є що робити.
create or replace function public.match_kick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from matches
    where (status = 'open' and ends_at <= now())
       or status = 'rendered'
       or (status = 'failed' and finished_at is null)
       or (status in ('rendering', 'rendered', 'sending') and closed_at < now() - interval '30 minutes')
       or (status = 'rendering' and attempts < 3
           and (dispatched_at is null or dispatched_at < now() - interval '6 minutes')
           and (render_started_at is null or render_started_at < now() - interval '10 minutes'))
  ) then
    return;
  end if;
  perform net.http_post(
    url := 'https://ukqflzakelwvxioghlsg.supabase.co/functions/v1/match-tick',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function public.match_kick() from public;

select cron.unschedule('match-tick') where exists (select 1 from cron.job where jobname = 'match-tick');
select cron.schedule('match-tick', '* * * * *', 'select public.match_kick()');

select 'ok' as migration_040;
