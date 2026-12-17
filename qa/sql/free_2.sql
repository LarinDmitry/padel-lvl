-- free_2: розділ B — реєстрація нового користувача, свій профіль, редагування, запрошення.
-- Мішені й нові користувачі: qa_f2_*. Скрипт повторюваний.
-- B-14 (UI, вікно «Запросити гравця») — SKIP.

select qa.reset('free_2');

-- ============ Підготовка ============
do $$
begin
  perform qa.logout();
  perform qa.drop_user('qa_f2_new');
  perform qa.drop_user('qa_f2_invitee');
  perform qa.drop_user('qa_f2_noprof');
  perform qa.drop_user('qa_f2_dup');
  delete from public.players where telegram like 'qa\_f2\_%';
  -- чужий гравець із власником + рядок Pro-даних (для B-04, B-08, B-10, B-13)
  perform qa.fixture('qa_f2_owned', 'QA F2 Owned', 5::smallint, true);
  insert into public.player_pro (player_id, racketid_rating)
  select id, 1234 from public.players where telegram = 'qa_f2_owned';
end $$;

-- ============ B-01…B-03: новий користувач, свій профіль, чужий гравець ============
do $$
declare
  u uuid;
  ph text;
begin
  select photo_url into ph from public.players where telegram = 'larin_dmytro';

  -- B-01
  u := qa.register('qa_f2_new', 'QA F2 New');
  perform qa.ok('free_2', 'B-01', exists (select 1 from public.profiles where id = u and telegram = 'qa_f2_new' and is_test), 'профіль створено');
  perform qa.ok('free_2', 'B-01', not exists (select 1 from public.players where owner_id = u), 'гравця ще немає');
  perform qa.login('qa_f2_new');
  perform qa.ok('free_2', 'B-01', qa.val('select is_admin from public.profiles where id = auth.uid()') = 'false', 'profiles.is_admin = false');
  perform qa.ok('free_2', 'B-01', qa.val('select pro_until is null from public.profiles where id = auth.uid()') = 'true', 'pro_until порожній');
  perform qa.ok('free_2', 'B-01', qa.val('select public.is_pro()') = 'false', 'is_pro() = false');
  perform qa.ok('free_2', 'B-01', qa.val('select public.is_admin()') = 'false', 'is_admin() = false');
  perform qa.ok('free_2', 'B-01', qa.cnt('select * from public.profiles') = 1, 'бачить лише свій профіль');

  -- B-02: свій гравець (як createPlayer на сайті)
  perform qa.expect_ok('free_2', 'B-02', format(
    $q$insert into public.players (full_name, telegram, photo_url, city, gender, self_level) values ('QA F2 New', 'qa_f2_new', %L, 'Київ', 'm', 5)$q$, ph));
  perform qa.ok('free_2', 'B-02', qa.val($q$select owner_id = auth.uid() from public.players where telegram = 'qa_f2_new'$q$) = 'true', 'owner_id = він');
  perform qa.ok('free_2', 'B-02', qa.val($q$select created_by = auth.uid() from public.players where telegram = 'qa_f2_new'$q$) = 'true', 'created_by = він');
  perform qa.ok('free_2', 'B-02', qa.val($q$select self_level from public.players where telegram = 'qa_f2_new'$q$) = '5', 'самооцінку 5 збережено');

  -- B-03: чужий гравець із самооцінкою
  perform qa.expect_ok('free_2', 'B-03', format(
    $q$insert into public.players (full_name, telegram, photo_url, city, gender, self_level) values ('QA F2 Other', 'qa_f2_other', %L, 'Київ', 'm', 6)$q$, ph));
  perform qa.ok('free_2', 'B-03', qa.val($q$select owner_id is null from public.players where telegram = 'qa_f2_other'$q$) = 'true', 'owner_id порожній');
  perform qa.ok('free_2', 'B-03', qa.val($q$select created_by = auth.uid() from public.players where telegram = 'qa_f2_other'$q$) = 'true', 'created_by = він');
  perform qa.ok('free_2', 'B-03', qa.val($q$select self_level is null from public.players where telegram = 'qa_f2_other'$q$) = 'true', 'самооцінку скинуто');
  -- повторна спроба створити «свій» профіль з тим самим ніком
  perform qa.expect_error('free_2', 'B-03', format(
    $q$insert into public.players (full_name, telegram, photo_url) values ('QA F2 New 2', 'qa_f2_new', %L)$q$, ph), 'duplicate|unique');
  perform qa.logout();
end $$;

-- ============ B-04…B-08: власник і свій профіль ============
do $$
declare
  me uuid := (select id from public.players where telegram = 'qa_f2_new');
  owned uuid := (select id from public.players where telegram = 'qa_f2_owned');
  ph text := (select photo_url from public.players where telegram = 'larin_dmytro');
