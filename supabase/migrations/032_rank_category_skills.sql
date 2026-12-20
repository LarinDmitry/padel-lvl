-- Ідеї 2 і 3 (20.12.2026): місце в рейтингу й середній радар категорії.
-- Рішення: категорія — буква D/C/B/A (як у «Популярних»); групи менше 3 гравців — без цифр (поріг на сайті, RANK_MIN_GROUP);
-- місце рахується в категорії й в області (players.city — довідник областей); своє місце бачить кожен власник, чуже — Pro.

-- Рейтингові гравці (≥ 3 оцінки рівня, не тестові) на момент p_at; null — зараз.
-- Рівень системи — зважене середнє, голос адміністратора ×2 (як на сайті й у player_letters).
-- Минулий стан відновлюється з журналу vote_events: остання подія кожного, хто голосував, до p_at (level null — оцінку відкликано).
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
  from s join players p on p.id = s.player_id and not p.is_test
  where s.n >= 3
$$;
revoke all on function public.rated_players(timestamptz) from public, anon, authenticated;

-- Місце гравця: у категорії, в області, скільки рейтингових гравців категорії слабші, зміна місця за 7 днів.
-- Порядок: рівень системи від більшого; за рівності вище той, у кого більше оцінок.
-- Доступ: Pro, суперадмін або власник профілю (своє місце — як «гачок» до Pro).
create or replace function public.player_rank(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb;
begin
  if not (public.is_pro()
          or coalesce((select is_superadmin from profiles where id = auth.uid()), false)
          or exists (select 1 from players where id = p_player and owner_id = auth.uid())) then
    raise exception 'Місце в рейтингу доступне в Pro';
  end if;

  with cur as (
    select r.*,
           row_number() over (partition by r.letter order by r.sys desc, r.n desc, r.player_id) place,
           count(*) over (partition by r.letter) total,
           row_number() over (partition by r.letter, r.city order by r.sys desc, r.n desc, r.player_id) region_place,
           count(*) over (partition by r.letter, r.city) region_total
    from public.rated_players() r
  ),
  prev as (
    select r.player_id, r.letter,
           row_number() over (partition by r.letter order by r.sys desc, r.n desc, r.player_id) place
    from public.rated_players(now() - interval '7 days') r
  )
  select jsonb_build_object(
           'rated', true,
           'letter', c.letter,
           'sys', round(c.sys, 2),
           'place', c.place,
           'total', c.total,
           'weaker', (select count(*) from cur o where o.letter = c.letter and o.sys < c.sys),
           'region', c.city,
           'region_place', case when c.city is null then null else c.region_place end,
           'region_total', case when c.city is null then null else c.region_total end,
           'week_change', (select pv.place - c.place from prev pv where pv.player_id = c.player_id and pv.letter = c.letter))
    into res
  from cur c
  where c.player_id = p_player;

  return coalesce(res, jsonb_build_object('rated', false));
end $$;
revoke all on function public.player_rank(uuid) from public, anon;
grant execute on function public.player_rank(uuid) to authenticated;

-- Середні навички кожної категорії (Pro): середнє по рейтингових гравцях букви, у кого ≥ 2 оцінки навичок від інших.
-- Навички гравця — просте середнє оцінок інших, як на радарі (player_skills). Гравців сотні — рахуємо на льоту.
create or replace function public.category_skills()
returns table (letter text, players integer,
               attack numeric, defense numeric, technique numeric, tactics numeric, speed numeric, mental numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_pro() or coalesce((select is_superadmin from profiles where id = auth.uid()), false)) then
    raise exception 'Доступно в Pro';
  end if;
  return query
    with sk as (
      select v.player_id, avg(v.attack) a, avg(v.defense) d, avg(v.technique) te, avg(v.tactics) ta, avg(v.speed) s, avg(v.mental) m
      from skill_votes v
      group by v.player_id
      having count(*) >= 2
    )
    select r.letter, count(*)::int,
           round(avg(sk.a), 1), round(avg(sk.d), 1), round(avg(sk.te), 1),
           round(avg(sk.ta), 1), round(avg(sk.s), 1), round(avg(sk.m), 1)
    from public.rated_players() r
    join sk on sk.player_id = r.player_id
    group by r.letter;
end $$;
revoke all on function public.category_skills() from public, anon;
grant execute on function public.category_skills() to authenticated;

select 'ok' as migration_032,
       (select count(*) from public.rated_players()) as rated_now,
       (select count(*) from public.rated_players(now() - interval '7 days')) as rated_week_ago;
