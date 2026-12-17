-- QA admin_2 (qa_admin_2: адміністратор без Pro). Кейси E-08, E-09, E-12…E-15.
-- Мішені: qa_a2_target (гравець, про якого пишуть відгуки й за якого голосують),
--         qa_a2_author1 / qa_a2_author2 (Free-помічники з власним профілем, автори відгуків).
-- Pro-читач: qa_pro_2 (лише читання). Тестові слова: qaword_a2* (видаляються наприкінці).

select qa.reset('admin_2');
delete from public.bad_words where pattern like 'qaword%';
-- Повторний запуск: спершу прибрати голоси на/від своїх фікстур, поки гравці ще існують
-- (без виправлення votes_log з 016 каскадне видалення гравця з голосами падає на FK vote_events).
delete from public.votes
where player_id in (select id from public.players where telegram like 'qa\_a2\_%')
   or voter_id in (select id from public.profiles where telegram like 'qa\_a2\_%');

-- ===== E-08, E-09: адмін без Pro бачить позначки й відгуки; голос адміна =====
do $$
declare
  t uuid; a1 uuid;
  n int;
begin
  t  := qa.fixture('qa_a2_target',  'QA A2 Target',  5::smallint, true);
  a1 := qa.fixture('qa_a2_author1', 'QA A2 Author 1', 4::smallint, true);
  perform qa.fixture('qa_a2_author2', 'QA A2 Author 2', 6::smallint, true);

  -- передумова: qa_admin_2 — адмін і не Pro
  perform qa.login('qa_admin_2');
  perform qa.ok('admin_2', 'E-08 pre', public.is_admin() and not public.is_pro(), 'qa_admin_2: is_admin = true, is_pro = false');

  -- позначка від qa_admin_2 на власній мішені
  perform qa.expect_ok('admin_2', 'E-08 add_flag', format('select public.add_flag(%L, %L)', t, 'over'));
  n := qa.cnt(format('select * from public.player_flags_public where player_id = %L', t));
  perform qa.ok('admin_2', 'E-08 flags', n = 1, 'player_flags_public для адміна без Pro: рядків = ' || n);
  perform qa.ok('admin_2', 'E-08 flags mine',
    qa.val(format('select mine::text || '','' || admins || '','' || severity from public.player_flags_public where player_id = %L', t)) = 'true,1,yellow',
    'mine,admins,severity = ' || coalesce(qa.val(format('select mine::text || '','' || admins || '','' || severity from public.player_flags_public where player_id = %L', t)), 'null'));
  perform qa.logout();

  -- відгук від Free-помічника, адмін його читає
  perform qa.login('qa_a2_author1');
  perform qa.expect_ok('admin_2', 'E-08 save_comment (author1)', format('select public.save_comment(%L, %L)', t, 'QA A2: гарний гравець, сильна подача'));
  perform qa.expect_ok('admin_2', 'E-09 free vote', format('select public.cast_vote(%L, 4::smallint)', t));
  perform qa.logout();

  perform qa.login('qa_admin_2');
  n := qa.cnt(format('select * from public.player_comments_list(%L)', t));
  perform qa.ok('admin_2', 'E-08 comments', n = 1, 'player_comments_list для адміна без Pro: рядків = ' || n);

  -- E-09: голос адміна
  perform qa.expect_ok('admin_2', 'E-09 cast_vote', format('select public.cast_vote(%L, 8::smallint)', t));
  perform qa.ok('admin_2', 'E-09 is_admin',
    qa.val(format('select is_admin from public.votes where player_id = %L and voter_id = auth.uid()', t)) = 'true',
    'votes.is_admin = ' || coalesce(qa.val(format('select is_admin from public.votes where player_id = %L and voter_id = auth.uid()', t)), 'null'));
  perform qa.logout();

  perform qa.ok('admin_2', 'E-09 stats',
    qa.val(format('select votes_count || '','' || admin_count || '','' || admin_avg || '','' || community_count || '','' || community_avg from public.player_stats where player_id = %L', t)) = '2,1,8.00,1,4.00',
    'votes_count,admin_count,admin_avg,community_count,community_avg = ' ||
    coalesce(qa.val(format('select votes_count || '','' || admin_count || '','' || admin_avg || '','' || community_count || '','' || community_avg from public.player_stats where player_id = %L', t)), 'null'));
end $$;

-- ===== E-12: приховати / показати відгук =====
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_a2_target');
  c1 bigint; c2 bigint;
  n int;