begin
  perform qa.login('qa_f2_new');

  -- B-07: посилання — спершу заповнюються, потім не перезаписуються
  perform qa.expect_ok('free_2', 'B-07', format($q$select public.save_player_links(%L, 'R12345678', null, 1500, null)$q$, me));
  perform qa.ok('free_2', 'B-07', qa.val(format($q$select rankedin_id || '|' || racketid_rating from public.player_pro where player_id = %L$q$, me)) = 'R12345678|1500.00', 'перше збереження: Rankedin + Racket ID');
  perform qa.expect_ok('free_2', 'B-07', format($q$select public.save_player_links(%L, 'R87654321', 'https://dropball.app/player/qa_f2_new', 2000, 1200)$q$, me));
  perform qa.ok('free_2', 'B-07', qa.val(format('select rankedin_id from public.player_pro where player_id = %L', me)) = 'R12345678', 'Rankedin не перезаписано');
  perform qa.ok('free_2', 'B-07', qa.val(format('select racketid_rating from public.player_pro where player_id = %L', me)) = '1500.00', 'Racket ID не перезаписано');
  perform qa.ok('free_2', 'B-07', qa.val(format('select dropball_url from public.player_pro where player_id = %L', me)) = 'https://dropball.app/player/qa_f2_new', 'порожній DropBall заповнено');
  perform qa.ok('free_2', 'B-07', qa.val(format('select pado_elo from public.player_pro where player_id = %L', me)) = '1200', 'порожній PADO заповнено');
  perform qa.expect_ok('free_2', 'B-07', format('select public.save_player_links(%L, null, null, null, null)', me));
  perform qa.ok('free_2', 'B-07', qa.val(format($q$select rankedin_id || '|' || dropball_url || '|' || racketid_rating || '|' || pado_elo from public.player_pro where player_id = %L$q$, me))
    = 'R12345678|https://dropball.app/player/qa_f2_new|1500.00|1200', 'очищення (null) не видаляє заповнене');
  perform qa.expect_error('free_2', 'B-07', format($q$select public.save_player_links(%L, 'R11111111', null, null, null)$q$, owned), 'прав');

  -- B-04: Free-власник читає player_pro
  perform qa.ok('free_2', 'B-04', qa.cnt(format('select * from public.player_pro where player_id = %L', me)) = 1, 'свій рядок видно');
  perform qa.ok('free_2', 'B-04', qa.cnt(format('select * from public.player_pro where player_id = %L', owned)) = 0, 'чужий рядок (qa_f2_owned) не видно');
  perform qa.ok('free_2', 'B-04', qa.cnt(format('select * from public.player_pro where player_id <> %L', me)) = 0, 'жодного чужого рядка');

  -- B-05: ім'я, місто, фото, стать, самооцінка
  perform qa.expect_ok('free_2', 'B-05', format(
    $q$update public.players set full_name = 'QA F2 New Edited', city = 'Львів', photo_url = %L, gender = 'f', self_level = 6 where id = %L$q$, ph || '?v=2', me));
  perform qa.ok('free_2', 'B-05', qa.val(format(
    $q$select full_name || '|' || city || '|' || gender || '|' || self_level || '|' || (photo_url like '%%?v=2') from public.players where id = %L$q$, me))
    = 'QA F2 New Edited|Львів|f|6|true', 'усі поля змінено');

  -- B-06: свій Telegram
  perform qa.expect_error('free_2', 'B-06', format($q$update public.players set telegram = 'qa_f2_new_x' where id = %L$q$, me), 'Telegram');
  perform qa.ok('free_2', 'B-06', qa.val(format('select telegram from public.players where id = %L', me)) = 'qa_f2_new', 'нік не змінився');

  -- B-08: голос (шлях <player_id>/<час>.<ext>, як uploadVoice)
  perform qa.expect_error('free_2', 'B-08', format('select public.set_my_voice(%L)', owned::text || '/1.webm'), 'Невірний шлях');
  perform qa.expect_ok('free_2', 'B-08', format('select public.set_my_voice(%L)', me::text || '/1700000000000.webm'));
  perform qa.ok('free_2', 'B-08', qa.val(format('select voice_path from public.player_pro where player_id = %L', me)) = me::text || '/1700000000000.webm', 'голос записано');
  perform qa.expect_error('free_2', 'B-08', format('select public.set_my_voice(%L)', me::text || '/1700000000001.webm'), 'уже записано');
  perform qa.ok('free_2', 'B-08', qa.val(format('select voice_path from public.player_pro where player_id = %L', me)) = me::text || '/1700000000000.webm', 'голос не перезаписано');

  perform qa.logout();
end $$;

