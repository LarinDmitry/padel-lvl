-- QA pro_2: самооцінка та системна (помаранчева) позначка (G), навички (H), відгуки (I).
-- Тестувальник: qa_pro_2 (Pro, не адмін). Мішені та помічники — лише qa_p2_*.
-- Умова помаранчевої позначки рахується в клієнті (src/lib/score.ts):
--   system = (community_avg*community_count*1 + admin_avg*admin_count*2) / (community_count*1 + admin_count*2)
--   mismatch = self_level != null and system != null and votes_count >= 3 and |self_level - Math.round(system)| >= 2
-- Тут та сама формула відтворена в SQL над даними, які бачить Free (players.self_level + player_stats).

select qa.reset('pro_2');

-- ============ Підготовка ============
do $$
begin
  -- помічники з власними профілями (Free)
  perform qa.fixture('qa_p2_v1', 'QA P2 V1', 5::smallint, true);
  perform qa.fixture('qa_p2_v2', 'QA P2 V2', 5::smallint, true);
  perform qa.fixture('qa_p2_v3', 'QA P2 V3', 5::smallint, true);
  perform qa.fixture('qa_p2_v4', 'QA P2 V4', 5::smallint, true);
  -- помічник-адміністратор (лише на час прогону)
  perform qa.fixture('qa_p2_adm', 'QA P2 Adm', 5::smallint, true);
  insert into public.admin_grants (telegram) values ('qa_p2_adm') on conflict do nothing;
  update public.profiles set is_admin = is_admin where telegram = 'qa_p2_adm';
  -- мішені G
  perform qa.fixture('qa_p2_g1', 'QA P2 G1', 3::smallint, true);   -- C- (3), 3 голоси B (7)
  perform qa.fixture('qa_p2_g1d', 'QA P2 G1d', 8::smallint, true); -- 8, 3 голоси 5 (самооцінка вища)
  perform qa.fixture('qa_p2_g1w', 'QA P2 G1w', 3::smallint, true); -- вага адміна вирішує
  perform qa.fixture('qa_p2_g2', 'QA P2 G2', 3::smallint, true);   -- лише 2 голоси
  perform qa.fixture('qa_p2_g3', 'QA P2 G3', 5::smallint, true);   -- різниця 1
  perform qa.fixture('qa_p2_g3b', 'QA P2 G3b', 5::smallint, true); -- межа округлення 6.5 -> 7
  -- мішені H, I
  perform qa.fixture('qa_p2_h', 'QA P2 H', 5::smallint, true);
  perform qa.fixture('qa_p2_i', 'QA P2 I', 5::smallint, true);
  -- користувач без профілю
  perform qa.drop_user('qa_p2_noprof');
  delete from public.players where telegram = 'qa_p2_noprof';
  perform qa.register('qa_p2_noprof', 'QA P2 NoProfile');

  perform qa.ok('pro_2', 'SETUP', (select is_admin from public.profiles where telegram = 'qa_p2_adm')
    and not (select is_admin from public.profiles where telegram = 'qa_p2_v1')
    and not exists (select 1 from public.players p join public.profiles pr on pr.id = p.owner_id where pr.telegram = 'qa_p2_noprof'),
    'помічник-адмін qa_p2_adm, Free-помічники v1..v4, qa_p2_noprof без профілю');

  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.ok('pro_2', 'SETUP', public.is_pro() and not public.is_admin(), 'qa_pro_2: is_pro = true, is_admin = false');
  perform qa.logout();
end $$;

-- ============ G. Самооцінка та системна позначка ============
do $$
declare
  g1 uuid := (select id from public.players where telegram = 'qa_p2_g1');
  g1d uuid := (select id from public.players where telegram = 'qa_p2_g1d');
  g1w uuid := (select id from public.players where telegram = 'qa_p2_g1w');
  g2 uuid := (select id from public.players where telegram = 'qa_p2_g2');
  g3 uuid := (select id from public.players where telegram = 'qa_p2_g3');
  g3b uuid := (select id from public.players where telegram = 'qa_p2_g3b');
  -- формула з score.ts (systemScore + selfMismatch), Math.round(x) = floor(x + 0.5)
  sysq text := 'select round(case when a.w > 0 then (coalesce(st.community_avg * st.community_count, 0) + coalesce(st.admin_avg * st.admin_count, 0) * 2) / a.w end, 2) '
    || 'from public.player_stats st cross join lateral (select (st.community_count + st.admin_count * 2)::numeric as w) a where st.player_id = %L';
  mmq text := 'select (pl.self_level is not null and a.w > 0 and st.votes_count >= 3 and '
    || 'abs(pl.self_level - floor((coalesce(st.community_avg * st.community_count, 0) + coalesce(st.admin_avg * st.admin_count, 0) * 2) / a.w + 0.5)) >= 2) '
    || 'from public.players pl join public.player_stats st on st.player_id = pl.id '
    || 'cross join lateral (select (st.community_count + st.admin_count * 2)::numeric as w) a where pl.id = %L';
  r text;
