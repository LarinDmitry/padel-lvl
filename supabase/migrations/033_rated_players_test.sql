-- Місце в рейтингу й середнє категорії для тестових даних (20.12.2026):
-- тестові гравці беруть участь у rated_players лише для тих, хто й так їх бачить (тестові акаунти й суперадмін — sees_test()).
-- Звичайні користувачі тестових гравців, як і раніше, не бачать і на їхні місця тестові не впливають.
-- «Популярні» (player_letters) не змінюються — там тестових немає ні для кого.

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
  from s join players p on p.id = s.player_id and (not p.is_test or public.sees_test())
  where s.n >= 3
$$;
revoke all on function public.rated_players(timestamptz) from public, anon, authenticated;

select 'ok' as migration_033;
