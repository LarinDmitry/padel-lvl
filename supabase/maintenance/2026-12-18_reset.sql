-- Разове очищення бази 18.12.2026 (рішення власника): усі тестові дані видаляються,
-- лишається тільки суперадмін @larin_dmytro і його картка гравця (ім'я, фото, самооцінка, свої навички,
-- зовнішні рейтинги, голос). Видаляються всі оцінки, навички від інших, відгуки, позначки, історія рівня,
-- список адміністраторів, Pro-підписки, платежі й замовлення. Стоп-слова лишаються.
-- Знімок не робився (рішення власника: у базі були лише тестові дані).
-- Після очищення створюються 3 тестові акаунти (видно лише суперадміну й одне одному).
-- Виконано після міграції 022. Файли видалених користувачів у Storage видалено вручну в Dashboard
-- (SQL-видалення зі storage.objects заборонене).

begin;

-- ---------- QA-харнес (SQL-імперсонація) більше не потрібен ----------
drop schema if exists qa cascade;

-- ---------- дані ----------
-- спершу оцінки (тригер журналу пише у vote_events), потім сам журнал
delete from public.votes;
delete from public.vote_events;
delete from public.skill_votes;
delete from public.player_comments;
delete from public.player_flags;
delete from public.payments;
delete from public.payment_orders;
delete from public.pro_subscriptions;
delete from public.admin_grants;

delete from public.players where id <> '13d159d1-e6f9-4cc2-9b40-8494a0259b4d';
delete from auth.users where id <> 'f9e3bdd6-cca6-4a74-bb7d-e07d6d5b0ac0';
update public.profiles set pro_until = null, is_admin = is_admin; -- is_admin перерахує тригер (суперадмін лишається адміном)
-- у суперадміна немає профілю в Racket ID
update public.player_pro set racketid_rating = null where player_id = '13d159d1-e6f9-4cc2-9b40-8494a0259b4d';

-- ---------- 3 тестові акаунти ----------
with t (n, tg, name, lvl) as (values
  (1, 'qa_free_1',  'Тест Free',  4),
  (2, 'qa_pro_1',   'Тест Pro',   5),
  (3, 'qa_admin_1', 'Тест Admin', 6)),
u as (
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
                          phone_change, phone_change_token, reauthentication_token)
  select ('00000000-0000-4000-c000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         tg || '@qa.padel-lvl.app', now(), '{"provider":"email","providers":["email"]}', '{"test":true,"qa":true}', now(), now(),
         '', '', '', '', '', '', '', ''
  from t returning id)
insert into public.profiles (id, telegram_id, telegram, display_name, is_test)
select ('00000000-0000-4000-c000-00000000000' || n)::uuid, -(200 + n), tg, name, true from t;

insert into public.admin_grants (telegram) values ('qa_admin_1');
update public.profiles set is_admin = is_admin where telegram = 'qa_admin_1';

insert into public.pro_subscriptions (user_id, source, ends_at, note)
values ('00000000-0000-4000-c000-000000000002', 'test', now() + interval '10 years', 'тестовий акаунт');

-- картки гравців (фото — заглушка з картки суперадміна)
insert into public.players (full_name, telegram, photo_url, city, gender, self_level, owner_id, created_by, is_test)
select t.name, t.tg, src.photo_url, 'Київ', 'm', t.lvl, ('00000000-0000-4000-c000-00000000000' || t.n)::uuid,
       ('00000000-0000-4000-c000-00000000000' || t.n)::uuid, true
from (values (1, 'qa_free_1', 'Тест Free', 4), (2, 'qa_pro_1', 'Тест Pro', 5), (3, 'qa_admin_1', 'Тест Admin', 6)) t (n, tg, name, lvl)
cross join (select photo_url from public.players where id = '13d159d1-e6f9-4cc2-9b40-8494a0259b4d') src;

commit;
