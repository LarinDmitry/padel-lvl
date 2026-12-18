-- Аналитика (свои события без cookie), лимиты частоты действий и мониторинг для отчёта в Telegram.

-- ============ Лимиты частоты ============
-- Не больше N действий в минуту с одного аккаунта: оценка уровня, оценка навыков, отзыв.
-- Администраторы не ограничены (модерация). Вызовы без auth.uid() (сервис, SQL editor) не ограничены.
create table if not exists public.rate_hits (
  user_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_idx on public.rate_hits (user_id, action, at);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from anon, authenticated;

create or replace function public.rate_limit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  act text := tg_argv[0];
  lim integer := tg_argv[1]::int;
  n integer;
begin
  if uid is null or public.is_admin() or public.is_superadmin() then return new; end if;
  select count(*) into n from rate_hits where user_id = uid and action = act and at > now() - interval '1 minute';
  if n >= lim then
    raise exception 'Забагато дій за хвилину. Зачекайте трохи й спробуйте знову.';
  end if;
  insert into rate_hits (user_id, action) values (uid, act);
  return new;
end $$;

drop trigger if exists rate_limit_votes on public.votes;
create trigger rate_limit_votes before insert or update on public.votes
  for each row execute function public.rate_limit_guard('vote', '10');
drop trigger if exists rate_limit_skills on public.skill_votes;
create trigger rate_limit_skills before insert or update on public.skill_votes
  for each row execute function public.rate_limit_guard('skill', '10');
drop trigger if exists rate_limit_comments on public.player_comments;
create trigger rate_limit_comments before insert or update on public.player_comments
  for each row execute function public.rate_limit_guard('comment', '10');

-- ============ События ============
-- sid — случайный id браузера из localStorage (не cookie, не связан с личностью). role вычисляется на сервере.
create table if not exists public.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  sid text not null,
  user_id uuid references auth.users (id) on delete set null,
  role text not null check (role in ('guest', 'free', 'pro', 'admin', 'super', 'test')),
  name text not null,
  path text,
  props jsonb
);
create index if not exists events_at_idx on public.events (at);
create index if not exists events_sid_idx on public.events (sid, at);
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;

