-- QA: super_2 (другий суперадмін qa_super_2). Розділ F, F-01…F-11. Мішені: qa_s2_*.
select qa.reset('super_2');

-- ---------- F-01: список адміністраторів ----------
do $$
begin
  perform qa.login('qa_super_2');
  perform qa.ok('super_2', 'F-01', qa.cnt($q$select * from public.superadmin_list_admins() where telegram in ('larin_dmytro', 'qa_super_2') and is_superadmin$q$) = 2,
    'обидва суперадміни в списку');
  perform qa.ok('super_2', 'F-01', qa.cnt($q$select * from public.superadmin_list_admins() where telegram in ('qa_admin_1', 'qa_admin_2') and not is_superadmin and has_profile$q$) = 2,
    'qa_admin_1, qa_admin_2 в списку');
  perform qa.logout();
  perform qa.login('qa_admin_1');
  perform qa.expect_error('super_2', 'F-01', 'select * from public.superadmin_list_admins()', 'суперадміністратора');
  perform qa.logout();
end $$;

-- ---------- F-02: адмін за ніком, що ще не входив ----------
do $$
declare u uuid;
begin
  perform qa.drop_user('qa_s2_future');
  delete from public.players where telegram = 'qa_s2_future';
  delete from public.admin_grants where telegram in ('qa_s2_future', 'qa_s2_x');
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-02', $q$select public.superadmin_add_admin('@qa_s2_future')$q$);
  perform qa.ok('super_2', 'F-02', qa.val($q$(select has_profile from public.superadmin_list_admins() where telegram = 'qa_s2_future')$q$) = 'false',
    'у списку, has_profile = false');
  perform qa.logout();
  u := qa.register('qa_s2_future', 'QA S2 Future');
  perform qa.ok('super_2', 'F-02', (select is_admin from public.profiles where id = u), 'після входу profiles.is_admin = true');
  perform qa.login('qa_s2_future');
  perform qa.ok('super_2', 'F-02', qa.val('public.is_admin()') = 'true', 'is_admin() від його імені');
  perform qa.ok('super_2', 'F-02', qa.val('public.is_superadmin()') = 'false', 'не суперадмін');
  perform qa.logout();
  perform qa.login('qa_super_2');
  perform qa.ok('super_2', 'F-02', qa.val($q$(select has_profile from public.superadmin_list_admins() where telegram = 'qa_s2_future')$q$) = 'true',
    'після входу has_profile = true');
  perform qa.logout();
end $$;

-- ---------- F-03…F-05: нормалізація та помилки ----------
do $$
begin
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-03', $q$select public.superadmin_add_admin('https://t.me/QA_S2_x')$q$);
  perform qa.expect_error('super_2', 'F-04', $q$select public.superadmin_add_admin('ab')$q$, 'Невірний');
  perform qa.expect_error('super_2', 'F-04', $q$select public.superadmin_add_admin('qa s2 bad')$q$, 'Невірний');
  perform qa.expect_error('super_2', 'F-04', $q$select public.superadmin_add_admin('qa-s2-dash')$q$, 'Невірний');
  perform qa.expect_error('super_2', 'F-04', $q$select public.superadmin_add_admin('')$q$, 'Невірний');
  perform qa.expect_error('super_2', 'F-05', $q$select public.superadmin_add_admin('larin_dmytro')$q$, 'Це суперадміністратор');
  perform qa.expect_error('super_2', 'F-05', $q$select public.superadmin_add_admin('@QA_SUPER_2')$q$, 'Це суперадміністратор');
  perform qa.logout();
  perform qa.ok('super_2', 'F-03', exists (select 1 from public.admin_grants where telegram = 'qa_s2_x'), 'збережено як qa_s2_x');
  perform qa.ok('super_2', 'F-04', not exists (select 1 from public.admin_grants where telegram in ('ab', 'qa s2 bad', 'qa-s2-dash', '', 'qa_s2_bad')),
    'невірні ніки не потрапили в admin_grants');
  perform qa.ok('super_2', 'F-05', not exists (select 1 from public.admin_grants where telegram in ('larin_dmytro', 'qa_super_2')),
    'суперадміни не в admin_grants');
end $$;

