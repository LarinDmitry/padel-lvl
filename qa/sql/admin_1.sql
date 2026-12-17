-- QA admin_1 (qa_admin_1: адміністратор без Pro). Кейси E-01…E-11, E-16.
-- Мішені: qa_a1_target (гравець зі своїм акаунтом — позначки, голоси, редагування),
--         qa_a1_helper (Free-помічник з профілем: голос і відгук),
--         qa_a1_unowned, qa_a1_unowned2 (внесені гравці без власника й без автора),
--         qa_a1_victim (адмін + Pro, на ньому перевіряємо, що адмін не викликає superadmin_*).
-- Помічники для E-04: qa_admin_2 і qa_super_2 ставлять позначку лише на qa_a1_target.
-- Для E-06: qa_free_1 і qa_pro_1 лише викликають add_flag (виклик має впасти).

select qa.reset('admin_1');
delete from public.admin_grants where telegram = 'qa_a1_newadm';
-- Голоси мішеней окремо не видаляємо: qa.fixture видаляє гравців/користувачів із голосами
-- (перевірка виправлення votes_log, 016_qa_fixes.sql).

-- ===== Підготовка =====
do $$
declare
  t uuid; v uuid;
begin
  t := qa.fixture('qa_a1_target',  'QA A1 Target',  5::smallint, true);
  perform qa.fixture('qa_a1_helper',  'QA A1 Helper',  4::smallint, true);
  perform qa.fixture('qa_a1_unowned', 'QA A1 Unowned', null, false);
  perform qa.fixture('qa_a1_victim',  'QA A1 Victim',  3::smallint, true);
  -- victim: адмін і Pro (для E-16)
  insert into public.admin_grants (telegram) values ('qa_a1_victim') on conflict do nothing;
  update public.profiles set is_admin = true where telegram = 'qa_a1_victim';
  perform public.pro_add(qa.uid('qa_a1_victim'), 'test', 30, 'qa_a1', null);

  -- власник мішені заповнює посилання (для E-07 і E-10)
  perform qa.login('qa_a1_target');
  perform qa.expect_ok('admin_1', 'pre links (owner)',
    format('select public.save_player_links(%L, %L, %L, 5.5, 1200)', t, 'R1234567', 'https://dropball.app/player/qa_a1_old'));
  perform qa.logout();

  perform qa.login('qa_admin_1');
  perform qa.ok('admin_1', 'pre', public.is_admin() and not public.is_pro() and not public.is_superadmin(),
    'qa_admin_1: is_admin = ' || public.is_admin() || ', is_pro = ' || public.is_pro() || ', is_superadmin = ' || public.is_superadmin());
  perform qa.logout();
end $$;

-- ===== E-01…E-06: позначки адміністраторів =====
do $$
declare
  t  uuid := (select id from public.players where telegram = 'qa_a1_target');
  me uuid := (select id from public.players where owner_id = qa.uid('qa_admin_1'));
  fs text;
  r  text;
  n  int;
