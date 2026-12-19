-- Тестові дані (18.12.2026): бачать лише тестові акаунти й суперадмін.
-- 3 рольові акаунти (qa_free_1 / qa_pro_1 / qa_admin_1) + 3 допоміжні гравці qa_fx_1..3 (без входу),
-- аватари-літери в Storage photos/test/, оцінки з історією за 3 тижні, навички, відгуки, позначка, зовнішні рейтинги.
-- 18.12.2026 після перевірки все це видалено (тестові акаунти залишено чистими, Pro й права адмінів знято).
-- Скрипт — на випадок, якщо знову знадобляться дані для перевірки. Повторний запуск безпечний: спершу все тестове (крім самих рольових акаунтів) видаляється.

begin;

-- ---------- очищення минулих тестових даних ----------
delete from public.votes where player_id in (select id from public.players where is_test);
delete from public.vote_events where player_id in (select id from public.players where is_test);
delete from public.skill_votes where player_id in (select id from public.players where is_test);
delete from public.player_comments where player_id in (select id from public.players where is_test);
delete from public.player_flags where player_id in (select id from public.players where is_test);
delete from auth.users where email like 'qa_fx_%@qa.padel-lvl.app';

-- ---------- допоміжні гравці ----------
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
                        phone_change, phone_change_token, reauthentication_token)
