-- 041 (22.12.2026): тестового режиму більше немає. Тестові акаунти прибрано ще в 034 (і функцію qa-login);
-- єдиний, хто тестує, — суперадмін на своєму акаунті. Прибираємо все, що лишилося від тестового режиму:
-- прапорці players.is_test і profiles.is_test, sees_test(), тригери players_test_mark і test_isolation,
-- роль 'test' в аналітиці, джерело Pro 'test', фільтри за ніками qa_… Функції нижче — ті самі, лише без цих перевірок.

-- ============ Функції без тестових перевірок ============
-- ===== track (з 023_analytics_limits_monitor.sql)
create or replace function public.track(p_sid text, p_name text, p_path text default null, p_props jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r text;
begin
  -- сміття мовчки відкидаємо: клієнту відповідати нічого
  if p_sid is null or p_sid !~ '^[A-Za-z0-9_-]{8,40}$' then return; end if;
  if p_name is null or p_name !~ '^[a-z][a-z_]{1,39}$' then return; end if;
  if p_path is not null and char_length(p_path) > 200 then p_path := left(p_path, 200); end if;
  if p_props is not null and (jsonb_typeof(p_props) <> 'object' or char_length(p_props::text) > 1000) then p_props := null; end if;
  -- не більше 60 подій за хвилину з одного браузера й 3000 за хвилину загалом (захист від флуду)
  if (select count(*) from events where sid = p_sid and at > now() - interval '1 minute') >= 60 then return; end if;
  if (select count(*) from events where at > now() - interval '1 minute') >= 3000 then return; end if;
  if uid is null then
    r := 'guest';
  else
    select case when p.is_superadmin then 'super'
                when p.is_admin then 'admin'
                when coalesce(p.pro_until > now(), false) then 'pro'
                else 'free' end
      into r from profiles p where p.id = uid;
    r := coalesce(r, 'free');
  end if;
  insert into events (sid, user_id, role, name, path, props) values (p_sid, uid, r, p_name, p_path, p_props);
end $$;

-- ===== monitor_report (з 023_analytics_limits_monitor.sql)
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
  -- база: середнє за годину за попередні 7 діб
  req_base_hour := public.api_calls_between(now_h - interval '8 days', now_h - interval '1 day') / 168.0;
  select count(*) filter (where at > now() - interval '24 hours'),
         count(*) filter (where at > now_h - interval '1 hour' and at <= now_h),
         count(distinct sid) filter (where at > now() - interval '24 hours'),
         count(distinct user_id) filter (where at > now() - interval '24 hours')
    into ev_day, ev_hour, visitors, users_active
    from events where at > now() - interval '25 hours' and role <> 'super';
  select count(*) / 168.0 into ev_base_hour from events
    where at > now_h - interval '8 days' and at <= now_h - interval '1 day' and role <> 'super';
  select count(*) filter (where u.created_at > now() - interval '24 hours'),
         count(*) filter (where u.created_at > now_h - interval '1 hour')
    into new_users, new_users_hour
    from auth.users u where u.created_at > now() - interval '25 hours';
  select count(*) into votes from vote_events e where e.at > now() - interval '24 hours';
  select count(*) into skills from skill_votes s where s.updated_at > now() - interval '24 hours';
  select count(*) into comments from player_comments c where c.updated_at > now() - interval '24 hours';
  select count(*) into new_players from players where created_at > now() - interval '24 hours';
  select count(*) into paid from payments where created_at > now() - interval '24 hours' and status = 'paid';

  -- попередження: сплеск за останню годину в 10 разів вищий за звичайний (і вищий за поріг), ріст бази до ліміту Free (500 МБ)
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

  -- те саме попередження не частіше разу на 6 годин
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

-- ===== analytics_summary (з 023_analytics_limits_monitor.sql)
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
      and (p_internal or role <> 'super')
  ),
  days as (select generate_series(since, (now() at time zone 'Europe/Kyiv')::date, interval '1 day')::date d),
  daily as (
    select x.d,
      (select count(distinct sid) from ev where ev.d = x.d) visitors,
      (select count(distinct user_id) from ev where ev.d = x.d) users,
      (select count(*) from ev where ev.d = x.d and name = 'page_view') views,
      (select count(*) from vote_events e where (e.at at time zone 'Europe/Kyiv')::date = x.d) votes,
      (select count(*) from skill_votes s where (s.updated_at at time zone 'Europe/Kyiv')::date = x.d) skills,
      (select count(*) from player_comments c where (c.created_at at time zone 'Europe/Kyiv')::date = x.d) comments,
      (select count(*) from profiles p where (p.created_at at time zone 'Europe/Kyiv')::date = x.d) new_users
    from days x
  )
  select jsonb_build_object(
    'since', since,
    'days', (select jsonb_agg(to_jsonb(daily) order by d) from daily),
    'totals', jsonb_build_object(
      'visitors', (select count(distinct sid) from ev),
      'users', (select count(distinct user_id) from ev),
      'views', (select count(*) from ev where name = 'page_view'),
      'profiles', (select count(*) from profiles),
      'players', (select count(*) from players),
      'pro_active', (select count(*) from profiles where pro_until > now()),
      'admins', (select count(*) from profiles where is_admin)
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

-- ===== notify_enqueue (з 026_notifications.sql)
create or replace function public.notify_enqueue(p_player uuid, p_kind text, p_payload jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  u uuid;
  pr notify_prefs;
begin
  select pl.owner_id into u from players pl where pl.id = p_player;
  if u is null then return; end if; -- профіль ще ніхто не отримав — не пишемо
  select * into pr from notify_prefs where user_id = u;
  if found then
    if pr.stopped or pr.blocked then return; end if;
    if (p_kind in ('vote', 'skills') and not pr.votes) or (p_kind = 'card' and not pr.card) or (p_kind = 'level' and not pr.level) then
      return;
    end if;
  end if;
  insert into notify_queue (user_id, player_id, kind, payload) values (u, p_player, p_kind, p_payload);
end $$;

-- ===== player_views_refresh (з 029_profile_views.sql)
create or replace function public.player_views_refresh(p_from date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from player_views_daily where day >= p_from;
  insert into player_views_daily (day, player_id, viewers)
  select (e.at at time zone 'Europe/Kyiv')::date, pl.id, count(distinct e.sid)
  from events e
  join players pl on pl.id::text = e.props ->> 'player'
  where e.name = 'page_view'
    and e.at >= (p_from::timestamp at time zone 'Europe/Kyiv')
    and e.role <> 'super'
    and (e.user_id is null or pl.owner_id is distinct from e.user_id)
  group by 1, 2;
  get diagnostics n = row_count;
  return n;
end $$;

-- ===== player_letters (з 029_profile_views.sql)
create or replace function public.player_letters()
returns table (player_id uuid, letter text, sys numeric)
language sql stable security definer set search_path = public as $$
  select s.player_id,
         public.level_group(least(9, greatest(1, round(s.sys)))::int),
         round(s.sys, 2)
  from (select player_id, count(*) n,
               sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end) sys
        from votes group by player_id) s
  join players p on p.id = s.player_id
  where s.n >= 3
$$;

-- ===== rated_players (з 033_rated_players_test.sql)
create or replace function public.rated_players(p_at timestamptz default null)
returns table (player_id uuid, letter text, sys numeric, n integer, city text)
language sql stable security definer set search_path = public as $$
  with v as (
    select player_id, level, is_admin from votes where p_at is null
    union all
    select e.player_id, e.level, e.is_admin
    from (select distinct on (player_id, voter_id) player_id, level, is_admin
          from vote_events
          where p_at is not null and at <= p_at
          order by player_id, voter_id, at desc, id desc) e
    where e.level is not null
  ),
  s as (
    select v.player_id, count(*)::int n,
           sum(v.level * case when v.is_admin then 2 else 1 end)::numeric / sum(case when v.is_admin then 2 else 1 end) sys
    from v group by v.player_id
  )
  select s.player_id, public.level_group(least(9, greatest(1, round(s.sys)))::int), s.sys, s.n, p.city
  from s join players p on p.id = s.player_id
  where s.n >= 3
$$;

-- ===== partner_pool (з 036_partner_search.sql)
create or replace function public.partner_pool()
returns table (player_id uuid, full_name text, photo_url text, telegram text, city text, gender text,
               sys numeric, votes integer, self_level smallint, sk_others numeric[], skill_votes integer, sk_self numeric[])
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.photo_url, p.telegram, p.city, p.gender,
         s.sys, coalesce(s.n, 0), p.self_level,
         case when k.n > 0 then array[k.a, k.d, k.te, k.ta, k.sp, k.m] end, coalesce(k.n, 0),
         case when ss.attack is not null and ss.defense is not null and ss.technique is not null
                   and ss.tactics is not null and ss.speed is not null and ss.mental is not null
              then array[ss.attack, ss.defense, ss.technique, ss.tactics, ss.speed, ss.mental]::numeric[] end
  from players p
  left join (select v.player_id, count(*)::int n,
                    sum(v.level * case when v.is_admin then 2 else 1 end)::numeric / sum(case when v.is_admin then 2 else 1 end) sys
             from votes v group by v.player_id) s on s.player_id = p.id
  left join (select sv.player_id, count(*)::int n, avg(sv.attack) a, avg(sv.defense) d, avg(sv.technique) te,
                    avg(sv.tactics) ta, avg(sv.speed) sp, avg(sv.mental) m
             from skill_votes sv group by sv.player_id) k on k.player_id = p.id
  left join player_self_skills ss on ss.player_id = p.id
$$;

-- ===== superadmin_add_coach (з 038_coaches_bot_groups_rerate.sql)
create or replace function public.superadmin_add_coach(p_club bigint, p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(btrim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
  pid uuid;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if not exists (select 1 from clubs where id = p_club) then raise exception 'Клуб не знайдено'; end if;
  select id into pid from players where telegram = tg;
  if pid is null then raise exception 'Гравця @% немає в базі — спершу додайте його', tg; end if;
  insert into coach_clubs (player_id, club_id, created_by) values (pid, p_club, auth.uid()) on conflict do nothing;
end $$;

-- ===== bot_players (з 038_coaches_bot_groups_rerate.sql)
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
$$;

-- ===== rerate_candidates (з 038_coaches_bot_groups_rerate.sql)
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
    join players p on p.id = t.player_id and p.owner_id is distinct from p_user
    where not exists (select 1 from rerate_skip s where s.voter_id = p_user and s.player_id = t.player_id)
    group by t.player_id, p.full_name
    having max(t.at) < now() - interval '90 days'
    order by max(t.at)
    limit p_limit
  ) x
$$;

-- ===== rerate_due_users (з 038_coaches_bot_groups_rerate.sql)
create or replace function public.rerate_due_users(p_limit integer default 50)
returns table (user_id uuid, telegram_id bigint)
language sql stable security definer set search_path = public as $$
  select pr.id, pr.telegram_id
  from profiles pr
  left join notify_prefs n on n.user_id = pr.id
  where pr.telegram_id is not null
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

-- ===== bot_allowed (з 039_bot_user_limits.sql)
create or replace function public.bot_allowed(p_chat bigint, p_user bigint)
returns text language plpgsql security definer set search_path = public as $$
declare
  pr profiles;
  day_start timestamptz := date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv';
begin
  if random() < 0.02 then delete from bot_log where at < now() - interval '60 days'; end if;
  select * into pr from profiles where telegram_id = p_user;
  if pr.is_superadmin then return 'ok'; end if;
  if pr.is_admin or coalesce(pr.pro_until > now(), false) then
    if (select count(*) from bot_log where tg_user = p_user and cmd in ('lvl', 'check') and at >= day_start) >= 30 then
      return 'user';
    end if;
    return 'ok';
  end if;
  if (select count(*) from bot_log where chat_id = p_chat and cmd in ('lvl', 'check') and at > now() - interval '1 hour') >= 20 then
    return 'chat';
  end if;
  return 'ok';
end $$;

-- ===== match_lookup (з 040_match_forecast.sql)
create or replace function public.match_lookup(p_nicks text[])
returns table (nick text, id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select n.nick, p.id, p.full_name
  from unnest(p_nicks) with ordinality n (nick, i)
  left join players p on p.telegram = lower(n.nick)
  order by n.i
$$;

-- ===== match_poster_data (з 040_match_forecast.sql)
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
    left join players p on p.telegram = n.nick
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

-- ============ Тригери, політика, допоміжні функції ============
drop trigger if exists players_test_mark on public.players;
drop trigger if exists test_isolation on public.votes;
drop trigger if exists test_isolation on public.skill_votes;
drop trigger if exists test_isolation on public.player_comments;
drop trigger if exists test_isolation on public.player_flags;
drop function if exists public.players_test_mark();
drop function if exists public.test_isolation();

drop policy if exists "players: read all" on public.players;
create policy "players: read all" on public.players for select to anon, authenticated using (true);
drop function if exists public.sees_test();

-- ============ Обмеження ============
delete from public.events where role = 'test';
alter table public.events drop constraint if exists events_role_check;
alter table public.events add constraint events_role_check check (role in ('guest', 'free', 'pro', 'admin', 'super'));
-- рядків із source = 'test' немає (перевірено 22.12); якщо з'являться — обмеження не додасться, і міграція зупиниться
alter table public.pro_subscriptions drop constraint if exists pro_subscriptions_source_check;
alter table public.pro_subscriptions add constraint pro_subscriptions_source_check check (source in ('payment', 'promo'));

-- ============ Прапорці ============
alter table public.players drop column if exists is_test;
alter table public.profiles drop column if exists is_test;

select 'ok' as migration_041,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) ~ 'is_test|sees_test') as funcs_left;