-- ---------- F-06: зняти адміна ----------
do $$
begin
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-06', $q$select public.superadmin_remove_admin('qa_s2_future')$q$);
  perform qa.expect_ok('super_2', 'F-06', $q$select public.superadmin_remove_admin('qa_s2_x')$q$);
  perform qa.ok('super_2', 'F-06', qa.cnt($q$select * from public.superadmin_list_admins() where telegram in ('qa_s2_future', 'qa_s2_x')$q$) = 0,
    'зникли зі списку');
  perform qa.logout();
  perform qa.ok('super_2', 'F-06', (select not is_admin from public.profiles where telegram = 'qa_s2_future'), 'profiles.is_admin = false');
  perform qa.ok('super_2', 'F-06', not exists (select 1 from public.admin_grants where telegram in ('qa_s2_future', 'qa_s2_x')), 'admin_grants очищено');
  perform qa.login('qa_s2_future');
  perform qa.ok('super_2', 'F-06', qa.val('public.is_admin()') = 'false', 'is_admin() від його імені = false');
  perform qa.expect_error('super_2', 'F-06', format('select public.add_flag(%L, %L)', (select id from public.players where telegram = 'qa_super_2'), 'over'),
    'адміністратор');
  perform qa.logout();
end $$;

-- ---------- F-07…F-10: промо-Pro ----------
do $$
declare
  pid uuid;
  u uuid;
  s1 bigint;
  s2 bigint;
begin
  pid := qa.fixture('qa_s2_pro', 'QA S2 Pro', 5::smallint, true);
  u := qa.uid('qa_s2_pro');

  -- F-07
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-07', $q$select public.superadmin_grant_pro('@qa_s2_pro', 30, 'QA S2 note')$q$);
  perform qa.expect_error('super_2', 'F-07', $q$select public.superadmin_grant_pro('qa_s2_nobody', 30, null)$q$, 'ще не входив');
  perform qa.expect_error('super_2', 'F-07', $q$select public.superadmin_grant_pro('qa_s2_pro', 0, null)$q$, 'Невірний строк');
  perform qa.logout();
  perform qa.ok('super_2', 'F-07', (select abs(extract(epoch from pro_until - (now() + interval '30 days'))) < 60 from public.profiles where id = u),
    'pro_until ≈ now + 30 днів: ' || (select pro_until::text from public.profiles where id = u));
  perform qa.login('qa_s2_pro');
  perform qa.ok('super_2', 'F-07', qa.val('public.is_pro()') = 'true', 'is_pro() = true');
  perform qa.ok('super_2', 'F-07', qa.cnt('select * from public.player_pro') > 1, 'бачить player_pro усіх гравців');
  perform qa.logout();
  perform qa.login('qa_admin_1');
  perform qa.expect_error('super_2', 'F-07', $q$select public.superadmin_grant_pro('qa_s2_pro', 30, null)$q$, 'суперадміністратора');
  perform qa.logout();

  -- F-08
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-08', $q$select public.superadmin_grant_pro('qa_s2_pro', 30, 'QA S2 note 2')$q$);
  perform qa.logout();
  perform qa.ok('super_2', 'F-08', (select abs(extract(epoch from pro_until - (now() + interval '60 days'))) < 60 from public.profiles where id = u),
    'pro_until ≈ now + 60 днів: ' || (select pro_until::text from public.profiles where id = u));
  select id into s1 from public.pro_subscriptions where user_id = u order by ends_at limit 1;
  select id into s2 from public.pro_subscriptions where user_id = u order by ends_at desc limit 1;
  perform qa.ok('super_2', 'F-08', (select starts_at from public.pro_subscriptions where id = s2) = (select ends_at from public.pro_subscriptions where id = s1),
    'друга підписка починається з кінця першої');

  -- F-09
  perform qa.login('qa_super_2');
  perform qa.ok('super_2', 'F-09', qa.cnt($q$select * from public.superadmin_list_pro() where telegram = 'qa_s2_pro' and source = 'promo'$q$) = 2,
    '2 підписки promo для qa_s2_pro');
  perform qa.ok('super_2', 'F-09', qa.cnt(format($q$select * from public.superadmin_list_pro() where id = %s and note = 'QA S2 note' and player_id = %L$q$, s1, pid)) = 1,
    'нотатка й player_id');
  perform qa.logout();
  perform qa.login('qa_admin_1');
  perform qa.expect_error('super_2', 'F-09', 'select * from public.superadmin_list_pro()', 'суперадміністратора');
  perform qa.logout();

  -- F-10
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-10', format('select public.superadmin_revoke_pro(%s)', s2));
  perform qa.logout();
  perform qa.ok('super_2', 'F-10', (select abs(extract(epoch from pro_until - (now() + interval '30 days'))) < 60 from public.profiles where id = u),
    'після відкликання другої pro_until ≈ +30 днів');
  perform qa.login('qa_super_2');
  perform qa.expect_ok('super_2', 'F-10', format('select public.superadmin_revoke_pro(%s)', s1));
  perform qa.ok('super_2', 'F-10', qa.cnt($q$select * from public.superadmin_list_pro() where telegram = 'qa_s2_pro'$q$) = 0, 'зникло зі списку Pro');
  perform qa.logout();
  perform qa.ok('super_2', 'F-10', (select pro_until is null from public.profiles where id = u), 'pro_until = null');
  perform qa.login('qa_s2_pro');
  perform qa.ok('super_2', 'F-10', qa.val('public.is_pro()') = 'false', 'is_pro() = false');
  perform qa.expect_error('super_2', 'F-10', format('select * from public.player_voters(%L)', pid), 'Pro');
  perform qa.ok('super_2', 'F-10', qa.cnt(format('select * from public.player_pro where player_id <> %L', pid)) = 0, 'player_pro: чужих рядків не видно');
  perform qa.logout();
  perform qa.login('qa_admin_1');
  perform qa.expect_error('super_2', 'F-10', format('select public.superadmin_revoke_pro(%s)', s1), 'суперадміністратора');
  perform qa.logout();