begin
  fs := format('select string_agg(direction || '':'' || admins || '':'' || severity || '':'' || mine, '','' order by direction) from public.player_flags_public where player_id = %L', t);

  -- E-01
  perform qa.login('qa_admin_1');
  perform qa.expect_ok('admin_1', 'E-01 add_flag', format('select public.add_flag(%L, %L)', t, 'over'));
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-01', r = 'over:1:yellow:true', 'direction:admins:severity:mine = ' || coalesce(r, 'null'));

  -- E-02
  perform qa.expect_error('admin_1', 'E-02', format('select public.add_flag(%L, %L)', me, 'over'), 'позначку поставити');

  -- E-03
  perform qa.expect_ok('admin_1', 'E-03 add_flag under', format('select public.add_flag(%L, %L)', t, 'under'));
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-03 view', r = 'under:1:yellow:true', 'direction:admins:severity:mine = ' || coalesce(r, 'null'));
  perform qa.logout();
  n := (select count(*) from public.player_flags where player_id = t and admin_id = qa.uid('qa_admin_1') and removed_at is null);
  perform qa.ok('admin_1', 'E-03 table', n = 1, 'активних позначок від qa_admin_1 = ' || n);

  -- E-04: три різні адміни ставлять 'over'
  perform qa.login('qa_admin_1');
  perform qa.expect_ok('admin_1', 'E-04 admin_1 over', format('select public.add_flag(%L, %L)', t, 'over'));
  perform qa.logout();
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_1', 'E-04 admin_2 over', format('select public.add_flag(%L, %L)', t, 'over'));
  perform qa.logout();
  perform qa.login('qa_super_2');
  perform qa.expect_ok('admin_1', 'E-04 super_2 over', format('select public.add_flag(%L, %L)', t, 'over'));
  perform qa.logout();
  perform qa.login('qa_admin_1');
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-04', r = 'over:3:red:true', 'direction:admins:severity:mine = ' || coalesce(r, 'null'));

  -- E-05: admin_1 знімає свою
  perform qa.expect_ok('admin_1', 'E-05 remove_my_flag', format('select public.remove_my_flag(%L)', t));
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-05 view', r = 'over:2:yellow:false', 'direction:admins:severity:mine = ' || coalesce(r, 'null'));
  perform qa.logout();
  r := (select string_agg(pr.telegram, ',' order by pr.telegram) from public.player_flags f join public.profiles pr on pr.id = f.admin_id
        where f.player_id = t and f.removed_at is null);
  perform qa.ok('admin_1', 'E-05 table', r = 'qa_admin_2,qa_super_2', 'активні позначки від: ' || coalesce(r, 'null'));

  -- E-06: Free / Pro викликають add_flag
  perform qa.login('qa_free_1');
  perform qa.expect_error('admin_1', 'E-06 free add_flag', format('select public.add_flag(%L, %L)', t, 'under'), 'адміністратор');
  perform qa.expect_error('admin_1', 'E-06 free remove_my_flag', format('select public.remove_my_flag(%L)', t), 'адміністратор');
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-06 free sees flags', r is null, 'Free бачить у player_flags_public: ' || coalesce(r, 'нічого'));
  perform qa.logout();
  perform qa.login('qa_pro_1');
  perform qa.expect_error('admin_1', 'E-06 pro add_flag', format('select public.add_flag(%L, %L)', t, 'under'), 'адміністратор');
  r := qa.val(fs);
  perform qa.ok('admin_1', 'E-06 pro sees flags', r = 'over:2:yellow:false', 'Pro бачить: ' || coalesce(r, 'null'));
  perform qa.logout();
  r := (select string_agg(pr.telegram || ':' || f.direction, ',' order by pr.telegram) from public.player_flags f join public.profiles pr on pr.id = f.admin_id
        where f.player_id = t and f.removed_at is null);
  perform qa.ok('admin_1', 'E-06 state', r = 'qa_admin_2:over,qa_super_2:over', 'стан після викликів Free/Pro: ' || coalesce(r, 'null'));
end $$;

-- ===== E-07, E-08: адмін без Pro =====
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_a1_target');
  n bigint;
begin
  -- відгук від помічника
  perform qa.login('qa_a1_helper');
  perform qa.expect_ok('admin_1', 'E-08 pre comment (helper)', format('select public.save_comment(%L, %L)', t, 'QA A1: впевнений гравець біля сітки'));
  perform qa.logout();

  perform qa.login('qa_admin_1');
  -- E-07
  n := qa.cnt(format('select * from public.player_pro where player_id = %L', t));
  perform qa.ok('admin_1', 'E-07 player_pro', n = 0, 'player_pro чужого гравця (рядок існує): рядків = ' || n);
  n := qa.cnt('select * from public.player_pro p join public.players pl on pl.id = p.player_id where pl.owner_id is distinct from auth.uid()');
  perform qa.ok('admin_1', 'E-07 player_pro all', n = 0, 'player_pro усіх чужих: рядків = ' || n);
  perform qa.expect_error('admin_1', 'E-07 player_voters', format('select * from public.player_voters(%L)', t), 'pro');
  perform qa.expect_error('admin_1', 'E-07 player_level_history', format('select * from public.player_level_history(%L)', t), 'pro');
  perform qa.expect_error('admin_1', 'E-07 player_skills', format('select * from public.player_skills(%L)', t), 'pro');
  -- E-08
  n := qa.cnt(format('select * from public.player_flags_public where player_id = %L', t));
  perform qa.ok('admin_1', 'E-08 flags', n = 1, 'player_flags_public: рядків = ' || n);
  n := qa.cnt(format('select * from public.player_comments_list(%L)', t));
  perform qa.ok('admin_1', 'E-08 comments', n = 1, 'player_comments_list: рядків = ' || n);
  perform qa.logout();