create or replace function public.track(p_sid text, p_name text, p_path text default null, p_props jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r text;
begin
  -- мусор молча отбрасываем: клиенту отвечать нечего
  if p_sid is null or p_sid !~ '^[A-Za-z0-9_-]{8,40}$' then return; end if;
  if p_name is null or p_name !~ '^[a-z][a-z_]{1,39}$' then return; end if;
  if p_path is not null and char_length(p_path) > 200 then p_path := left(p_path, 200); end if;
  if p_props is not null and (jsonb_typeof(p_props) <> 'object' or char_length(p_props::text) > 1000) then p_props := null; end if;
  -- не больше 60 событий в минуту с одного браузера и 3000 в минуту всего (защита от флуда)
  if (select count(*) from events where sid = p_sid and at > now() - interval '1 minute') >= 60 then return; end if;
  if (select count(*) from events where at > now() - interval '1 minute') >= 3000 then return; end if;
  if uid is null then
    r := 'guest';
  else
    select case when p.telegram like 'qa\_%' then 'test'
                when p.is_superadmin then 'super'
                when p.is_admin then 'admin'
                when coalesce(p.pro_until > now(), false) then 'pro'
                else 'free' end
      into r from profiles p where p.id = uid;
    r := coalesce(r, 'free');
  end if;
  insert into events (sid, user_id, role, name, path, props) values (p_sid, uid, r, p_name, p_path, p_props);
end $$;
revoke all on function public.track(text, text, text, jsonb) from public;
grant execute on function public.track(text, text, text, jsonb) to anon, authenticated;

-- Дневные сводки: сырые события храним 60 дней, сводки по дням (несколько строк в день) — всегда.
create table if not exists public.events_daily (
  day date not null,
  name text not null, -- '*' = все события (для уникальных посетителей за день)
  role text not null,
  events integer not null,
  sessions integer not null,
  users integer not null,
  primary key (day, name, role)
);
alter table public.events_daily enable row level security;
revoke all on public.events_daily from anon, authenticated;

-- ============ Снимки нагрузки ============
-- Каждый час: сколько SQL-запросов выполнили роли API (anon, authenticated) по данным pg_stat_statements.
create table if not exists public.load_snapshots (
  at timestamptz primary key default now(),
  api_calls bigint not null,
  db_bytes bigint not null
);
alter table public.load_snapshots enable row level security;
revoke all on public.load_snapshots from anon, authenticated;

create table if not exists public.monitor_alerts (
  key text primary key,
  at timestamptz not null
);
alter table public.monitor_alerts enable row level security;
revoke all on public.monitor_alerts from anon, authenticated;

create or replace function public.analytics_hourly() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into load_snapshots (at, api_calls, db_bytes)
  select date_trunc('hour', now()),
         coalesce((select sum(calls) from extensions.pg_stat_statements
                   where userid in ('anon'::regrole, 'authenticated'::regrole)), 0),
         pg_database_size(current_database())
  on conflict (at) do nothing;

  -- сводки за последние 3 дня (по киевскому времени), сегодняшний день тоже — перезапишется
  insert into events_daily (day, name, role, events, sessions, users)
  select d, n, role, count(*), count(distinct sid), count(distinct user_id)
  from (
    select (at at time zone 'Europe/Kyiv')::date d, name n, role, sid, user_id from events
    where at > now() - interval '3 days'
    union all
    select (at at time zone 'Europe/Kyiv')::date, '*', role, sid, user_id from events
    where at > now() - interval '3 days'
  ) e
  group by d, n, role
  on conflict (day, name, role) do update
    set events = excluded.events, sessions = excluded.sessions, users = excluded.users;

  delete from events where at < now() - interval '60 days';
  delete from rate_hits where at < now() - interval '1 hour';
  delete from load_snapshots where at < now() - interval '120 days';
end $$;
revoke all on function public.analytics_hourly() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'analytics-hourly';
select cron.schedule('analytics-hourly', '0 * * * *', 'select public.analytics_hourly()');

-- Запросов API между двумя моментами по снимкам (счётчик pg_stat_statements может сброситься — тогда берём значение как есть).
create or replace function public.api_calls_between(p_from timestamptz, p_to timestamptz) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when d < 0 then api_calls else d end), 0)::bigint
  from (
    select api_calls, api_calls - lag(api_calls) over (order by at) d, at
    from load_snapshots where at >= p_from - interval '1 hour' and at <= p_to
  ) s
  where d is not null and at > p_from
$$;
revoke all on function public.api_calls_between(timestamptz, timestamptz) from public, anon, authenticated;

-- ============ Отчёт для Telegram ============
-- p_daily = true: полный отчёт за сутки. false: только предупреждения (пусто, если всё спокойно).
create or replace function public.monitor_report(p_daily boolean) returns text
language plpgsql security definer set search_path = public as $$
declare
  now_h timestamptz := date_trunc('hour', now());
  req_day bigint := public.api_calls_between(now_h - interval '24 hours', now_h);
  req_hour bigint := public.api_calls_between(now_h - interval '1 hour', now_h);
  req_base_hour numeric;
  ev_day bigint;
  ev_hour bigint;
  ev_base_hour numeric;
  visitors bigint;
  users_active bigint;
  new_users bigint;
  new_users_hour bigint;
  votes bigint;
  skills bigint;
  comments bigint;
  new_players bigint;
  paid bigint;
  db_bytes bigint := pg_database_size(current_database());
  alerts text[] := '{}';
  msg text;