end $$;

-- ---------- F-11: суперадмін голосує й ставить позначку як адміністратор ----------
do $$
declare
  target uuid;
  me uuid;
  sys numeric;
begin
  -- Голоси прибираємо окремо: каскадне видалення гравця/користувача з голосами падає (див. X-01).
  delete from public.votes
  where player_id in (select id from public.players where telegram in ('qa_s2_target', 'qa_s2_voter', 'qa_s2_del'))
     or voter_id in (select id from public.profiles where telegram in ('qa_s2_target', 'qa_s2_voter'));
  target := qa.fixture('qa_s2_target', 'QA S2 Target', 4::smallint, true);
  perform qa.fixture('qa_s2_voter', 'QA S2 Voter', 5::smallint, true);
  me := qa.uid('qa_super_2');

  perform qa.login('qa_s2_voter');
  perform qa.expect_ok('super_2', 'F-11', format('select public.cast_vote(%L, 3::smallint)', target));
  perform qa.logout();
  perform qa.login('qa_super_2');
  perform qa.ok('super_2', 'F-11', qa.val('public.is_admin()') = 'true', 'is_admin() суперадміна = true');
  perform qa.expect_ok('super_2', 'F-11', format('select public.cast_vote(%L, 6::smallint)', target));
  perform qa.expect_ok('super_2', 'F-11', format('select public.add_flag(%L, %L)', target, 'over'));
  perform qa.ok('super_2', 'F-11', qa.cnt(format($q$select * from public.player_flags_public where player_id = %L and direction = 'over' and admins = 1 and severity = 'yellow' and mine$q$, target)) = 1,
    'позначка: admins=1, yellow, mine');
  perform qa.expect_error('super_2', 'F-11', format('select public.add_flag(%L, %L)', (select id from public.players where owner_id = me), 'under'), 'Собі');
  perform qa.logout();

  perform qa.ok('super_2', 'F-11', (select is_admin from public.votes where player_id = target and voter_id = me), 'votes.is_admin = true');
  select (community_avg * community_count * 1 + admin_avg * admin_count * 2) / (community_count * 1 + admin_count * 2) into sys
  from public.player_stats where player_id = target;
  perform qa.ok('super_2', 'F-11', (select community_count = 1 and admin_count = 1 and admin_avg = 6 and community_avg = 3 from public.player_stats where player_id = target),
    'player_stats: community 1×3, admin 1×6');
  perform qa.ok('super_2', 'F-11', sys = 5, 'вага 2 (як score.ts): (3 + 6·2) / 3 = ' || sys::text);
  perform qa.ok('super_2', 'F-11', (select count(*) = 1 from public.player_flags where player_id = target and admin_id = me and removed_at is null), 'позначка в player_flags');
end $$;

-- ---------- X-01 (додатково): видалення гравця, за якого голосували ----------
-- Каскад players → votes запускає тригер votes_log (AFTER DELETE), який пише vote_events з player_id уже видаленого гравця.
do $$
declare d uuid;
begin
  d := qa.fixture('qa_s2_del', 'QA S2 Del', null, false);
  perform qa.login('qa_s2_voter');
  perform public.cast_vote(d, 5::smallint);
  perform qa.logout();
  perform qa.expect_ok('super_2', 'X-01', format('delete from public.players where id = %L', d));
  delete from public.votes where player_id = d;
  delete from public.players where id = d;
end $$;

-- ---------- Прибирання: жодних адмінок qa_s2_* ----------
do $$
declare t text;
begin
  perform qa.login('qa_super_2');
  for t in select g.telegram from public.superadmin_list_admins() g where g.telegram like 'qa\_s2\_%' loop
    perform public.superadmin_remove_admin(t);
  end loop;
  perform qa.logout();
  perform qa.ok('super_2', 'cleanup', not exists (select 1 from public.admin_grants where telegram like 'qa\_s2\_%')
    and not exists (select 1 from public.profiles where telegram like 'qa\_s2\_%' and is_admin), 'адмінок qa_s2_* не лишилось');
end $$;

select qa.report('super_2');