-- ============ B-09, B-10: чужі гравці ============
do $$
declare
  other uuid := (select id from public.players where telegram = 'qa_f2_other');
  owned uuid := (select id from public.players where telegram = 'qa_f2_owned');
  n bigint;
begin
  -- B-09: автор змінює свого внесеного гравця (без власника)
  perform qa.login('qa_f2_new');
  perform qa.expect_ok('free_2', 'B-09', format($q$update public.players set full_name = 'QA F2 Other Edited', city = 'Одеса', gender = 'f' where id = %L$q$, other));
  perform qa.ok('free_2', 'B-09', qa.val(format($q$select full_name || '|' || city || '|' || gender from public.players where id = %L$q$, other)) = 'QA F2 Other Edited|Одеса|f', 'ім''я/місто/стать змінено');
  perform qa.expect_error('free_2', 'B-09', format('update public.players set self_level = 5 where id = %L', other), 'Самооцінку');
  perform qa.ok('free_2', 'B-09', qa.val(format('select self_level is null from public.players where id = %L', other)) = 'true', 'самооцінка лишилась порожньою');
  perform qa.expect_ok('free_2', 'B-09', format($q$select public.save_player_links(%L, 'R22334455', null, null, null)$q$, other));

  -- B-10: Free змінює чужого гравця з власником
  begin
    update public.players set full_name = 'HACKED' where id = owned;
    get diagnostics n = row_count;
    perform qa.ok('free_2', 'B-10', n = 0, 'qa_f2_new → qa_f2_owned: змінено рядків ' || n);
  exception when others then
    perform qa.ok('free_2', 'B-10', true, 'qa_f2_new → qa_f2_owned: відмова (' || sqlerrm || ')');
  end;
  perform qa.logout();

  perform qa.login('qa_free_2');
  begin
    update public.players set full_name = 'HACKED', self_level = 1 where id = owned;
    get diagnostics n = row_count;
    perform qa.ok('free_2', 'B-10', n = 0, 'qa_free_2 → qa_f2_owned: змінено рядків ' || n);
  exception when others then
    perform qa.ok('free_2', 'B-10', true, 'qa_free_2 → qa_f2_owned: відмова (' || sqlerrm || ')');
  end;
  -- не автор не може змінити й гравця без власника
  begin
    update public.players set full_name = 'HACKED' where id = other;
    get diagnostics n = row_count;
    perform qa.ok('free_2', 'B-10', n = 0, 'qa_free_2 → qa_f2_other (автор інший): змінено рядків ' || n);
  exception when others then
    perform qa.ok('free_2', 'B-10', true, 'qa_free_2 → qa_f2_other: відмова (' || sqlerrm || ')');
  end;
  perform qa.expect_error('free_2', 'B-10', format($q$select public.save_player_links(%L, 'R99887766', null, null, null)$q$, owned), 'прав');
  perform qa.logout();

  perform qa.ok('free_2', 'B-10', (select full_name = 'QA F2 Owned' and self_level = 5 from public.players where id = owned), 'дані qa_f2_owned без змін');
  perform qa.ok('free_2', 'B-10', (select full_name = 'QA F2 Other Edited' from public.players where id = other), 'дані qa_f2_other без змін');
end $$;

-- ============ B-11: запрошення ============
do $$
declare
  ph text := (select photo_url from public.players where telegram = 'larin_dmytro');
  inviter uuid := qa.uid('qa_free_2');
  pid uuid;
  inv uuid;
  n bigint;
begin
  perform qa.login('qa_free_2');
  perform qa.expect_ok('free_2', 'B-11', format(
    $q$insert into public.players (full_name, telegram, photo_url, city, gender, self_level) values ('QA F2 Invitee', 'qa_f2_invitee', %L, 'Київ', 'm', 4)$q$, ph));
  pid := qa.val($q$select id from public.players where telegram = 'qa_f2_invitee'$q$)::uuid;
  perform qa.ok('free_2', 'B-11', qa.val(format('select owner_id is null and self_level is null from public.players where id = %L', pid)) = 'true', 'внесено без власника, самооцінку скинуто');
  perform qa.expect_ok('free_2', 'B-11', format($q$select public.save_player_links(%L, 'R55566677', null, null, null)$q$, pid));
  perform qa.logout();

  inv := qa.register('qa_f2_invitee', 'QA F2 Invitee');
  perform qa.ok('free_2', 'B-11', (select owner_id = inv from public.players where id = pid), 'після входу owner_id = запрошений');
  perform qa.ok('free_2', 'B-11', (select created_by = inviter from public.players where id = pid), 'created_by лишився = той, хто вніс');

  perform qa.login('qa_f2_invitee');
  perform qa.ok('free_2', 'B-11', qa.val('select public.is_pro()') = 'false', 'запрошений — Free');
  perform qa.ok('free_2', 'B-11', qa.val(format('select rankedin_id from public.player_pro where player_id = %L', pid)) = 'R55566677', 'бачить свій player_pro з даними, внесеними раніше');
  perform qa.ok('free_2', 'B-11', qa.val(format('select id from public.players where owner_id = auth.uid()')) = pid::text, 'getMyPlayer повертає цей профіль');
  perform qa.expect_ok('free_2', 'B-11', format('update public.players set self_level = 4 where id = %L', pid));
  perform qa.ok('free_2', 'B-11', qa.val(format('select self_level from public.players where id = %L', pid)) = '4', 'власник ставить самооцінку');
  perform qa.logout();

  perform qa.login('qa_free_2');
  begin
    update public.players set full_name = 'Inviter Edit' where id = pid;
    get diagnostics n = row_count;
    perform qa.ok('free_2', 'B-11', n = 0, 'автор після привласнення не змінює профіль: рядків ' || n);
  exception when others then
    perform qa.ok('free_2', 'B-11', true, 'автор після привласнення: відмова (' || sqlerrm || ')');
  end;
  perform qa.logout();
