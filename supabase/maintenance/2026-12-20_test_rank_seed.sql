-- Тестові дані для перевірки «Місця в рейтингу» (#2) і середнього радара категорії (#3), 20.12.2026.
-- Бачать лише тестові акаунти й суперадмін (players.is_test, міграції 022 і 033).
-- 6 гравців: qa_free_1 / qa_pro_1 / qa_admin_1 — категорія C, qa_free_2 / qa_pro_2 / qa_admin_2 — категорія B.
-- Усім Pro на 30 днів; qa_admin_* — адміністратори (голос ×2). Кожен оцінює кожного (30 пар):
-- рівень — випадково в межах букви (C: C−/C/C+, B: B−/B/B+), навички — випадково (C ~3–7, B ~5–9);
-- у кожної пари дві події: старіша (8–20 днів тому) і поточна (0–6 днів тому) — щоб була «зміна за тиждень».
-- Повторний запуск безпечний: спершу видаляє все тестове (як 2026-12-20_test_rank_cleanup.sql).
-- Прибрати після тесту: supabase/maintenance/2026-12-20_test_rank_cleanup.sql.

begin;

-- ---------- очищення ----------
delete from public.players where is_test; -- каскадом: оцінки, журнал, навички, відгуки, позначки, картки
delete from public.pro_subscriptions where user_id in (select id from public.profiles where is_test);
delete from public.admin_grants where telegram like 'qa\_%';
delete from auth.users where email in ('qa_free_2@qa.padel-lvl.app', 'qa_pro_2@qa.padel-lvl.app', 'qa_admin_2@qa.padel-lvl.app')
  or email like 'qa\_fx\_%@qa.padel-lvl.app';

-- ---------- акаунти _2 (як _1 у міграції 015: без входу через Telegram, лише дані) ----------
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
                        phone_change, phone_change_token, reauthentication_token)
