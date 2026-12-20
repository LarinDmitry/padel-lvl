-- Прибрати тестові дані після перевірки рейтингу (2026-12-20_test_rank_seed.sql).
-- Повертає стан «до тесту»: рольові акаунти qa_free_1 / qa_pro_1 / qa_admin_1 залишаються чистими — без гравців, Pro й прав адміністратора;
-- акаунти qa_*_2 видаляються повністю. Реальних даних не торкається.
-- Після запуску видалити вручну папку photos/test/ у Dashboard → Storage (через SQL файли Storage не видаляються).

begin;
delete from public.players where is_test; -- каскадом: оцінки, журнал, навички, відгуки, позначки, зовнішні рейтинги, картки
delete from public.pro_subscriptions where user_id in (select id from public.profiles where is_test); -- тригер pro_sync знімає Pro
delete from public.admin_grants where telegram like 'qa\_%';
update public.profiles set is_admin = is_admin where is_test; -- перерахувати тригером
delete from auth.users where email in ('qa_free_2@qa.padel-lvl.app', 'qa_pro_2@qa.padel-lvl.app', 'qa_admin_2@qa.padel-lvl.app');
commit;

select (select count(*) from public.players where is_test) as test_players,
       (select string_agg(telegram || ' adm=' || is_admin || ' pro=' || coalesce(pro_until > now(), false), ', ' order by telegram)
        from public.profiles where is_test) as test_profiles;