begin
  perform qa.login('qa_a2_author2');
  perform qa.expect_ok('admin_2', 'E-12 save_comment (author2)', format('select public.save_comment(%L, %L)', t, 'QA A2: другий відгук, видимий'));
  perform qa.logout();

  c1 := (select c.id from public.player_comments c where c.player_id = t and c.author_id = qa.uid('qa_a2_author1'));
  c2 := (select c.id from public.player_comments c where c.player_id = t and c.author_id = qa.uid('qa_a2_author2'));

  -- Free / Pro не можуть приховувати
  perform qa.login('qa_a2_author2');
  perform qa.expect_error('admin_2', 'E-12 free hide', format('select public.hide_comment(%s, true)', c1), 'адміністратор');
  perform qa.logout();
  perform qa.login('qa_pro_2');
  perform qa.expect_error('admin_2', 'E-12 pro hide', format('select public.hide_comment(%s, true)', c1), 'адміністратор');
  perform qa.logout();

  -- адмін приховує відгук author1
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-12 hide', format('select public.hide_comment(%s, true)', c1));
  n := qa.cnt(format('select * from public.player_comments_list(%L)', t));
  perform qa.ok('admin_2', 'E-12 admin sees all', n = 2, 'адмін бачить відгуків: ' || n);
  perform qa.ok('admin_2', 'E-12 admin hidden flag',
    qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c1)) = 'true'
    and qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c2)) = 'false',
    'hidden(c1), hidden(c2) = ' || coalesce(qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c1)), 'null')
      || ', ' || coalesce(qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c2)), 'null'));
  perform qa.logout();

  -- Pro не бачить прихованого
  perform qa.login('qa_pro_2');
  perform qa.ok('admin_2', 'E-12 pro hidden invisible',
    qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c1)) = 0
    and qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c2)) = 1,
    'Pro: c1 рядків = ' || qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c1))
      || ', c2 рядків = ' || qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c2)));
  perform qa.logout();

  -- автор (Free) бачить свій прихований відгук через player_comments (RLS «own»)
  perform qa.login('qa_a2_author1');
  perform qa.ok('admin_2', 'E-12 author sees own',
    qa.val(format('select (hidden_at is not null)::text || '','' || body from public.player_comments where id = %s', c1)) = 'true,QA A2: гарний гравець, сильна подача',
    'автор: ' || coalesce(qa.val(format('select (hidden_at is not null)::text || '','' || body from public.player_comments where id = %s', c1)), 'null'));
  perform qa.ok('admin_2', 'E-12 author no others', qa.cnt('select * from public.player_comments where author_id <> auth.uid()') = 0,
    'автор бачить чужих рядків player_comments: ' || qa.cnt('select * from public.player_comments where author_id <> auth.uid()'));
  perform qa.logout();

  -- адмін показує відгук знову → Pro бачить
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-12 unhide', format('select public.hide_comment(%s, false)', c1));
  perform qa.logout();
  perform qa.login('qa_pro_2');
  perform qa.ok('admin_2', 'E-12 pro sees after unhide',
    qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c1)) = 'false',
    'Pro після «показати»: hidden = ' || coalesce(qa.val(format('select hidden from public.player_comments_list(%L) where id = %s', t, c1)), 'не видно'));
  perform qa.logout();
end $$;

-- ===== E-13: автор редагує прихований відгук → лишається прихованим =====
do $$
declare
  t uuid := (select id from public.players where telegram = 'qa_a2_target');
  c1 bigint := (select c.id from public.player_comments c join public.players p on p.id = c.player_id
                where p.telegram = 'qa_a2_target' and c.author_id = qa.uid('qa_a2_author1'));
  h text;
begin
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-13 hide', format('select public.hide_comment(%s, true)', c1));
  perform qa.logout();

  perform qa.login('qa_a2_author1');
  perform qa.expect_ok('admin_2', 'E-13 author edit', format('select public.save_comment(%L, %L)', t, 'QA A2: відредагований текст після приховання'));
  perform qa.logout();

  h := (select (hidden_at is not null)::text || ',' || body from public.player_comments where id = c1);
  perform qa.ok('admin_2', 'E-13 still hidden', h = 'true,QA A2: відредагований текст після приховання', 'після редагування автором (hidden,body) = ' || coalesce(h, 'рядка немає'));

  perform qa.login('qa_pro_2');
  perform qa.ok('admin_2', 'E-13 pro still not sees', qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c1)) = 0,
    'Pro бачить відредагований прихований відгук: рядків = ' || qa.cnt(format('select * from public.player_comments_list(%L) where id = %s', t, c1)));
  perform qa.logout();
end $$;

