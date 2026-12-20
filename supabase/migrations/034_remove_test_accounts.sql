-- Тестові акаунти більше не потрібні (рішення 20.12.2026): прибираємо всіх qa_* і все, що з ними пов'язано.
-- Вхід під тестовим акаунтом (функція qa-login, «Суперадмін → Тестові акаунти») прибрано з коду.
-- Механізм прихованих тестових гравців (players.is_test, sees_test, test_isolation) лишається в базі без даних —
-- він нікому не заважає, а знадобиться, якщо колись знову будуть тестові дані.

begin;

create temp table qa_users on commit drop as
select id from public.profiles where is_test or telegram like 'qa\_%'
union
select id from auth.users where email like '%@qa.padel-lvl.app';

-- гравці каскадом забирають оцінки, журнал, навички, відгуки, позначки, зовнішні рейтинги, перегляди, картки
delete from public.players where is_test or telegram like 'qa\_%' or owner_id in (select id from qa_users);
delete from public.pro_subscriptions where user_id in (select id from qa_users);
delete from public.admin_grants where telegram like 'qa\_%';
delete from public.rate_hits where user_id in (select id from qa_users);
delete from public.events where role = 'test' or user_id in (select id from qa_users);
delete from public.events_daily where role = 'test';
-- користувачі каскадом забирають профілі, свої оцінки інших, сповіщення, замовлення оплат
delete from auth.users where id in (select id from qa_users);

commit;

select 'ok' as migration_034,
       (select count(*) from public.players where is_test) as test_players,
       (select count(*) from public.profiles where is_test or telegram like 'qa\_%') as test_profiles,
       (select count(*) from auth.users where email like '%@qa.padel-lvl.app') as test_users,
       (select count(*) from public.admin_grants where telegram like 'qa\_%') as test_grants,
       (select count(*) from public.events where role = 'test') as test_events;