begin
  -- голоси (Free-помічники з профілями й помічник-адмін)
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform public.cast_vote(g1, 7::smallint);  perform public.cast_vote(g1d, 5::smallint);
  perform public.cast_vote(g2, 7::smallint);  perform public.cast_vote(g3, 6::smallint);
  perform public.cast_vote(g3b, 6::smallint); perform public.cast_vote(g1w, 4::smallint);
  perform qa.logout(); perform qa.login('qa_p2_v2');
  perform public.cast_vote(g1, 7::smallint);  perform public.cast_vote(g1d, 5::smallint);
  perform public.cast_vote(g2, 7::smallint);  perform public.cast_vote(g3, 6::smallint);
  perform public.cast_vote(g3b, 6::smallint); perform public.cast_vote(g1w, 4::smallint);
  perform qa.logout(); perform qa.login('qa_p2_v3');
  perform public.cast_vote(g1, 7::smallint);  perform public.cast_vote(g1d, 5::smallint);
  perform public.cast_vote(g3, 7::smallint);  perform public.cast_vote(g3b, 7::smallint);
  perform public.cast_vote(g1w, 4::smallint);
  perform qa.logout(); perform qa.login('qa_p2_v4');
  perform public.cast_vote(g3b, 7::smallint); perform public.cast_vote(g1w, 4::smallint);
  perform qa.logout(); perform qa.login('qa_p2_adm');
  perform public.cast_vote(g1w, 6::smallint);

  -- перевірки від імені Free (саме Free має бачити помаранчевий щит)
  perform qa.logout(); perform qa.login('qa_free_1');

  r := qa.val(format('select format(''votes=%%s comm=%%s/%%s adm=%%s/%%s'', votes_count, community_count, community_avg, admin_count, admin_avg) from public.player_stats where player_id = %L', g1));
  perform qa.ok('pro_2', 'G-01', qa.val(format(mmq, g1)) = 'true'
    and qa.val(format('select votes_count = 3 and community_avg = 7 from public.player_stats where player_id = %L', g1)) = 'true',
    'self=3, ' || r || ', system=' || qa.val(format(sysq, g1)) || ' → round 7 − 3 = 4 ≥ 2, голосів 3 → умова виконана');

  perform qa.ok('pro_2', 'G-01b', qa.val(format(mmq, g1d)) = 'true',
    'самооцінка вища за систему: self=8, 3×5, system=' || qa.val(format(sysq, g1d)) || ' → |8 − 5| = 3 → умова виконана');

  r := qa.val(format('select format(''votes=%%s comm=%%s/%%s adm=%%s/%%s'', votes_count, community_count, community_avg, admin_count, admin_avg) from public.player_stats where player_id = %L', g1w));
  perform qa.ok('pro_2', 'G-01c', qa.val(format(mmq, g1w)) = 'true'
    and qa.val(format('select community_count = 4 and admin_count = 1 and votes_count = 5 from public.player_stats where player_id = %L', g1w)) = 'true',
    'вага адміна ×2: self=3, ' || r || ', system=' || qa.val(format(sysq, g1w)) || ' → round 5, різниця 2 → умова виконана (без ваги: 4.4 → 4, різниця 1)');

  perform qa.ok('pro_2', 'G-02', qa.val(format(mmq, g2)) = 'false'
    and qa.val(format('select votes_count from public.player_stats where player_id = %L', g2)) = '2',
    'self=3, 2×7, system=' || qa.val(format(sysq, g2)) || ', різниця 4, але голосів 2 < 3 → умова не виконана');

  perform qa.ok('pro_2', 'G-03', qa.val(format(mmq, g3)) = 'false',
    'self=5, голоси 6,6,7, system=' || qa.val(format(sysq, g3)) || ' → round 6, різниця 1 → умова не виконана');

  perform qa.ok('pro_2', 'G-03b', qa.val(format(mmq, g3b)) = 'true',
    'межа округлення: self=5, голоси 6,6,7,7, system=' || qa.val(format(sysq, g3b)) || ' → Math.round 7, різниця 2 → умова виконана');

  -- дані для умови доступні Free: самооцінка в players і агрегати в player_stats
  perform qa.ok('pro_2', 'G-data', qa.val(format('select self_level from public.players where id = %L', g1)) = '3'
    and qa.cnt(format('select * from public.player_stats where player_id = %L', g1)) = 1,
    'Free читає players.self_level і player_stats мішені');
  perform qa.logout();

  -- голос помічника-адміна записано як адмінський
  perform qa.ok('pro_2', 'G-adm', (select v.is_admin from public.votes v join public.profiles pr on pr.id = v.voter_id
    where v.player_id = g1w and pr.telegram = 'qa_p2_adm'), 'голос qa_p2_adm: votes.is_admin = true');
