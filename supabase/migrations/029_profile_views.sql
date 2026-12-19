-- Ідея 1: перегляди профілю й «Популярні».
-- Перегляд = подія page_view з props.player. Один браузер (sid) дає одному гравцю не більше одного перегляду на добу.
-- Не рахуються: власний профіль, тестові акаунти й гравці, суперадмін. Гості, Free, Pro й адміністратори рахуються.
-- Сирі події живуть 60 днів, тому денне зведення зберігаємо окремо й оновлюємо щогодини.

create table if not exists public.player_views_daily (
  day date not null,
  player_id uuid not null references public.players (id) on delete cascade,
  viewers integer not null,
  primary key (player_id, day)
);
create index if not exists player_views_daily_day_idx on public.player_views_daily (day);
alter table public.player_views_daily enable row level security;
revoke all on public.player_views_daily from anon, authenticated;

-- Перерахувати зведення від p_from (дата за Києвом) до сьогодні.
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
    and e.role not in ('super', 'test')
    and not pl.is_test
    and (e.user_id is null or pl.owner_id is distinct from e.user_id)
  group by 1, 2;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.player_views_refresh(date) from public, anon, authenticated;

-- Буква категорії гравця з рівнем системи (≥ 3 оцінки; зважене середнє, голос адміністратора — ×2, як на сайті).
create or replace function public.player_letters()
returns table (player_id uuid, letter text, sys numeric)
language sql stable security definer set search_path = public as $$
  select s.player_id,
         public.level_group(least(9, greatest(1, round(s.sys)))::int),
         round(s.sys, 2)
  from (select player_id, count(*) n,
               sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end) sys
        from votes group by player_id) s
  join players p on p.id = s.player_id and not p.is_test
  where s.n >= 3
$$;
revoke all on function public.player_letters() from public, anon, authenticated;

-- «Популярні»: топ-3 у кожній букві D/C/B/A. p_period: week (7 днів) | month (30 днів), ковзні; p_gender: all | m | f.
-- prev_place — місце за попередній такий самий період (null — у топі тоді не був).
create or replace function public.popular_players(p_period text default 'week', p_gender text default 'all')
returns jsonb language sql stable security definer set search_path = public as $$
  with params as (
    select case when p_period = 'month' then 30 else 7 end as d,
           (now() at time zone 'Europe/Kyiv')::date as today
  ),
  base as (
    select l.player_id, l.letter, l.sys, p.full_name, p.photo_url
    from player_letters() l
    join players p on p.id = l.player_id
    where p_gender = 'all' or p.gender = p_gender
  ),
  cur as (
    select b.*, sum(v.viewers)::int views
    from base b join player_views_daily v on v.player_id = b.player_id, params
    where v.day > params.today - params.d
    group by b.player_id, b.letter, b.sys, b.full_name, b.photo_url
  ),
  prev as (
    select b.player_id, row_number() over (partition by b.letter order by sum(v.viewers) desc, b.full_name) place
    from base b join player_views_daily v on v.player_id = b.player_id, params
    where v.day > params.today - 2 * params.d and v.day <= params.today - params.d
    group by b.player_id, b.letter, b.full_name
  ),
  ranked as (
    select c.*, row_number() over (partition by c.letter order by c.views desc, c.full_name) place
    from cur c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'letter', r.letter, 'place', r.place, 'player_id', r.player_id, 'full_name', r.full_name,
           'photo_url', r.photo_url, 'system', r.sys, 'views', r.views,
           'prev_place', (select pv.place from prev pv where pv.player_id = r.player_id and pv.place <= 3))
         order by r.letter, r.place), '[]'::jsonb)
  from ranked r
  where r.place <= 3
$$;
revoke all on function public.popular_players(text, text) from public;
grant execute on function public.popular_players(text, text) to anon, authenticated;

-- Перегляди свого профілю. Власник (або суперадмін). Free — лише число за 7 днів; Pro — 7/30 днів і графік по днях.
create or replace function public.profile_views(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me profiles;
  owner uuid;
  owner_pro boolean;
  today date := (now() at time zone 'Europe/Kyiv')::date;
  w integer;
begin
  select * into me from profiles where id = auth.uid();
  select pl.owner_id, coalesce(pr.pro_until > now(), false) into owner, owner_pro
    from players pl left join profiles pr on pr.id = pl.owner_id where pl.id = p_player;
  if me.id is null or (owner is distinct from me.id and not me.is_superadmin) then
    raise exception 'Перегляди бачить лише власник профілю';
  end if;
  select coalesce(sum(viewers), 0) into w from player_views_daily where player_id = p_player and day > today - 7;
  if not (owner_pro or me.is_superadmin) then
    return jsonb_build_object('pro', false, 'week', w);
  end if;
  return jsonb_build_object(
    'pro', true,
    'week', w,
    'prev_week', (select coalesce(sum(viewers), 0) from player_views_daily where player_id = p_player and day > today - 14 and day <= today - 7),
    'month', (select coalesce(sum(viewers), 0) from player_views_daily where player_id = p_player and day > today - 30),
    'daily', (select jsonb_agg(jsonb_build_object('day', g::date, 'n', coalesce(v.viewers, 0)) order by g)
              from generate_series(today - 29, today, interval '1 day') g
              left join player_views_daily v on v.player_id = p_player and v.day = g::date)
  );
end $$;
revoke all on function public.profile_views(uuid) from public, anon;
grant execute on function public.profile_views(uuid) to authenticated;

-- Початкове заповнення з наявних подій (до 60 днів) і щогодинне оновлення двох останніх діб.
select public.player_views_refresh(((now() at time zone 'Europe/Kyiv')::date - 60));

select cron.unschedule(jobid) from cron.job where jobname = 'player-views';
select cron.schedule('player-views', '12 * * * *', $$select public.player_views_refresh(((now() at time zone 'Europe/Kyiv')::date - 1))$$);

select 'ok' as migration_029,
  (select count(*) from public.player_views_daily) as rows,
  (select coalesce(sum(viewers), 0) from public.player_views_daily) as views,
  (select count(*) from public.player_letters()) as ranked_players;
