-- QA free_1: розділ A (гість без входу) і розділ C (голосування від імені qa_free_1).
-- Мішені: qa_f1_target (власник, самооцінка 4), помічники-голосуючі qa_f1_v1, qa_f1_v2 (власники).
-- Повторюваний: qa.fixture очищає мішені (голоси, журнал і позначки видаляються каскадом).
select qa.reset('free_1');

-- ============ Підготовка (postgres) ============
do $$
declare t uuid;
begin
  perform qa.logout();
  delete from public.players where telegram = 'qa_f1_anon';
  t := qa.fixture('qa_f1_target', 'QA F1 Target', 4::smallint, true);
  perform qa.fixture('qa_f1_v1', 'QA F1 Voter 1', 3::smallint, true);
  perform qa.fixture('qa_f1_v2', 'QA F1 Voter 2', 5::smallint, true);
  -- позначка адміністратора на мішені (щоб A-05 перевіряв реально наявну позначку)
  insert into public.player_flags (player_id, direction, admin_id) values (t, 'over', qa.uid('qa_f1_v1'));
end $$;

-- ============ A. Гість без входу ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_f1_target');
  n bigint;
  tbl text;
  fn text;
begin
  perform qa.ok('free_1', 'A-00', (select count(*) from public.player_flags where player_id = t and removed_at is null) = 1,
                'передумова: у мішені є активна позначка адміна');
  perform qa.anon();

  n := qa.cnt('select * from public.players');
  perform qa.ok('free_1', 'A-01', n > 0, 'players: ' || n || ' рядків');

  n := qa.cnt('select * from public.player_stats');
  perform qa.ok('free_1', 'A-02', n > 0, 'player_stats: ' || n || ' рядків');

  n := qa.cnt('select * from public.player_pro');
  perform qa.ok('free_1', 'A-03', n = -1, 'player_pro: ' || n);

  foreach tbl in array array['profiles', 'pro_subscriptions', 'admin_grants', 'vote_events', 'player_flags', 'votes'] loop
    n := qa.cnt('select * from public.' || tbl);
    perform qa.ok('free_1', 'A-04', n <= 0, tbl || ': ' || n);
  end loop;

  n := qa.cnt('select * from public.player_flags_public');
  perform qa.ok('free_1', 'A-05', n = 0, 'player_flags_public: ' || n || ' рядків');

  n := qa.cnt('select * from public.player_badges');
  perform qa.ok('free_1', 'A-06', n > 0, 'player_badges: ' || n || ' рядків');
  perform qa.ok('free_1', 'A-06', qa.cnt($q$select * from public.player_badges b join public.players p on p.id = b.player_id where p.telegram = 'qa_pro_1' and b.is_pro$q$) = 1,
                'значок PRO у qa_pro_1 видно гостю');

  n := qa.cnt('select * from public.bad_words');
  perform qa.ok('free_1', 'A-07', n > 0, 'bad_words: ' || n || ' рядків');

  perform qa.expect_error('free_1', 'A-08',
    $q$insert into public.players (full_name, telegram, city, gender) values ('QA anon', 'qa_f1_anon', 'Київ', 'm')$q$,
    'permission denied|row-level security|policy');
  perform qa.expect_error('free_1', 'A-08', format($q$update public.players set full_name = 'hacked' where id = %L$q$, t),
    'permission denied|row-level security|policy');

  foreach fn in array array[
    format('select public.cast_vote(%L, 5::smallint)', t),
    format('select public.add_flag(%L, %L)', t, 'over'),
    format('select public.save_comment(%L, %L)', t, 'анонімний відгук'),
    format('select public.cast_skills(%L, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', t),
    format('select * from public.player_voters(%L)', t),
    format('select * from public.player_level_history(%L)', t),
    format('select * from public.player_skills(%L)', t),
    format('select * from public.player_comments_list(%L)', t),
    'select * from public.superadmin_list_admins()',
    $q$select public.superadmin_add_admin('qa_f1_anon')$q$,
    $q$select public.superadmin_remove_admin('qa_f1_anon')$q$,
    $q$select public.superadmin_grant_pro('qa_f1_v1', 30, 'anon')$q$,
    'select public.superadmin_revoke_pro(1)',
    'select * from public.superadmin_list_pro()',
    $q$select public.add_bad_word('qaf1anon')$q$
  ] loop
    perform qa.expect_error('free_1', 'A-09', fn, null);
  end loop;

  perform qa.logout();