end $$;

-- ============ H. Навички ============
do $$
declare
  h uuid := (select id from public.players where telegram = 'qa_p2_h');
  v1p uuid := (select id from public.players where telegram = 'qa_p2_v1');
begin
  -- H-01: власник зберігає самооцінку навичок, читає лише він
  perform qa.logout(); perform qa.login('qa_p2_h');
  perform qa.expect_ok('pro_2', 'H-01', 'select public.set_my_skills(5::smallint, 6::smallint, 7::smallint, 4::smallint, 8::smallint, 3::smallint)');
  perform qa.ok('pro_2', 'H-01', qa.val(format('select (attack, defense, technique, tactics, speed, mental) = (5, 6, 7, 4, 8, 3) from public.player_self_skills where player_id = %L', h)) = 'true',
    'власник бачить свої навички 5,6,7,4,8,3');
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.ok('pro_2', 'H-01', qa.cnt(format('select * from public.player_self_skills where player_id = %L', h)) = 0, 'Pro (не власник) не читає player_self_skills напряму');
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.ok('pro_2', 'H-01', qa.cnt(format('select * from public.player_self_skills where player_id = %L', h)) = 0, 'Free (не власник) не читає player_self_skills');
  perform qa.logout(); perform qa.anon();
  perform qa.ok('pro_2', 'H-01', qa.cnt('select * from public.player_self_skills') <= 0, 'гість: немає доступу');

  -- H-02: користувач без профілю
  perform qa.logout(); perform qa.login('qa_p2_noprof');
  perform qa.expect_error('pro_2', 'H-02', 'select public.set_my_skills(5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', 'створіть свій профіль');
  perform qa.expect_error('pro_2', 'H-02', format('select public.cast_skills(%L, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', h), 'створіть свій профіль');

  -- H-03: оцінка навичок іншого гравця (Pro і Free)
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.expect_ok('pro_2', 'H-03', format('select public.cast_skills(%L, 6::smallint, 5::smallint, 4::smallint, 3::smallint, 2::smallint, 1::smallint)', h));
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_ok('pro_2', 'H-03', format('select public.cast_skills(%L, 8::smallint, 7::smallint, 6::smallint, 5::smallint, 4::smallint, 3::smallint)', h));
  perform qa.logout();
  perform qa.ok('pro_2', 'H-03', (select count(*) from public.skill_votes where player_id = h) = 2, 'у мішені 2 оцінки навичок (Pro + Free)');

  -- H-04: за себе
  perform qa.logout(); perform qa.login('qa_p2_h');
  perform qa.expect_error('pro_2', 'H-04', format('select public.cast_skills(%L, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', h), 'Свої навички');

  -- H-05: значення поза 1..10
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_error('pro_2', 'H-05', format('select public.cast_skills(%L, 11::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', h), 'check');
  perform qa.expect_error('pro_2', 'H-05', format('select public.cast_skills(%L, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 0::smallint)', h), 'check');
  perform qa.logout(); perform qa.login('qa_p2_h');
  perform qa.expect_error('pro_2', 'H-05', 'select public.set_my_skills(0::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', 'check');
  perform qa.expect_error('pro_2', 'H-05', 'select public.set_my_skills(5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 11::smallint)', 'check');
  perform qa.logout();
  perform qa.ok('pro_2', 'H-05', (select attack from public.skill_votes sv join public.profiles pr on pr.id = sv.voter_id where sv.player_id = h and pr.telegram = 'qa_p2_v1') = 8,
    'після помилок попередня оцінка v1 не змінилась');

  -- H-07: player_skills після 2 оцінок
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.ok('pro_2', 'H-07', qa.val(format('select (votes = 2 and avg_attack = 7 and avg_defense = 6 and avg_technique = 5 and avg_tactics = 4 and avg_speed = 3 and avg_mental = 2 '
      || 'and (self_attack, self_defense, self_technique, self_tactics, self_speed, self_mental) = (5, 6, 7, 4, 8, 3)) from public.player_skills(%L)', h)) = 'true',
    'Pro: ' || qa.val(format('select format(''votes=%%s avg=%%s/%%s/%%s/%%s/%%s/%%s self=%%s/%%s/%%s/%%s/%%s/%%s'', votes, avg_attack, avg_defense, avg_technique, avg_tactics, avg_speed, avg_mental, '
      || 'self_attack, self_defense, self_technique, self_tactics, self_speed, self_mental) from public.player_skills(%L)', h)));

  -- H-08: skill_votes — кожен бачить лише свої
  perform qa.ok('pro_2', 'H-08', qa.cnt(format('select * from public.skill_votes where player_id = %L', h)) = 1
    and qa.cnt('select * from public.skill_votes where voter_id <> auth.uid()') = 0, 'qa_pro_2 бачить 1 оцінку (свою) з 2');
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.ok('pro_2', 'H-08', qa.cnt(format('select * from public.skill_votes where player_id = %L', h)) = 1
    and qa.cnt('select * from public.skill_votes where voter_id <> auth.uid()') = 0, 'Free-помічник бачить лише свою');
  perform qa.logout(); perform qa.login('qa_p2_h');
  perform qa.ok('pro_2', 'H-08', qa.cnt(format('select * from public.skill_votes where player_id = %L', h)) = 0, 'власник мішені не бачить чужих оцінок своїх навичок');

  -- H-09: Free не має player_skills
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_error('pro_2', 'H-09', format('select * from public.player_skills(%L)', h), 'Pro');

  -- H-06: усі значення null — оцінку видалено
  perform qa.expect_ok('pro_2', 'H-06', format('select public.cast_skills(%L, null::smallint, null::smallint, null::smallint, null::smallint, null::smallint, null::smallint)', h));
  perform qa.logout();
  perform qa.ok('pro_2', 'H-06', not exists (select 1 from public.skill_votes sv join public.profiles pr on pr.id = sv.voter_id where sv.player_id = h and pr.telegram = 'qa_p2_v1'),
    'оцінку v1 видалено');
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.ok('pro_2', 'H-06', qa.val(format('select votes = 1 and avg_attack = 6 from public.player_skills(%L)', h)) = 'true', 'player_skills: votes = 1, avg = оцінка Pro');
  perform qa.logout();