end $$;

-- ============ B-12: другий профіль не привласнюється ============
do $$
declare
  ph text := (select photo_url from public.players where telegram = 'larin_dmytro');
  inv uuid := qa.uid('qa_f2_invitee');
  pid uuid := (select id from public.players where telegram = 'qa_f2_invitee');
  dup uuid;
begin
  -- а) ще одного гравця з ніком X внести не можна (нік унікальний)
  perform qa.login('qa_f2_new');
  perform qa.expect_error('free_2', 'B-12', format(
    $q$insert into public.players (full_name, telegram, photo_url) values ('QA F2 Invitee 2', 'qa_f2_invitee', %L)$q$, ph), 'duplicate|unique');
  perform qa.logout();
  -- б) повторний вхід X нічого не змінює
  perform qa.register('qa_f2_invitee', 'QA F2 Invitee');
  perform qa.ok('free_2', 'B-12', (select count(*) = 1 and min(id::text) = pid::text from public.players where owner_id = inv), 'повторний вхід: у X рівно один профіль');

  -- в) X уже має профіль (під іншим ніком, напр. змінений адміном), внесено гравця з ніком X → X входить
  dup := qa.register('qa_f2_dup', 'QA F2 Dup');
  insert into public.players (full_name, telegram, photo_url, owner_id, created_by)
  values ('QA F2 Dup Old', 'qa_f2_dup_old', ph, dup, dup);
  perform qa.login('qa_f2_new');
  perform qa.expect_ok('free_2', 'B-12', format(
    $q$insert into public.players (full_name, telegram, photo_url) values ('QA F2 Dup', 'qa_f2_dup', %L)$q$, ph));
  perform qa.logout();
  perform qa.expect_ok('free_2', 'B-12', $q$select qa.register('qa_f2_dup', 'QA F2 Dup')$q$);
  perform qa.ok('free_2', 'B-12', (select owner_id is null from public.players where telegram = 'qa_f2_dup'), 'другий профіль з ніком X не привласнено');
  perform qa.ok('free_2', 'B-12', (select count(*) = 1 from public.players where owner_id = dup), 'у X лишився один профіль');
end $$;

-- ============ B-13: новий Free без профілю ============
do $$
declare
  owned uuid := (select id from public.players where telegram = 'qa_f2_owned');
  np uuid;
begin
  np := qa.register('qa_f2_noprof', 'QA F2 NoProf');
  perform qa.ok('free_2', 'B-13', not exists (select 1 from public.players where owner_id = np), 'профілю гравця немає');
  perform qa.login('qa_f2_noprof');
  perform qa.expect_error('free_2', 'B-13', format('select public.cast_vote(%L::uuid, 5::smallint)', owned), 'створіть свій профіль');
  perform qa.expect_error('free_2', 'B-13', format('select public.cast_skills(%L::uuid, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', owned), 'створіть свій профіль');
  perform qa.expect_error('free_2', 'B-13', format($q$select public.save_comment(%L::uuid, 'Нормальний гравець')$q$, owned), 'створіть свій профіль');
  perform qa.expect_error('free_2', 'B-13', 'select public.set_my_skills(5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint, 5::smallint)', 'створіть свій профіль');
  perform qa.expect_error('free_2', 'B-13', format('select public.set_my_voice(%L)', owned::text || '/1.webm'), 'створіть свій профіль');
  perform qa.logout();
  perform qa.ok('free_2', 'B-13',
    not exists (select 1 from public.votes where voter_id = np)
    and not exists (select 1 from public.skill_votes where voter_id = np)
    and not exists (select 1 from public.player_comments where author_id = np), 'нічого не записано');
end $$;

select qa.report('free_2');