end $$;

-- ===== E-09: вага голосу адміна =====
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_a1_target');
  r text;
begin
  perform qa.login('qa_a1_helper');
  perform qa.expect_ok('admin_1', 'E-09 helper vote', format('select public.cast_vote(%L, 4::smallint)', t));
  perform qa.logout();
  perform qa.login('qa_admin_1');
  perform qa.expect_ok('admin_1', 'E-09 admin vote', format('select public.cast_vote(%L, 6::smallint)', t));
  r := qa.val(format('select is_admin from public.votes where player_id = %L and voter_id = auth.uid()', t));
  perform qa.ok('admin_1', 'E-09 votes.is_admin', r = 'true', 'votes.is_admin = ' || coalesce(r, 'null'));
  r := qa.val(format('select votes_count || '','' || admin_count || '','' || admin_avg || '','' || community_count || '','' || community_avg from public.player_stats where player_id = %L', t));
  perform qa.ok('admin_1', 'E-09 stats', r = '2,1,6.00,1,4.00', 'votes_count,admin_count,admin_avg,community_count,community_avg = ' || coalesce(r, 'null'));
  perform qa.logout();
  r := (select string_agg(level || ':' || is_admin, ',') from public.vote_events where player_id = t and voter_id = qa.uid('qa_admin_1'));
  perform qa.ok('admin_1', 'E-09 vote_events', r = '6:true', 'vote_events від qa_admin_1: ' || coalesce(r, 'null'));
end $$;

-- ===== E-10, E-11: редагування чужих профілів =====
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_a1_target');
  u uuid := (select id from public.players where telegram = 'qa_a1_unowned');
  r text;
begin
  perform qa.login('qa_admin_1');
  -- E-10: ім'я, місто
  perform qa.expect_ok('admin_1', 'E-10 name', format('update public.players set full_name = %L, city = %L where id = %L', 'QA A1 Target Edited', 'Львів', t));
  r := qa.val(format('select full_name || ''/'' || city from public.players where id = %L', t));
  perform qa.ok('admin_1', 'E-10 name saved', r = 'QA A1 Target Edited/Львів', 'ім''я/місто = ' || coalesce(r, 'null'));
  -- E-10: Telegram зареєстрованого гравця (змінюємо й повертаємо)
  perform qa.expect_ok('admin_1', 'E-10 telegram', format('update public.players set telegram = %L where id = %L', 'qa_a1_target_tg', t));
  r := qa.val(format('select telegram from public.players where id = %L', t));
  perform qa.ok('admin_1', 'E-10 telegram saved', r = 'qa_a1_target_tg', 'telegram = ' || coalesce(r, 'null'));
  perform qa.expect_ok('admin_1', 'E-10 telegram revert', format('update public.players set telegram = %L where id = %L', 'qa_a1_target', t));
  -- E-10: перезапис заповнених посилань
  perform qa.expect_ok('admin_1', 'E-10 links owned',
    format('select public.save_player_links(%L, %L, %L, 6.5, 1300)', t, 'R7654321', 'https://dropball.app/player/qa_a1_new'));
  perform qa.expect_ok('admin_1', 'E-10 links unowned (fill)',
    format('select public.save_player_links(%L, %L, %L, 4.5, 1000)', u, 'R1111111', 'https://dropball.app/player/qa_a1_u1'));
  perform qa.expect_ok('admin_1', 'E-10 links unowned (overwrite)',
    format('select public.save_player_links(%L, %L, %L, 4.0, 900)', u, 'R2222222', 'https://dropball.app/player/qa_a1_u2'));
  perform qa.logout();
  r := (select rankedin_id || ',' || dropball_url || ',' || racketid_rating || ',' || pado_elo from public.player_pro where player_id = t);
  perform qa.ok('admin_1', 'E-10 links owned saved', r = 'R7654321,https://dropball.app/player/qa_a1_new,6.50,1300', 'player_pro мішені = ' || coalesce(r, 'null'));
  r := (select rankedin_id || ',' || dropball_url || ',' || racketid_rating || ',' || pado_elo from public.player_pro where player_id = u);
  perform qa.ok('admin_1', 'E-10 links unowned saved', r = 'R2222222,https://dropball.app/player/qa_a1_u2,4.00,900', 'player_pro внесеного = ' || coalesce(r, 'null'));

  -- E-11: чужа самооцінка
  perform qa.login('qa_admin_1');
  perform qa.expect_error('admin_1', 'E-11 owned', format('update public.players set self_level = 2 where id = %L', t), 'амооцінк');
  perform qa.expect_error('admin_1', 'E-11 owned + name', format('update public.players set self_level = 9, full_name = %L where id = %L', 'QA hack', t), 'амооцінк');
  perform qa.expect_error('admin_1', 'E-11 unowned', format('update public.players set self_level = 3 where id = %L', u), 'амооцінк');
  perform qa.logout();
  r := (select coalesce(self_level::text, 'null') || '/' || full_name from public.players where id = t);
  perform qa.ok('admin_1', 'E-11 state', r = '5/QA A1 Target Edited', 'самооцінка/ім''я мішені = ' || coalesce(r, 'null'));
  r := (select coalesce(self_level::text, 'null') from public.players where id = u);
  perform qa.ok('admin_1', 'E-11 state unowned', r = 'null', 'самооцінка внесеного = ' || r);