end $$;

-- ============ I. Відгуки ============
do $$
declare
  i uuid := (select id from public.players where telegram = 'qa_p2_i');
  v1p uuid := (select id from public.players where telegram = 'qa_p2_v1');
  v1 uuid := qa.uid('qa_p2_v1');
  v2 uuid := qa.uid('qa_p2_v2');
begin
  -- I-01: Free з профілем пише відгук
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_ok('pro_2', 'I-01', format('select public.save_comment(%L, %L)', i, 'Гарний гравець, сильна подача'));
  perform qa.logout();
  perform qa.ok('pro_2', 'I-01', (select count(*) from public.player_comments where player_id = i and author_id = v1) = 1, 'відгук Free збережено');
  -- без профілю — не можна
  perform qa.logout(); perform qa.login('qa_p2_noprof');
  perform qa.expect_error('pro_2', 'I-01b', format('select public.save_comment(%L, %L)', i, 'Відгук без профілю'), 'створіть свій профіль');

  -- I-02: про себе
  perform qa.logout(); perform qa.login('qa_p2_i');
  perform qa.expect_error('pro_2', 'I-02', format('select public.save_comment(%L, %L)', i, 'Я граю чудово'), 'себе');

  -- I-03: довжина
  perform qa.logout(); perform qa.login('qa_p2_v2');
  perform qa.expect_error('pro_2', 'I-03', format('select public.save_comment(%L, %L)', i, 'ab'), 'закороткий');
  perform qa.expect_error('pro_2', 'I-03', format('select public.save_comment(%L, %L)', i, repeat('я', 501)), 'задовгий');
  perform qa.expect_ok('pro_2', 'I-03', format('select public.save_comment(%L, %L)', i, repeat('я', 500)));
  perform qa.expect_ok('pro_2', 'I-03', format('select public.save_comment(%L, %L)', i, 'abc'));

  -- I-05: порожній текст видаляє відгук (і текст із самих пробілів теж)
  perform qa.expect_ok('pro_2', 'I-05', format('select public.save_comment(%L, %L)', i, ''));
  perform qa.logout();
  perform qa.ok('pro_2', 'I-05', not exists (select 1 from public.player_comments where player_id = i and author_id = v2), 'порожній текст → відгук v2 видалено');
  perform qa.logout(); perform qa.login('qa_p2_v2');
  perform public.save_comment(i, 'Тимчасовий відгук');
  perform qa.expect_ok('pro_2', 'I-05', format('select public.save_comment(%L, %L)', i, E'   \n  '));
  perform qa.logout();
  perform qa.ok('pro_2', 'I-05', not exists (select 1 from public.player_comments where player_id = i and author_id = v2), 'лише пробіли → відгук видалено');

  -- I-04: повторний save_comment оновлює текст
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_ok('pro_2', 'I-04', format('select public.save_comment(%L, %L)', i, '  Оновлений   відгук  '));
  perform qa.logout();
  perform qa.ok('pro_2', 'I-04', (select count(*) from public.player_comments where player_id = i and author_id = v1) = 1
    and (select body from public.player_comments where player_id = i and author_id = v1) = 'Оновлений відгук',
    'один відгук від автора, текст = ' || coalesce((select body from public.player_comments where player_id = i and author_id = v1), 'NULL'));

  -- I-06: лайка не блокує
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.expect_ok('pro_2', 'I-06', format('select public.save_comment(%L, %L)', i, 'Грає як мудак, але б''є сильно'));
  perform qa.logout();
  perform qa.ok('pro_2', 'I-06', (select body from public.player_comments where player_id = i and author_id = qa.uid('qa_pro_2')) = 'Грає як мудак, але б''є сильно'
    and exists (select 1 from public.bad_words where pattern = 'мудак'),
    'відгук із лайкою збережено без змін; слово «мудак» є в bad_words (розмиття в UI)');

  -- I-07: Free не читає список, свій відгук — через player_comments
  perform qa.logout(); perform qa.login('qa_p2_v1');
  perform qa.expect_error('pro_2', 'I-07', format('select * from public.player_comments_list(%L)', i), 'Pro');
  perform qa.ok('pro_2', 'I-07', qa.cnt(format('select * from public.player_comments where player_id = %L', i)) = 1
    and qa.val(format('select author_id = auth.uid() from public.player_comments where player_id = %L', i)) = 'true',
    'Free бачить у player_comments лише свій відгук (усього їх 2)');

  -- I-08: Pro бачить список з авторами
  perform qa.logout(); perform qa.login('qa_pro_2');
  perform qa.ok('pro_2', 'I-08', qa.val(format('select count(*) = 2 and count(*) filter (where mine) = 1 '
      || 'and bool_and(mine = (author_telegram = %L)) '
      || 'and bool_or(author_telegram = %L and author_name = %L and author_player_id = %L and not hidden) '
      || 'from public.player_comments_list(%L)', 'qa_pro_2', 'qa_p2_v1', 'QA P2 V1', v1p, i)) = 'true',
    qa.val(format('select string_agg(author_name || ''/'' || author_telegram || '' mine='' || mine || '' hidden='' || hidden, ''; '') from public.player_comments_list(%L)', i)));
  perform qa.logout();
end $$;

-- ============ Прибирання ============
do $$
begin
  delete from public.admin_grants where telegram = 'qa_p2_adm';
  update public.profiles set is_admin = is_admin where telegram = 'qa_p2_adm';
end $$;

select qa.report('pro_2');