begin
  -- база: среднее за час по предыдущим 7 суткам
  req_base_hour := public.api_calls_between(now_h - interval '8 days', now_h - interval '1 day') / 168.0;
  select count(*) filter (where at > now() - interval '24 hours'),
         count(*) filter (where at > now_h - interval '1 hour' and at <= now_h),
         count(distinct sid) filter (where at > now() - interval '24 hours'),
         count(distinct user_id) filter (where at > now() - interval '24 hours')
    into ev_day, ev_hour, visitors, users_active
    from events where at > now() - interval '25 hours' and role not in ('super', 'test');
  select count(*) / 168.0 into ev_base_hour from events
    where at > now_h - interval '8 days' and at <= now_h - interval '1 day' and role not in ('super', 'test');
  select count(*) filter (where u.created_at > now() - interval '24 hours'),
         count(*) filter (where u.created_at > now_h - interval '1 hour')
    into new_users, new_users_hour
    from auth.users u where u.created_at > now() - interval '25 hours' and coalesce(u.email, '') not like 'qa\_%';
  select count(*) into votes from vote_events e join profiles p on p.id = e.voter_id
    where e.at > now() - interval '24 hours' and not p.telegram like 'qa\_%';
  select count(*) into skills from skill_votes s join profiles p on p.id = s.voter_id
    where s.updated_at > now() - interval '24 hours' and not p.telegram like 'qa\_%';
  select count(*) into comments from player_comments c join profiles p on p.id = c.author_id
    where c.updated_at > now() - interval '24 hours' and not p.telegram like 'qa\_%';
  select count(*) into new_players from players where created_at > now() - interval '24 hours' and not is_test;
  select count(*) into paid from payments where created_at > now() - interval '24 hours' and status = 'paid';

  -- предупреждения: всплеск за последний час в 10 раз выше обычного (и выше порога), рост базы к лимиту Free (500 МБ)
  if req_hour > greatest(2000, req_base_hour * 10) then
    alerts := alerts || format('Запитів API за годину: %s (зазвичай ~%s)', req_hour, round(req_base_hour));
  end if;
  if ev_hour > greatest(500, ev_base_hour * 10) then
    alerts := alerts || format('Подій за годину: %s (зазвичай ~%s)', ev_hour, round(ev_base_hour));
  end if;
  if new_users_hour >= 30 then
    alerts := alerts || format('Нових користувачів за годину: %s', new_users_hour);
  end if;
  if db_bytes > 400 * 1024 * 1024 then
    alerts := alerts || format('База %s — ліміт Free 500 MB', pg_size_pretty(db_bytes));
  end if;

  -- одно и то же предупреждение не чаще раза в 6 часов
  if not p_daily then
    alerts := array(
      select a from unnest(alerts) a
      where not exists (select 1 from monitor_alerts m where m.key = split_part(a, ':', 1) and m.at > now() - interval '6 hours')
    );
    insert into monitor_alerts (key, at) select split_part(a, ':', 1), now() from unnest(alerts) a
      on conflict (key) do update set at = excluded.at;
    if cardinality(alerts) = 0 then return null; end if;
    return '⚠️ <b>Padel LVL: незвичне навантаження</b>' || E'\n' || array_to_string(alerts, E'\n');
  end if;

  msg := format(E'📊 <b>Padel LVL за добу</b>\n'
    || E'Відвідувачів: %s (з них увійшли: %s)\n'
    || E'Нових користувачів: %s, нових гравців: %s\n'
    || E'Оцінок рівня: %s, навичок: %s, відгуків: %s\n'
    || E'Оплат Pro: %s\n'
    || E'Подій аналітики: %s\n'
    || E'Запитів API: %s\n'
    || E'Розмір бази: %s з 500 MB',
    visitors, users_active, new_users, new_players, votes, skills, comments, paid, ev_day, req_day,
    pg_size_pretty(db_bytes));
  if cardinality(alerts) > 0 then
    msg := msg || E'\n\n⚠️ ' || array_to_string(alerts, E'\n⚠️ ');
  end if;
  return msg;
end $$;
revoke all on function public.monitor_report(boolean) from public, anon, authenticated;