end $$;

-- ===== E-10x: побічна знахідка — save_player_links для гравця без власника й без автора (created_by = null) =====
-- Перевірка прав у save_player_links: not (owner_id = uid or (owner_id is null and created_by = uid) or is_pro())
-- при owner_id = null і created_by = null дає not (null) = null → виняток не кидається, тож пройде будь-хто з входом.
do $$
declare
  w uuid;
  r text;
begin
  w := qa.fixture('qa_a1_unowned2', 'QA A1 Unowned 2', null, false);
  perform qa.login('qa_a1_helper');
  perform qa.expect_error('admin_1', 'E-10x Free save_player_links (без власника й автора)',
    format('select public.save_player_links(%L, %L, null, null, null)', w, 'R3333333'), 'прав');
  perform qa.logout();
  r := (select rankedin_id from public.player_pro where player_id = w);
  perform qa.ok('admin_1', 'E-10x state', r is null, 'player_pro.rankedin_id після виклику Free = ' || coalesce(r, 'null'));
end $$;

-- ===== E-16: суперадмін-функції заборонені =====
do $$
declare
  sub bigint := (select id from public.pro_subscriptions where user_id = qa.uid('qa_a1_victim') and revoked_at is null order by id desc limit 1);
  r text;
begin
  perform qa.login('qa_admin_1');
  perform qa.ok('admin_1', 'E-16 is_superadmin', not public.is_superadmin(), 'is_superadmin() = ' || public.is_superadmin());
  perform qa.expect_error('admin_1', 'E-16 list_admins', 'select * from public.superadmin_list_admins()', 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 add_admin', format('select public.superadmin_add_admin(%L)', 'qa_a1_newadm'), 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 remove_admin', format('select public.superadmin_remove_admin(%L)', 'qa_a1_victim'), 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 grant_pro', format('select public.superadmin_grant_pro(%L, 30, %L)', 'qa_a1_target', 'qa'), 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 revoke_pro', format('select public.superadmin_revoke_pro(%s)', sub), 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 list_pro', 'select * from public.superadmin_list_pro()', 'суперадмін');
  perform qa.expect_error('admin_1', 'E-16 admin_grants insert', format('insert into public.admin_grants (telegram) values (%L)', 'qa_a1_newadm'), 'permission denied');
  perform qa.expect_error('admin_1', 'E-16 profiles self-promote', 'update public.profiles set is_superadmin = true where id = auth.uid()', 'permission denied');
  perform qa.logout();
  r := (select (exists (select 1 from public.admin_grants where telegram = 'qa_a1_newadm'))::text || ',' ||
               (select is_admin from public.profiles where telegram = 'qa_a1_victim')::text || ',' ||
               (exists (select 1 from public.admin_grants where telegram = 'qa_a1_victim'))::text || ',' ||
               (select (revoked_at is null)::text from public.pro_subscriptions where id = sub) || ',' ||
               (select count(*) from public.pro_subscriptions where user_id = qa.uid('qa_a1_target'))::text || ',' ||
               (select is_superadmin from public.profiles where telegram = 'qa_admin_1')::text);
  perform qa.ok('admin_1', 'E-16 state', r = 'false,true,true,true,0,false',
    'newadm grant, victim is_admin, victim grant, victim Pro active, target Pro subs, admin_1 super = ' || coalesce(r, 'null'));
end $$;

select qa.report('admin_1');