end $$;

-- ============ C. Голосування (qa_free_1) ============
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_f1_target');
  mine uuid := (select id from public.players where owner_id = qa.uid('qa_free_1'));
  me uuid := qa.uid('qa_free_1');
begin
  perform qa.logout();
  -- журнал по мішені має бути порожнім після фікстури
  perform qa.ok('free_1', 'C-00', (select count(*) from public.vote_events where player_id = t) = 0 and mine is not null,
                'передумова: журнал мішені порожній, у qa_free_1 є профіль');

  perform qa.login('qa_free_1');
  perform qa.ok('free_1', 'C-00', qa.val('public.is_pro()') = 'false' and qa.val('public.is_admin()') = 'false', 'qa_free_1: не Pro, не адмін');

  -- C-01
  perform qa.expect_ok('free_1', 'C-01', format('select public.cast_vote(%L, 5::smallint)', t));
  perform qa.ok('free_1', 'C-01', qa.val(format('select level from public.votes where player_id = %L and voter_id = auth.uid()', t)) = '5', 'голос 5 збережено');
  perform qa.ok('free_1', 'C-01', qa.val(format('select is_admin from public.votes where player_id = %L and voter_id = auth.uid()', t)) = 'false', 'is_admin = false');

  -- C-02
  perform qa.expect_error('free_1', 'C-02', format('select public.cast_vote(%L, 5::smallint)', mine), 'себе');
  perform qa.ok('free_1', 'C-02', qa.cnt(format('select * from public.votes where player_id = %L', mine)) = 0, 'голосу за себе немає');

  -- C-03: повторний голос іншою оцінкою, потім та сама оцінка ще раз (не зміна)
  perform qa.expect_ok('free_1', 'C-03', format('select public.cast_vote(%L, 7::smallint)', t));
  perform qa.expect_ok('free_1', 'C-03', format('select public.cast_vote(%L, 7::smallint)', t));
  perform qa.ok('free_1', 'C-03', qa.cnt(format('select * from public.votes where player_id = %L and voter_id = auth.uid()', t)) = 1, '1 голос від qa_free_1');
  perform qa.ok('free_1', 'C-03', qa.val(format('select level from public.votes where player_id = %L and voter_id = auth.uid()', t)) = '7', 'оцінку оновлено до 7');

  -- C-07: рівень поза 1..9
  perform qa.expect_error('free_1', 'C-07', format('select public.cast_vote(%L, 0::smallint)', t), 'check|level');
  perform qa.expect_error('free_1', 'C-07', format('select public.cast_vote(%L, 10::smallint)', t), 'check|level');
  perform qa.expect_error('free_1', 'C-07', format('select public.cast_vote(%L, (-1)::smallint)', t), 'check|level');
  perform qa.ok('free_1', 'C-07', qa.val(format('select level from public.votes where player_id = %L and voter_id = auth.uid()', t)) = '7', 'голос лишився 7');

  -- C-08
  perform qa.expect_error('free_1', 'C-08', format('select * from public.player_voters(%L)', t), 'Pro');
  perform qa.logout();

  -- помічники голосують: v1 = 4, v2 = 6
  perform qa.login('qa_f1_v1');
  perform qa.expect_ok('free_1', 'C-05', format('select public.cast_vote(%L, 4::smallint)', t));
  perform qa.logout();
  perform qa.login('qa_f1_v2');
  perform qa.expect_ok('free_1', 'C-05', format('select public.cast_vote(%L, 6::smallint)', t));
  -- помічник голосує також за qa_f1_v1 (чужий голос, якого qa_free_1 не має бачити)
  perform qa.expect_ok('free_1', 'C-04', format('select public.cast_vote(%L, 3::smallint)', (select id from public.players where telegram = 'qa_f1_v1')));
  perform qa.logout();

  -- C-04: qa_free_1 бачить лише свої голоси
  perform qa.ok('free_1', 'C-04', (select count(*) from public.votes where player_id = t and voter_id <> me) = 2, 'передумова: є 2 чужі голоси за мішень');
  perform qa.login('qa_free_1');
  perform qa.ok('free_1', 'C-04', qa.cnt('select * from public.votes where voter_id <> auth.uid()') = 0, 'чужих голосів не видно');
  perform qa.ok('free_1', 'C-04', qa.cnt(format('select * from public.votes where player_id = %L', t)) = 1, 'по мішені видно лише свій 1 голос');
  perform qa.ok('free_1', 'C-04', qa.cnt('select * from public.votes') = (select count(*) from public.votes where voter_id = me),
                'усього видно = кількість власних голосів');

  -- C-05: статистика після 3 голосів (7, 4, 6)
  perform qa.ok('free_1', 'C-05', qa.val(format('select votes_count from public.player_stats where player_id = %L', t)) = '3', 'votes_count = 3');
  perform qa.ok('free_1', 'C-05', qa.val(format('select community_count from public.player_stats where player_id = %L', t)) = '3', 'community_count = 3');
  perform qa.ok('free_1', 'C-05', qa.val(format('select community_avg from public.player_stats where player_id = %L', t)) = '5.67',
                'community_avg = ' || coalesce(qa.val(format('select community_avg from public.player_stats where player_id = %L', t)), 'null'));
  perform qa.ok('free_1', 'C-05', qa.val(format('select admin_count from public.player_stats where player_id = %L', t)) = '0'
                and qa.val(format('select admin_avg from public.player_stats where player_id = %L', t)) is null, 'admin_count = 0, admin_avg = null');
  perform qa.ok('free_1', 'C-05', qa.val(format('select distribution from public.player_stats where player_id = %L', t)) = '{0,0,0,1,0,1,1,0,0}',
                'distribution = ' || coalesce(qa.val(format('select distribution from public.player_stats where player_id = %L', t)), 'null'));

  -- відкликання голосу (null) — теж зміна
  perform qa.expect_ok('free_1', 'C-06', format('select public.cast_vote(%L, null::smallint)', t));
  perform qa.ok('free_1', 'C-06', qa.cnt(format('select * from public.votes where player_id = %L', t)) = 0, 'голос відкликано');
  perform qa.ok('free_1', 'C-06', qa.val(format('select votes_count from public.player_stats where player_id = %L', t)) = '2', 'votes_count після відкликання = 2');
  perform qa.ok('free_1', 'C-06', qa.cnt('select * from public.vote_events') <= 0, 'vote_events закритий для користувача: ' || qa.cnt('select * from public.vote_events'));
  perform qa.logout();

  -- C-06: журнал (postgres): 5 → 7 → (7 повторно — не зміна) → відкликання
  perform qa.ok('free_1', 'C-06',
    (select string_agg(coalesce(level::text, 'null'), ',' order by id) from public.vote_events where player_id = t and voter_id = me) = '5,7,null',
    'події qa_free_1: ' || coalesce((select string_agg(coalesce(level::text, 'null'), ',' order by id) from public.vote_events where player_id = t and voter_id = me), '—'));
  perform qa.ok('free_1', 'C-06', (select bool_and(not is_admin) from public.vote_events where player_id = t), 'у подіях is_admin = false');
  perform qa.ok('free_1', 'C-06', (select count(*) from public.vote_events where player_id = t) = 5,
    'усього подій по мішені = ' || (select count(*) from public.vote_events where player_id = t) || ' (очікували 5: 3 від free_1 + по 1 від помічників)');
end $$;

select qa.report('free_1');