-- ===== E-14: список слів (адмін) =====
do $$
begin
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-14 add upper+spaces', 'select public.add_bad_word(''  QAWORD_A2X  '')');
  perform qa.ok('admin_2', 'E-14 lowercase',
    qa.cnt('select * from public.bad_words where pattern = ''qaword_a2x''') = 1 and qa.cnt('select * from public.bad_words where pattern = ''QAWORD_A2X''') = 0,
    'збережено як: ' || coalesce(qa.val('select string_agg(pattern, '','') from public.bad_words where lower(pattern) like ''%qaword_a2x%'''), 'нічого'));
  perform qa.ok('admin_2', 'E-14 created_by', qa.val('select created_by = auth.uid() from public.bad_words where pattern = ''qaword_a2x''') = 'true',
    'created_by = qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-14 duplicate add', 'select public.add_bad_word(''QaWord_A2x'')');
  perform qa.ok('admin_2', 'E-14 no duplicate', qa.cnt('select * from public.bad_words where pattern = ''qaword_a2x''') = 1, 'повторне додавання не дублює');
  perform qa.expect_error('admin_2', 'E-14 inner space', 'select public.add_bad_word(''qaword a2'')', 'без пробілів');
  perform qa.ok('admin_2', 'E-14 inner space not saved', qa.cnt('select * from public.bad_words where pattern like ''qaword %''') = 0, 'слово з пробілом не збережено');
  perform qa.expect_error('admin_2', 'E-14 too short', 'select public.add_bad_word(''q*'')', 'закороткий');
  perform qa.expect_ok('admin_2', 'E-14 wildcard', 'select public.add_bad_word(''QAWORD*A2Y'')');
  perform qa.ok('admin_2', 'E-14 wildcard saved', qa.cnt('select * from public.bad_words where pattern = ''qaword*a2y''') = 1, 'шаблон з * збережено в нижньому регістрі');
  perform qa.expect_error('admin_2', 'E-14 direct insert', 'insert into public.bad_words (pattern) values (''qaword_direct'')', 'permission denied');
  perform qa.expect_ok('admin_2', 'E-14 remove (upper)', 'select public.remove_bad_word(''QAWORD*A2Y'')');
  perform qa.ok('admin_2', 'E-14 removed', qa.cnt('select * from public.bad_words where pattern = ''qaword*a2y''') = 0, 'видалено за верхнім регістром');
  perform qa.logout();

  -- гість читає список (потрібно для розмиття)
  perform qa.anon();
  perform qa.ok('admin_2', 'E-14 anon reads', qa.cnt('select * from public.bad_words where pattern = ''qaword_a2x''') = 1, 'anon бачить слово');
  perform qa.logout();
end $$;

-- ===== E-15: Free / Pro не керують списком слів =====
do $$
begin
  perform qa.login('qa_a2_author1');
  perform qa.expect_error('admin_2', 'E-15 free add', 'select public.add_bad_word(''qaword_free'')', 'адміністратор');
  perform qa.expect_error('admin_2', 'E-15 free remove', 'select public.remove_bad_word(''qaword_a2x'')', 'адміністратор');
  perform qa.expect_error('admin_2', 'E-15 free insert', 'insert into public.bad_words (pattern) values (''qaword_free2'')', 'permission denied');
  perform qa.expect_error('admin_2', 'E-15 free delete', 'delete from public.bad_words where pattern = ''qaword_a2x''', 'permission denied');
  perform qa.logout();

  perform qa.login('qa_pro_2');
  perform qa.ok('admin_2', 'E-15 pro pre', public.is_pro() and not public.is_admin(), 'qa_pro_2: Pro, не адмін');
  perform qa.expect_error('admin_2', 'E-15 pro add', 'select public.add_bad_word(''qaword_pro'')', 'адміністратор');
  perform qa.expect_error('admin_2', 'E-15 pro remove', 'select public.remove_bad_word(''qaword_a2x'')', 'адміністратор');
  perform qa.logout();

  perform qa.ok('admin_2', 'E-15 nothing changed',
    qa.cnt('select * from public.bad_words where pattern = ''qaword_a2x''') = 1
    and qa.cnt('select * from public.bad_words where pattern in (''qaword_free'', ''qaword_free2'', ''qaword_pro'')') = 0,
    'слово qaword_a2x на місці, слів від Free/Pro немає');

  -- прибирання: адмін видаляє своє слово
  perform qa.login('qa_admin_2');
  perform qa.expect_ok('admin_2', 'E-14 remove', 'select public.remove_bad_word(''qaword_a2x'')');
  perform qa.logout();
  perform qa.ok('admin_2', 'E-14 cleanup', qa.cnt('select * from public.bad_words where pattern like ''qaword%''') = 0, 'тестових слів не лишилось');
end $$;

delete from public.bad_words where pattern like 'qaword%';
select qa.report('admin_2');