select ('00000000-0000-4000-c000-00000000001' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'qa_fx_' || n || '@qa.padel-lvl.app', now(), '{"provider":"email","providers":["email"]}', '{"test":true,"qa":true}', now(), now(),
       '', '', '', '', '', '', '', ''
from generate_series(1, 3) n;

insert into public.profiles (id, telegram_id, telegram, display_name, is_test)
select ('00000000-0000-4000-c000-00000000001' || n)::uuid, -(210 + n), 'qa_fx_' || n, 'Тест Гравець ' || n, true
from generate_series(1, 3) n;

insert into public.players (full_name, telegram, photo_url, city, gender, self_level, owner_id, created_by, is_test)
select 'Тест ' || (array['Перший', 'Другий', 'Третій'])[t.n], 'qa_fx_' || t.n, -- ім'я: «Прізвище Ім'я», лише літери (міграція 024)
       'https://ukqflzakelwvxioghlsg.supabase.co/storage/v1/object/public/photos/test/qa_fx_' || t.n || '.webp',
       t.city, t.g, t.lvl, ('00000000-0000-4000-c000-00000000001' || t.n)::uuid, ('00000000-0000-4000-c000-00000000001' || t.n)::uuid, true
from (values (1, 3, 'Київська область', 'm'), (2, 6, 'Львівська область', 'f'), (3, 8, 'Одеська область', 'm')) t (n, lvl, city, g);

-- аватари рольових гравців — літери замість фото
update public.players set photo_url = 'https://ukqflzakelwvxioghlsg.supabase.co/storage/v1/object/public/photos/test/' || telegram || '.webp'
where telegram in ('qa_free_1', 'qa_pro_1', 'qa_admin_1');

-- ---------- оцінки рівня з історією ----------
-- (гравець, хто оцінив, рівень 1–9, скільки днів тому); останній запис пари = поточна оцінка
create temp table seed_votes (target text, voter text, level smallint, days int) on commit drop;
insert into seed_votes values
  ('qa_pro_1', 'qa_fx_1', 4, 21), ('qa_pro_1', 'qa_fx_2', 5, 21), ('qa_pro_1', 'qa_admin_1', 6, 14), ('qa_pro_1', 'qa_free_1', 5, 10),
  ('qa_pro_1', 'qa_fx_1', 5, 6), ('qa_pro_1', 'qa_fx_3', 6, 3), ('qa_pro_1', 'qa_free_1', 6, 1),
  ('qa_free_1', 'qa_fx_2', 3, 18), ('qa_free_1', 'qa_pro_1', 4, 12), ('qa_free_1', 'qa_admin_1', 3, 8), ('qa_free_1', 'qa_fx_3', 4, 4),
  ('qa_free_1', 'qa_fx_1', 4, 2),
  ('qa_admin_1', 'qa_free_1', 6, 15), ('qa_admin_1', 'qa_pro_1', 7, 9), ('qa_admin_1', 'qa_fx_1', 6, 5), ('qa_admin_1', 'qa_fx_2', 7, 2),
  ('qa_fx_1', 'qa_pro_1', 3, 10), ('qa_fx_1', 'qa_admin_1', 3, 7), ('qa_fx_1', 'qa_free_1', 4, 3),
  ('qa_fx_2', 'qa_pro_1', 5, 12), ('qa_fx_2', 'qa_free_1', 6, 6), ('qa_fx_2', 'qa_admin_1', 5, 1),
  ('qa_fx_3', 'qa_free_1', 5, 14), ('qa_fx_3', 'qa_pro_1', 5, 9), ('qa_fx_3', 'qa_admin_1', 4, 4), ('qa_fx_3', 'qa_fx_1', 5, 2);

create temp view seed_ids as
select pl.telegram, pl.id as player_id, pr.id as user_id, pr.is_admin
from public.players pl join public.profiles pr on pr.id = pl.owner_id
where pl.is_test;

insert into public.votes (player_id, voter_id, level, is_admin, created_at, updated_at)
select distinct on (t.player_id, v.user_id) t.player_id, v.user_id, s.level, v.is_admin,
       now() - s.days * interval '1 day', now() - s.days * interval '1 day'
from seed_votes s join seed_ids t on t.telegram = s.target join seed_ids v on v.telegram = s.voter
order by t.player_id, v.user_id, s.days asc;

-- журнал історії: замість записів «зараз» від тригера — дати зі сценарію
delete from public.vote_events where player_id in (select id from public.players where is_test);
insert into public.vote_events (player_id, voter_id, level, is_admin, at)
select t.player_id, v.user_id, s.level, v.is_admin, now() - s.days * interval '1 day' - (random() * interval '6 hours')
from seed_votes s join seed_ids t on t.telegram = s.target join seed_ids v on v.telegram = s.voter;

-- ---------- навички ----------
insert into public.player_self_skills (player_id, attack, defense, technique, tactics, speed, mental)
select player_id, a, d, te, ta, sp, m
from seed_ids join (values
  ('qa_free_1', 4, 5, 4, 3, 6, 5), ('qa_pro_1', 6, 6, 7, 6, 5, 7), ('qa_admin_1', 7, 6, 7, 8, 6, 7),
  ('qa_fx_1', 3, 4, 3, 3, 5, 4), ('qa_fx_2', 6, 7, 6, 6, 7, 5), ('qa_fx_3', 9, 8, 9, 8, 8, 9)
) x (tg, a, d, te, ta, sp, m) on x.tg = seed_ids.telegram
on conflict (player_id) do update set attack = excluded.attack, defense = excluded.defense, technique = excluded.technique,
  tactics = excluded.tactics, speed = excluded.speed, mental = excluded.mental, updated_at = now();

insert into public.skill_votes (player_id, voter_id, attack, defense, technique, tactics, speed, mental)
select t.player_id, v.user_id, a, d, te, ta, sp, m
from (values
  ('qa_pro_1', 'qa_fx_1', 6, 5, 6, 5, 6, 6), ('qa_pro_1', 'qa_admin_1', 7, 6, 6, 6, 5, 5), ('qa_pro_1', 'qa_free_1', 6, 7, 6, 5, 5, 6),
  ('qa_free_1', 'qa_pro_1', 4, 4, 3, 3, 5, 4), ('qa_free_1', 'qa_fx_2', 3, 4, 4, 3, 6, 4),
  ('qa_admin_1', 'qa_free_1', 6, 7, 7, 7, 6, 6), ('qa_admin_1', 'qa_pro_1', 7, 6, 8, 7, 6, 7),
  ('qa_fx_3', 'qa_admin_1', 5, 5, 6, 4, 6, 4), ('qa_fx_3', 'qa_free_1', 6, 5, 5, 5, 6, 5), ('qa_fx_3', 'qa_pro_1', 5, 6, 5, 5, 5, 4)
) x (target, voter, a, d, te, ta, sp, m)
join seed_ids t on t.telegram = x.target join seed_ids v on v.telegram = x.voter;

-- ---------- відгуки ----------
insert into public.player_comments (player_id, author_id, body, created_at, updated_at)
select t.player_id, v.user_id, x.body, now() - x.days * interval '1 day', now() - x.days * interval '1 day'
from (values
  ('qa_pro_1', 'qa_fx_1', 'Дуже стабільний біля сітки, рідко помиляється на воллеях.', 6),
  ('qa_pro_1', 'qa_fx_2', 'Гарно читає гру, але на задній лінії інколи поспішає.', 5),
  ('qa_pro_1', 'qa_free_1', 'Приємний партнер, завжди підказує під час розіграшу.', 1),
  ('qa_free_1', 'qa_pro_1', 'Швидкий, але техніку удару ще треба допрацювати.', 12),
  ('qa_free_1', 'qa_admin_1', 'На турнірі C грав упевнено, рівень відповідає.', 8),
  ('qa_fx_3', 'qa_admin_1', 'Заявляється в B+, а грає на рівні C+. Самооцінка явно завищена.', 4),
  ('qa_fx_3', 'qa_fx_2', 'Сильна подача, решта — середня.', 3),
  ('qa_admin_1', 'qa_free_1', 'Тактично дуже грамотний гравець.', 15)
) x (target, voter, body, days)
join seed_ids t on t.telegram = x.target join seed_ids v on v.telegram = x.voter;

-- ---------- позначка адміністратора: завищує рівень ----------
insert into public.player_flags (player_id, severity, direction, admin_id, created_at)
select t.player_id, 'yellow', 'over', v.user_id, now() - interval '4 days'
from seed_ids t, seed_ids v where t.telegram = 'qa_fx_3' and v.telegram = 'qa_admin_1';

-- ---------- зовнішні рейтинги (ручні поля) ----------
insert into public.player_pro (player_id, racketid_rating, pado_elo)
select player_id, r, e from seed_ids join (values ('qa_pro_1', 1650.0, 1420), ('qa_free_1', 1210.0, null), ('qa_fx_3', null, 2100))
  x (tg, r, e) on x.tg = seed_ids.telegram
on conflict (player_id) do update set racketid_rating = excluded.racketid_rating, pado_elo = excluded.pado_elo;

drop view seed_ids;
commit;