select ('00000000-0000-4000-c000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       tg || '@qa.padel-lvl.app', now(), '{"provider":"email","providers":["email"]}', '{"test":true,"qa":true}', now(), now(),
       '', '', '', '', '', '', '', ''
from (values (4, 'qa_free_2'), (5, 'qa_pro_2'), (6, 'qa_admin_2')) t (n, tg);

insert into public.profiles (id, telegram_id, telegram, display_name, is_test)
select ('00000000-0000-4000-c000-00000000000' || n)::uuid, -(200 + n), tg, name, true
from (values (4, 'qa_free_2', 'QA Free 2'), (5, 'qa_pro_2', 'QA Pro 2'), (6, 'qa_admin_2', 'QA Admin 2')) t (n, tg, name);

-- ---------- права: адміністратори й Pro ----------
insert into public.admin_grants (telegram) values ('qa_admin_1'), ('qa_admin_2') on conflict do nothing;
update public.profiles set is_admin = is_admin where is_test; -- перерахувати тригером profiles_admin_sync

insert into public.pro_subscriptions (user_id, source, ends_at, note)
select id, 'test', now() + interval '30 days', 'QA: тест рейтингу'
from public.profiles where telegram in ('qa_free_1', 'qa_pro_1', 'qa_admin_1', 'qa_free_2', 'qa_pro_2', 'qa_admin_2');

-- ---------- гравці ----------
-- фото — аватар-літери SVG у data: (CSP дозволяє data: для зображень), без файлів у Storage
create temp table seed_p (tg text, name text, grp text, gender text, self_level smallint, color text) on commit drop;
insert into seed_p values
  ('qa_free_1',  'Тест-Фрі Перший',   'C', 'm', 4, '2e8b57'),
  ('qa_pro_1',   'Тест-Про Перший',   'C', 'f', 4, '1f7a8c'),
  ('qa_admin_1', 'Тест-Адмін Перший', 'C', 'm', 5, '3d6b2f'),
  ('qa_free_2',  'Тест-Фрі Другий',   'B', 'm', 7, '6a4fb3'),
  ('qa_pro_2',   'Тест-Про Другий',   'B', 'f', 7, '8e44ad'),
  ('qa_admin_2', 'Тест-Адмін Другий', 'B', 'm', 8, '4b3b8f');

insert into public.players (full_name, telegram, photo_url, city, gender, self_level, owner_id, created_by, is_test)
select s.name, s.tg,
       'data:image/svg+xml;utf8,<svg xmlns=''http://www.w3.org/2000/svg'' width=''256'' height=''256''>'
         || '<rect width=''256'' height=''256'' fill=''%23' || s.color || '''/>'
         || '<text x=''128'' y=''164'' font-size=''104'' font-family=''Arial,sans-serif'' font-weight=''700'' text-anchor=''middle'' fill=''white''>'
         || upper(left(split_part(s.tg, '_', 2), 1)) || right(s.tg, 1) || '</text></svg>',
       'Київська область', s.gender, s.self_level, pr.id, pr.id, true
from seed_p s join public.profiles pr on pr.telegram = s.tg;

create temp view seed_ids as
select pl.telegram, pl.id as player_id, pr.id as user_id, pr.is_admin, sp.grp
from public.players pl join public.profiles pr on pr.id = pl.owner_id join seed_p sp on sp.tg = pl.telegram
where pl.is_test;

-- ---------- оцінки рівня: кожен — кожного, дві події на пару ----------
create temp table seed_votes on commit drop as
select t.player_id, v.user_id as voter_id, v.is_admin,
       (case when t.grp = 'C' then 3 else 6 end + floor(random() * 3))::smallint as old_level,
       (case when t.grp = 'C' then 3 else 6 end + floor(random() * 3))::smallint as new_level,
       now() - (8 + random() * 12) * interval '1 day' as old_at,
       now() - (random() * 6) * interval '1 day' as new_at
from seed_ids t join seed_ids v on v.user_id <> t.user_id;

insert into public.votes (player_id, voter_id, level, is_admin, created_at, updated_at)
select player_id, voter_id, new_level, is_admin, old_at, new_at from seed_votes;

-- журнал: замість подій «зараз» від тригера — дати зі сценарію
delete from public.vote_events where player_id in (select player_id from seed_ids);
insert into public.vote_events (player_id, voter_id, level, is_admin, at)
select player_id, voter_id, old_level, is_admin, old_at from seed_votes
union all
select player_id, voter_id, new_level, is_admin, new_at from seed_votes;

-- ---------- навички: у кожного гравця свій «профіль», оцінки інших — з розкидом ±1 ----------
create temp table seed_base on commit drop as
select t.player_id, t.grp, k.key, (case when t.grp = 'C' then 3 else 5 end + floor(random() * 5))::int as base
from seed_ids t cross join unnest(array['attack', 'defense', 'technique', 'tactics', 'speed', 'mental']) k (key);

create or replace function pg_temp.sk(p_player uuid, p_key text) returns smallint language sql volatile as $$
  select least(10, greatest(1, base + floor(random() * 3)::int - 1))::smallint from seed_base where player_id = p_player and key = p_key
$$;

insert into public.skill_votes (player_id, voter_id, attack, defense, technique, tactics, speed, mental)
select t.player_id, v.user_id,
       pg_temp.sk(t.player_id, 'attack'), pg_temp.sk(t.player_id, 'defense'), pg_temp.sk(t.player_id, 'technique'),
       pg_temp.sk(t.player_id, 'tactics'), pg_temp.sk(t.player_id, 'speed'), pg_temp.sk(t.player_id, 'mental')
from seed_ids t join seed_ids v on v.user_id <> t.user_id;

insert into public.player_self_skills (player_id, attack, defense, technique, tactics, speed, mental)
select player_id, pg_temp.sk(player_id, 'attack'), pg_temp.sk(player_id, 'defense'), pg_temp.sk(player_id, 'technique'),
       pg_temp.sk(player_id, 'tactics'), pg_temp.sk(player_id, 'speed'), pg_temp.sk(player_id, 'mental')
from seed_ids
on conflict (player_id) do update set attack = excluded.attack, defense = excluded.defense, technique = excluded.technique,
  tactics = excluded.tactics, speed = excluded.speed, mental = excluded.mental, updated_at = now();

-- ---------- відгуки, позначка, зовнішні рейтинги ----------
insert into public.player_comments (player_id, author_id, body, created_at, updated_at)
select t.player_id, v.user_id, x.body, now() - x.days * interval '1 day', now() - x.days * interval '1 day'
from (values
  ('qa_pro_1', 'qa_free_1', 'Стабільний біля сітки, рідко помиляється на воллеях.', 6),
  ('qa_pro_1', 'qa_admin_2', 'Гарно читає гру, але на задній лінії інколи поспішає.', 3),
  ('qa_free_1', 'qa_pro_2', 'Швидкий, але техніку удару ще треба допрацювати.', 9),
  ('qa_admin_1', 'qa_free_2', 'Тактично грамотний, грає рівно весь матч.', 4),
  ('qa_pro_2', 'qa_admin_1', 'Сильний смеш, на турнірах B — у призах.', 2),
  ('qa_admin_2', 'qa_pro_1', 'Дуже сильна подача й бандеха.', 5)
) x (target, voter, body, days)
join seed_ids t on t.telegram = x.target join seed_ids v on v.telegram = x.voter;

insert into public.player_flags (player_id, severity, direction, admin_id, created_at)
select t.player_id, 'yellow', 'under', v.user_id, now() - interval '3 days'
from seed_ids t, seed_ids v where t.telegram = 'qa_free_2' and v.telegram = 'qa_admin_1';

insert into public.player_pro (player_id, racketid_rating, pado_elo)
select player_id, r, e from seed_ids join (values ('qa_pro_1', 1450.0, 1320), ('qa_pro_2', 1890.0, 1710), ('qa_admin_2', null, 1950))
  x (tg, r, e) on x.tg = seed_ids.telegram
on conflict (player_id) do update set racketid_rating = excluded.racketid_rating, pado_elo = excluded.pado_elo;

drop view seed_ids;
commit;

-- підсумок
select pl.telegram, round(s.sys, 2) as sys, s.letter, s.n,
       (select count(*) from public.skill_votes sv where sv.player_id = pl.id) as skill_votes,
       pr.is_admin, pr.pro_until > now() as pro
from public.players pl
join public.profiles pr on pr.id = pl.owner_id
left join lateral (
  select sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end) as sys,
         public.level_group(round(sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end))::int) as letter,
         count(*) as n
  from public.votes where player_id = pl.id
) s on true
where pl.is_test
order by sys desc;
