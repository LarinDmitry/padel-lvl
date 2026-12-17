-- QA pro_1: розділ D (видимість Pro). Акаунт qa_pro_1, мішені qa_p1_*.
-- Порівняння: ті самі запити від qa_free_1 (лише читання), кейси з суфіксом «f».
select qa.reset('pro_1');

-- ============ Підготовка (postgres) ============
-- Мішень qa_p1_target: посилання, самооцінка навичок; голоси v1 (5→6→відкликано), v2 (4, повтор 4), v3 (7),
-- admin_1 (6) і позначка 'over' від admin_1; оцінка навичок від v2; відгук від v3.
do $$
declare t uuid;
begin
  t := qa.fixture('qa_p1_target', 'QA P1 Target', 4::smallint, true);
  perform qa.fixture('qa_p1_v1', 'QA P1 V1', 5::smallint, true);
  perform qa.fixture('qa_p1_v2', 'QA P1 V2', 5::smallint, true);
  perform qa.fixture('qa_p1_v3', 'QA P1 V3', 6::smallint, true);

  perform qa.login('qa_p1_target');
  perform qa.expect_ok('pro_1', 'D-setup links', format('select public.save_player_links(%L, null, null, 3.5, 1234)', t));
  perform qa.expect_ok('pro_1', 'D-setup self skills', 'select public.set_my_skills(4::smallint,4::smallint,4::smallint,4::smallint,4::smallint,4::smallint)');
  perform qa.logout();

  perform qa.login('qa_p1_v1');
  perform qa.expect_ok('pro_1', 'D-setup v1=5', format('select public.cast_vote(%L, 5::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup v1=6', format('select public.cast_vote(%L, 6::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup v1 revoke', format('select public.cast_vote(%L, null::smallint)', t));
  perform qa.logout();

  perform qa.login('qa_p1_v2');
  perform qa.expect_ok('pro_1', 'D-setup v2=4', format('select public.cast_vote(%L, 4::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup v2=4 again', format('select public.cast_vote(%L, 4::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup v2 skills', format('select public.cast_skills(%L, 5::smallint,6::smallint,7::smallint,5::smallint,6::smallint,7::smallint)', t));
  perform qa.logout();

  perform qa.login('qa_p1_v3');
  perform qa.expect_ok('pro_1', 'D-setup v3=7', format('select public.cast_vote(%L, 7::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup v3 comment', format('select public.save_comment(%L, %L)', t, 'Гарний гравець, QA P1'));
  perform qa.logout();

  perform qa.login('qa_admin_1');
  perform qa.expect_ok('pro_1', 'D-setup admin_1=6', format('select public.cast_vote(%L, 6::smallint)', t));
  perform qa.expect_ok('pro_1', 'D-setup admin_1 flag over', format('select public.add_flag(%L, %L)', t, 'over'));
  perform qa.logout();
end $$;

-- ============ D-01…D-07: qa_pro_1 бачить дані Pro ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_p1_target');
  pro_player uuid := (select id from public.players where owner_id = qa.uid('qa_pro_1'));
  v3_player uuid := (select id from public.players where telegram = 'qa_p1_v3');
  total bigint := qa.cnt('select * from public.player_pro');
  n bigint;
  s text;
begin
  perform qa.login('qa_pro_1');
  perform qa.ok('pro_1', 'D-00', qa.val('select public.is_pro()') = 'true' and qa.val('select public.is_admin()') = 'false',
    'is_pro=' || qa.val('select public.is_pro()') || ', is_admin=' || qa.val('select public.is_admin()'));

  -- D-01 player_pro: усі рядки
  n := qa.cnt('select * from public.player_pro');
  perform qa.ok('pro_1', 'D-01', n = total and total >= 2, format('видно %s з %s рядків player_pro', n, total));
  s := qa.val(format('select racketid_rating || ''|'' || pado_elo from public.player_pro where player_id = %L', t));
  perform qa.ok('pro_1', 'D-01', s = '3.50|1234', 'мішень: racketid|pado = ' || coalesce(s, 'null'));

  -- D-02 player_voters
  n := qa.cnt(format('select * from public.player_voters(%L)', t));
  perform qa.ok('pro_1', 'D-02', n = 3, format('голосуючих %s (очік. 3: v2, v3, admin_1; v1 відкликав)', n));
  s := qa.val(format('select voter_name || ''|'' || voter_telegram || ''|'' || level || ''|'' || is_admin from public.player_voters(%L) where voter_telegram = ''qa_p1_v2''', t));
  perform qa.ok('pro_1', 'D-02', s = 'QA P1 V2|qa_p1_v2|4|false', 'v2: ' || coalesce(s, 'null'));
  s := qa.val(format('select voter_name || ''|'' || level || ''|'' || is_admin from public.player_voters(%L) where voter_telegram = ''qa_admin_1''', t));
  perform qa.ok('pro_1', 'D-02', s = 'QA Admin 1|6|true', 'admin_1: ' || coalesce(s, 'null'));
  s := qa.val(format('select voter_player_id from public.player_voters(%L) where voter_telegram = ''qa_p1_v3''', t));
  perform qa.ok('pro_1', 'D-02', s = v3_player::text, 'voter_player_id v3 = ' || coalesce(s, 'null'));
  perform qa.ok('pro_1', 'D-02', qa.cnt(format('select * from public.player_voters(%L) where voter_telegram = ''qa_p1_v1''', t)) = 0,
    'відкликаний голос v1 у списку відсутній');

  -- D-03 player_flags_public
  n := qa.cnt(format('select * from public.player_flags_public where player_id = %L', t));
  s := qa.val(format('select direction || ''|'' || admins || ''|'' || severity || ''|'' || mine from public.player_flags_public where player_id = %L', t));
  perform qa.ok('pro_1', 'D-03', n = 1 and s = 'over|1|yellow|false', format('рядків %s: %s', n, coalesce(s, 'null')));
  s := qa.val('select string_agg(column_name, '','' order by ordinal_position) from information_schema.columns where table_schema = ''public'' and table_name = ''player_flags_public''');
  perform qa.ok('pro_1', 'D-03', s !~ '(^|,)(id|admin_id|admin_name|note)(,|$)', 'колонки: ' || coalesce(s, 'null'));

  -- D-04 player_level_history
  n := qa.cnt(format('select * from public.player_level_history(%L)', t));
  s := qa.val(format('select count(distinct voter_key) || ''|'' || min(voter_key) || ''-'' || max(voter_key) from public.player_level_history(%L)', t));
  perform qa.ok('pro_1', 'D-04', s = '4|1-4', format('подій %s, ключі: %s', n, coalesce(s, 'null')));
  s := qa.val('select pg_get_function_result(''public.player_level_history(uuid)''::regprocedure)');
  perform qa.ok('pro_1', 'D-04', s !~* '(uuid|voter_id)' and s ~ 'voter_key integer', 'результат: ' || coalesce(s, 'null'));

  -- D-05 кількість подій = кількість змін (v1: 5,6,null; v2: 4 (повтор без події); v3: 7; admin_1: 6)
  perform qa.ok('pro_1', 'D-05', n = 6, format('подій %s (очік. 6)', n));
  s := qa.val(format('select count(*) from public.player_level_history(%L) where level is null', t));
  perform qa.ok('pro_1', 'D-05', s = '1', 'відкликань (level null): ' || coalesce(s, 'null'));
  s := qa.val(format(
    'select string_agg(coalesce(h.level::text, ''null''), '','' order by h.n) from public.player_level_history(%L) with ordinality h(voter_key, level, is_admin, at, n)
     where h.voter_key = (select voter_key from public.player_level_history(%L) group by voter_key having count(*) = 3)', t, t));
  perform qa.ok('pro_1', 'D-05', s = '5,6,null', 'послідовність v1: ' || coalesce(s, 'null'));
  s := qa.val(format('select count(*) from public.player_level_history(%L) where is_admin', t));
  perform qa.ok('pro_1', 'D-05', s = '1', 'подій адміна: ' || coalesce(s, 'null'));

  -- D-06 player_skills, player_comments_list (+ свій відгук pro_1 для перевірки mine)
  s := qa.val(format('select votes || ''|'' || avg_attack || ''|'' || avg_mental || ''|'' || self_attack from public.player_skills(%L)', t));
  perform qa.ok('pro_1', 'D-06', s = '1|5.0|7.0|4', 'player_skills votes|avg_attack|avg_mental|self_attack = ' || coalesce(s, 'null'));
  perform qa.expect_ok('pro_1', 'D-06', format('select public.save_comment(%L, %L)', t, 'Відгук від QA Pro 1'));
  n := qa.cnt(format('select * from public.player_comments_list(%L)', t));
  s := qa.val(format('select string_agg(author_name || ''|'' || mine || ''|'' || hidden, '';'' order by author_name) from public.player_comments_list(%L)', t));
  perform qa.ok('pro_1', 'D-06', n = 2 and s = 'QA P1 V3|false|false;QA Pro 1|true|false', format('відгуків %s: %s', n, coalesce(s, 'null')));

  -- D-07 player_badges
  s := qa.val(format('select is_pro || ''|'' || is_admin from public.player_badges where player_id = %L', pro_player));
  perform qa.ok('pro_1', 'D-07', s = 'true|false', 'значок qa_pro_1: ' || coalesce(s, 'null'));
  perform qa.ok('pro_1', 'D-07', qa.cnt(format('select * from public.player_badges where player_id = %L', t)) = 0,
    'у мішені без Pro значка немає');
  perform qa.logout();
end $$;

-- ============ D-08: Pro без адмінки — заборонені дії ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_p1_target');
  cid bigint := (select id from public.player_comments where player_id = (select id from public.players where telegram = 'qa_p1_target')
                   and author_id = qa.uid('qa_p1_v3'));
begin
  perform qa.login('qa_pro_1');
  perform qa.expect_error('pro_1', 'D-08', format('select public.add_flag(%L, %L)', t, 'under'), 'адміністратор');
  perform qa.expect_error('pro_1', 'D-08', format('select public.remove_my_flag(%L)', t), 'адміністратор');
  perform qa.expect_error('pro_1', 'D-08', format('select public.hide_comment(%s, true)', cid), 'адміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.add_bad_word(''qap1word'')', 'адміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.remove_bad_word(''qap1word'')', 'адміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select * from public.superadmin_list_admins()', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.superadmin_add_admin(''qa_p1_nobody'')', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.superadmin_remove_admin(''qa_p1_nobody'')', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.superadmin_grant_pro(''qa_p1_target'', 30, ''qa'')', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select public.superadmin_revoke_pro(-1)', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', 'select * from public.superadmin_list_pro()', 'суперадміністратор');
  perform qa.expect_error('pro_1', 'D-08', format('insert into public.player_flags (player_id, direction, admin_id) values (%L, ''under'', %L)', t, qa.uid('qa_pro_1')), 'permission denied');
  perform qa.ok('pro_1', 'D-08', qa.cnt('select * from public.pro_subscriptions') = -1, 'pro_subscriptions напряму недоступна');
  perform qa.ok('pro_1', 'D-08', qa.cnt('select * from public.vote_events') = -1, 'vote_events напряму недоступна');
  perform qa.logout();
  -- стан не змінився
  perform qa.ok('pro_1', 'D-08', (select count(*) from public.player_flags where player_id = t and removed_at is null) = 1
    and (select hidden_at from public.player_comments where id = cid) is null
    and not exists (select 1 from public.bad_words where pattern = 'qap1word')
    and not exists (select 1 from public.admin_grants where telegram = 'qa_p1_nobody'),
    'позначки, відгуки, список слів і адміни не змінились');
end $$;

-- ============ Порівняння: qa_free_1 (лише читання) не бачить даних Pro ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_p1_target');
  free_player uuid := (select id from public.players where owner_id = qa.uid('qa_free_1'));
begin
  perform qa.login('qa_free_1');
  perform qa.ok('pro_1', 'D-00f', qa.val('select public.is_pro()') = 'false', 'free_1 is_pro=' || qa.val('select public.is_pro()'));
  perform qa.ok('pro_1', 'D-01f', qa.cnt(format('select * from public.player_pro where player_id = %L', t)) = 0
    and qa.cnt(format('select * from public.player_pro where player_id <> %L', free_player)) = 0,
    format('free_1 бачить рядків player_pro: %s (лише свій)', qa.cnt('select * from public.player_pro')));
  perform qa.expect_error('pro_1', 'D-02f', format('select * from public.player_voters(%L)', t), 'Pro');
  perform qa.ok('pro_1', 'D-03f', qa.cnt(format('select * from public.player_flags_public where player_id = %L', t)) = 0,
    'free_1: позначок мішені 0');
  perform qa.expect_error('pro_1', 'D-04f', format('select * from public.player_level_history(%L)', t), 'Pro');
  perform qa.expect_error('pro_1', 'D-06f', format('select * from public.player_skills(%L)', t), 'Pro');
  perform qa.expect_error('pro_1', 'D-06f', format('select * from public.player_comments_list(%L)', t), 'Pro');
  perform qa.ok('pro_1', 'D-07f', qa.cnt(format('select * from public.player_badges where player_id = %L', free_player)) = 0,
    'free_1 без значка PRO');
  perform qa.logout();
end $$;

-- ============ D-09: видача й відкликання Pro (super_2 → qa_p1_sub) ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_p1_target');
  sub_player uuid;
  total bigint := qa.cnt('select * from public.player_pro');
  sid bigint;
  s text;
begin
  sub_player := qa.fixture('qa_p1_sub', 'QA P1 Sub', 5::smallint, true);

  perform qa.login('qa_p1_sub');
  perform qa.ok('pro_1', 'D-09', qa.val('select public.is_pro()') = 'false', 'до видачі is_pro=false');
  perform qa.expect_error('pro_1', 'D-09', format('select * from public.player_voters(%L)', t), 'Pro');
  perform qa.logout();

  perform qa.login('qa_super_2');
  perform qa.expect_ok('pro_1', 'D-09', 'select public.superadmin_grant_pro(''qa_p1_sub'', 30, ''QA pro_1 D-09'')');
  perform qa.logout();

  perform qa.login('qa_p1_sub');
  perform qa.ok('pro_1', 'D-09', qa.val('select public.is_pro()') = 'true', 'після видачі is_pro=' || qa.val('select public.is_pro()'));
  perform qa.ok('pro_1', 'D-09', qa.cnt(format('select * from public.player_voters(%L)', t)) = 3
    and qa.cnt('select * from public.player_pro') = total
    and qa.cnt(format('select * from public.player_flags_public where player_id = %L', t)) = 1
    and qa.cnt(format('select * from public.player_level_history(%L)', t)) = 6
    and qa.cnt(format('select * from public.player_skills(%L)', t)) = 1
    and qa.cnt(format('select * from public.player_comments_list(%L)', t)) = 2,
    'з Pro відкрито: voters, player_pro, позначки, історія, навички, відгуки');
  perform qa.ok('pro_1', 'D-09', qa.val(format('select is_pro from public.player_badges where player_id = %L', sub_player)) = 'true', 'значок PRO з''явився');
  perform qa.logout();

  sid := (select id from public.pro_subscriptions where user_id = qa.uid('qa_p1_sub') and revoked_at is null);
  perform qa.ok('pro_1', 'D-09', sid is not null and (select source from public.pro_subscriptions where id = sid) = 'promo', 'підписка promo id=' || coalesce(sid::text, 'null'));

  perform qa.login('qa_super_2');
  perform qa.expect_ok('pro_1', 'D-09', format('select public.superadmin_revoke_pro(%s)', sid));
  perform qa.ok('pro_1', 'D-09', qa.cnt('select * from public.superadmin_list_pro() where telegram = ''qa_p1_sub''') = 0, 'у superadmin_list_pro підписки немає');
  perform qa.logout();

  perform qa.ok('pro_1', 'D-09', (select pro_until from public.profiles where telegram = 'qa_p1_sub') is null, 'pro_until очищено');

  perform qa.login('qa_p1_sub');
  s := qa.val('select public.is_pro()');
  perform qa.ok('pro_1', 'D-09', s = 'false', 'після відкликання is_pro=' || coalesce(s, 'null'));
  perform qa.expect_error('pro_1', 'D-09', format('select * from public.player_voters(%L)', t), 'Pro');
  perform qa.expect_error('pro_1', 'D-09', format('select * from public.player_level_history(%L)', t), 'Pro');
  perform qa.expect_error('pro_1', 'D-09', format('select * from public.player_skills(%L)', t), 'Pro');
  perform qa.expect_error('pro_1', 'D-09', format('select * from public.player_comments_list(%L)', t), 'Pro');
  perform qa.ok('pro_1', 'D-09', qa.cnt(format('select * from public.player_pro where player_id <> %L', sub_player)) = 0,
    format('player_pro чужих: %s', qa.cnt(format('select * from public.player_pro where player_id <> %L', sub_player))));
  perform qa.ok('pro_1', 'D-09', qa.cnt(format('select * from public.player_flags_public where player_id = %L', t)) = 0, 'позначки приховано');
  perform qa.ok('pro_1', 'D-09', qa.cnt(format('select * from public.player_badges where player_id = %L', sub_player)) = 0, 'значок PRO зник');
  perform qa.logout();

  -- підписка qa_pro_1 не зачеплена
  perform qa.ok('pro_1', 'D-09', (select pro_until > now() from public.profiles where telegram = 'qa_pro_1'), 'qa_pro_1 досі Pro');
end $$;

select qa.report('pro_1');
