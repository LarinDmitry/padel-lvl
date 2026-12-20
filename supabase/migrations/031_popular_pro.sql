-- «Популярні» — лише для Pro (рішення 20.12.2026). Кубки біля імені лишаються видимими всім: popular_badges().

-- повний топ — внутрішня функція, викликати напряму не можна
create or replace function public.popular_players_all(p_period text, p_gender text)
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
revoke all on function public.popular_players_all(text, text) from public, anon, authenticated;

create or replace function public.popular_players(p_period text default 'week', p_gender text default 'all')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_pro() or coalesce((select is_superadmin from profiles where id = auth.uid()), false)) then
    raise exception 'Популярні гравці доступні в Pro';
  end if;
  return public.popular_players_all(p_period, p_gender);
end $$;
revoke all on function public.popular_players(text, text) from public, anon;
grant execute on function public.popular_players(text, text) to authenticated;

-- кубки для всіх: лише гравець, буква й місце за тиждень (без кількості переглядів)
create or replace function public.popular_badges()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('player_id', e ->> 'player_id', 'letter', e ->> 'letter', 'place', (e ->> 'place')::int)), '[]'::jsonb)
  from jsonb_array_elements(public.popular_players_all('week', 'all')) e
$$;
revoke all on function public.popular_badges() from public;
grant execute on function public.popular_badges() to anon, authenticated;

select 'ok' as migration_031, public.popular_badges()::text as badges;