-- ============ Панель аналитики (суперадмин) ============
create or replace function public.analytics_summary(p_days integer default 30, p_internal boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since date := (now() at time zone 'Europe/Kyiv')::date - (least(greatest(p_days, 1), 60) - 1);
  res jsonb;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;

  with ev as (
    select (at at time zone 'Europe/Kyiv')::date d, * from events
    where at >= since::timestamp at time zone 'Europe/Kyiv'
      and (p_internal or role not in ('super', 'test'))
  ),
  days as (select generate_series(since, (now() at time zone 'Europe/Kyiv')::date, interval '1 day')::date d),
  real_voters as (select id from profiles where p_internal or not telegram like 'qa\_%'),
  daily as (
    select x.d,
      (select count(distinct sid) from ev where ev.d = x.d) visitors,
      (select count(distinct user_id) from ev where ev.d = x.d) users,
      (select count(*) from ev where ev.d = x.d and name = 'page_view') views,
      (select count(*) from vote_events e where (e.at at time zone 'Europe/Kyiv')::date = x.d and e.voter_id in (select id from real_voters)) votes,
      (select count(*) from skill_votes s where (s.updated_at at time zone 'Europe/Kyiv')::date = x.d and s.voter_id in (select id from real_voters)) skills,
      (select count(*) from player_comments c where (c.created_at at time zone 'Europe/Kyiv')::date = x.d and c.author_id in (select id from real_voters)) comments,
      (select count(*) from profiles p where (p.created_at at time zone 'Europe/Kyiv')::date = x.d and (p_internal or not p.telegram like 'qa\_%')) new_users
    from days x
  )
  select jsonb_build_object(
    'since', since,
    'days', (select jsonb_agg(to_jsonb(daily) order by d) from daily),
    'totals', jsonb_build_object(
      'visitors', (select count(distinct sid) from ev),
      'users', (select count(distinct user_id) from ev),
      'views', (select count(*) from ev where name = 'page_view'),
      'profiles', (select count(*) from profiles where p_internal or not telegram like 'qa\_%'),
      'players', (select count(*) from players where p_internal or not is_test),
      'pro_active', (select count(*) from profiles where pro_until > now() and (p_internal or not telegram like 'qa\_%')),
      'admins', (select count(*) from profiles where is_admin and (p_internal or not telegram like 'qa\_%'))
    ),
    'roles', (select jsonb_object_agg(role, n) from (select role, count(distinct sid) n from ev group by role) r),
    'pages', (select jsonb_agg(jsonb_build_object('route', route, 'views', views, 'visitors', visitors) order by views desc)
              from (select coalesce(props->>'route', '?') route, count(*) views, count(distinct sid) visitors
                    from ev where name = 'page_view' group by 1) p),
    'actions', (select jsonb_agg(jsonb_build_object('name', name, 'events', events, 'visitors', visitors) order by events desc)
                from (select name, count(*) events, count(distinct sid) visitors from ev where name <> 'page_view' group by 1) a),
    'funnel', jsonb_build_object(
      'visitors', (select count(distinct sid) from ev),
      'player', (select count(distinct sid) from ev where name = 'page_view' and props->>'route' = 'player'),
      'pro_page', (select count(distinct sid) from ev where name = 'page_view' and props->>'route' = 'pro'),
      'pay_start', (select count(distinct sid) from ev where name = 'pay_start'),
      'paid', (select count(distinct user_id) from payments where status = 'paid' and created_at >= since::timestamp at time zone 'Europe/Kyiv')
    ),
    'pro_from', (select jsonb_agg(jsonb_build_object('from', f, 'clicks', n) order by n desc)
                 from (select coalesce(props->>'from', '?') f, count(*) n from ev where name = 'pro_cta' group by 1) c),
    'top_players', (select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'views', views, 'visitors', visitors) order by views desc)
                    from (select pl.id, pl.full_name, count(*) views, count(distinct ev.sid) visitors
                          from ev join players pl on pl.id::text = ev.props->>'player'
                          where ev.name = 'page_view' and ev.props->>'route' = 'player'
                          group by pl.id, pl.full_name order by count(*) desc limit 10) t),
    'db_bytes', pg_database_size(current_database())
  ) into res;
  return res;
end $$;
revoke all on function public.analytics_summary(integer, boolean) from public, anon;
grant execute on function public.analytics_summary(integer, boolean) to authenticated;

-- Функции триггеров не вызываются напрямую.
revoke all on function public.rate_limit_guard() from public, anon, authenticated;
