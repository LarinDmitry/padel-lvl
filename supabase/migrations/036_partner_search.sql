-- Ідея 5 «Пошук партнера» (20.12.2026). Рішення користувача:
-- підбір лише за рівнем і навичками (без сторони корту, руки, «шукаю пару» й статусів з датою) — далі гравці домовляються самі в Telegram;
-- без фільтрів і «випадкового партнера» — просто найсхожіші гравці своєї області;
-- Pro: 5 «за оцінкою системи» й 5 «за самооцінкою», радар і розбір пари на сайті;
-- Free — пробний підбір раз на день: 3 найсхожіші (рівень системи, а якщо оцінок немає — самооцінка).

-- Пробні підбори Free: один на день, результат дня зберігається (повторне відкриття показує той самий).
create table if not exists public.partner_trials (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.partner_trials enable row level security;
revoke all on public.partner_trials from anon, authenticated;
grant all on public.partner_trials to service_role;

-- Усі гравці з тим, що потрібно для підбору:
-- sys — рівень системи (≥ 1 оцінка; зважено, голос адміністратора ×2), self_level — самооцінка;
-- sk_others — середні оцінки навичок від інших, sk_self — самооцінка навичок (лише якщо заповнені всі шість).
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
  where not p.is_test or public.sees_test()
$$;
revoke all on function public.partner_pool() from public, anon, authenticated;

-- Схожість 0..1: рівень (вага 5) — різниця понад 2 ступені відсіює (null); навички (вага 4) — середньоквадратична
-- відстань між шістьма навичками за шкалою 1–10 (відстань 6 і більше — 0). Немає навичок у когось — лише рівень.
create or replace function public.partner_score(l1 numeric, l2 numeric, s1 numeric[], s2 numeric[])
returns numeric language sql immutable as $$
  select case
    when l1 is null or l2 is null or abs(l1 - l2) > 2 then null
    when s1 is null or s2 is null then 1 - abs(l1 - l2) / 2
    else (5 * (1 - abs(l1 - l2) / 2)
          + 4 * greatest(0, 1 - sqrt((select avg((a - b) ^ 2) from unnest(s1, s2) u (a, b))) / 6)) / 9
  end
$$;

-- Підбір партнера серед гравців своєї області (якщо область не вказана — серед усіх).
-- Free: 3 найсхожіші раз на день (рівень системи, інакше самооцінка).
-- Pro і суперадмін: 5 за оцінкою системи (у обох є оцінки рівня; навички — оцінки інших)
-- і 5 за самооцінкою (у обох вказана самооцінка; навички — самооцінка).
create or replace function public.partner_search()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  me record;
  pro boolean;
  today date := (now() at time zone 'Europe/Kyiv')::date;
  res jsonb;
  sys_list jsonb;
  self_list jsonb;
begin
  if uid is null then raise exception 'Щоб шукати партнера, увійдіть через Telegram'; end if;
  select pp.* into me from public.partner_pool() pp join players pl on pl.id = pp.player_id where pl.owner_id = uid;
  if not found then raise exception 'Щоб шукати партнера, створіть свій профіль гравця'; end if;
  pro := public.is_pro() or coalesce((select is_superadmin from profiles where id = uid), false);

  if not pro then
    select t.result into res from partner_trials t where t.user_id = uid and t.day = today;
    if res is not null then
      return jsonb_build_object('pro', false, 'repeat', true, 'free', res);
    end if;
    select coalesce(jsonb_agg(x.j order by x.score desc, x.full_name), '[]'::jsonb) into res
    from (
      select c.score, c.full_name, jsonb_build_object(
               'id', c.player_id, 'full_name', c.full_name, 'photo_url', c.photo_url, 'telegram', c.telegram,
               'city', c.city, 'gender', c.gender, 'level', round(coalesce(c.sys, c.self_level), 2),
               'basis', case when c.sys is not null then 'system' else 'self' end,
               'score', round(c.score * 100)) j
      from (
        select p.*, public.partner_score(coalesce(me.sys, me.self_level), coalesce(p.sys, p.self_level),
                                         coalesce(me.sk_others, me.sk_self), coalesce(p.sk_others, p.sk_self)) score
        from public.partner_pool() p
        where p.player_id <> me.player_id and (me.city is null or p.city = me.city)
      ) c
      where c.score is not null
      order by c.score desc, c.full_name
      limit 3
    ) x;
    insert into partner_trials (user_id, day, result) values (uid, today, res);
    return jsonb_build_object('pro', false, 'repeat', false, 'free', res);
  end if;

  -- Pro: за оцінкою системи
  select coalesce(jsonb_agg(x.j order by x.score desc, x.full_name), '[]'::jsonb) into sys_list
  from (
    select c.score, c.full_name, jsonb_build_object(
             'id', c.player_id, 'full_name', c.full_name, 'photo_url', c.photo_url, 'telegram', c.telegram,
             'city', c.city, 'gender', c.gender, 'level', round(c.sys, 2), 'votes', c.votes,
             'skills', c.sk_others, 'skill_votes', c.skill_votes, 'score', round(c.score * 100)) j
    from (
      select p.*, public.partner_score(me.sys, p.sys, me.sk_others, p.sk_others) score
      from public.partner_pool() p
      where p.player_id <> me.player_id and me.sys is not null and p.sys is not null
        and (me.city is null or p.city = me.city)
    ) c
    where c.score is not null
    order by c.score desc, c.full_name
    limit 5
  ) x;

  -- Pro: за самооцінкою
  select coalesce(jsonb_agg(x.j order by x.score desc, x.full_name), '[]'::jsonb) into self_list
  from (
    select c.score, c.full_name, jsonb_build_object(
             'id', c.player_id, 'full_name', c.full_name, 'photo_url', c.photo_url, 'telegram', c.telegram,
             'city', c.city, 'gender', c.gender, 'level', c.self_level,
             'skills', c.sk_self, 'score', round(c.score * 100)) j
    from (
      select p.*, public.partner_score(me.self_level, p.self_level, me.sk_self, p.sk_self) score
      from public.partner_pool() p
      where p.player_id <> me.player_id and me.self_level is not null and p.self_level is not null
        and (me.city is null or p.city = me.city)
    ) c
    where c.score is not null
    order by c.score desc, c.full_name
    limit 5
  ) x;

  return jsonb_build_object(
    'pro', true,
    'me', jsonb_build_object('id', me.player_id, 'city', me.city, 'sys', round(me.sys, 2), 'self_level', me.self_level,
                             'sk_others', me.sk_others, 'sk_self', me.sk_self),
    'system', sys_list,
    'self', self_list);
end $$;
revoke all on function public.partner_search() from public, anon;
grant execute on function public.partner_search() to authenticated;

select 'ok' as migration_036, (select count(*) from public.partner_pool()) as pool;
