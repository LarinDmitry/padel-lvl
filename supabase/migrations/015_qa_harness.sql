-- QA: тестові акаунти за ролями й інструменти для перевірки прав у SQL Editor.
-- Вхід на сайт можливий лише через Telegram, тому ролі перевіряються на рівні бази:
-- qa.login('<нік>') виконує наступні запити так, як їх виконав би цей користувач через API
-- (роль authenticated + JWT з його id), RLS і функції бачать його auth.uid().
-- Перед запуском продакшену: drop schema qa cascade; видалити користувачів qa_* (див. qa.purge()).

-- ============ Акаунти ============
insert into public.admin_grants (telegram) values ('qa_admin_1'), ('qa_admin_2') on conflict do nothing;

with src as (select photo_url from public.players where telegram = 'larin_dmytro'),
t(n, tg, name, lvl, super) as (values
  (1, 'qa_free_1',  'QA Free 1',      3, false),
  (2, 'qa_free_2',  'QA Free 2',      5, false),
  (3, 'qa_pro_1',   'QA Pro 1',       4, false),
  (4, 'qa_pro_2',   'QA Pro 2',       6, false),
  (5, 'qa_admin_1', 'QA Admin 1',     7, false),
  (6, 'qa_admin_2', 'QA Admin 2',     5, false),
  (7, 'qa_super_2', 'QA Superadmin 2', 8, true)),
u as (
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  select ('00000000-0000-4000-b000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         tg || '@qa.padel-lvl.app', now(), '{"provider":"email","providers":["email"]}', '{"test":true,"qa":true}', now(), now(),
         '', '', '', '', '', '', '', ''
  from t
  on conflict (id) do nothing returning id),
pr as (
  insert into public.profiles (id, telegram_id, telegram, display_name, is_test, is_superadmin)
  select ('00000000-0000-4000-b000-00000000000' || n)::uuid, -(100 + n), tg, name, true, super from t
  on conflict (id) do nothing returning id)
insert into public.players (full_name, telegram, photo_url, city, gender, self_level, owner_id, created_by)
select t.name, t.tg, src.photo_url, 'Київ', 'm', t.lvl, ('00000000-0000-4000-b000-00000000000' || t.n)::uuid, ('00000000-0000-4000-b000-00000000000' || t.n)::uuid
from t cross join src
on conflict (telegram) do nothing;

-- Pro на рік для двох Pro-тестувальників
insert into public.pro_subscriptions (user_id, source, ends_at, note)
select id, 'test', now() + interval '365 days', 'QA'
from public.profiles p
where telegram in ('qa_pro_1', 'qa_pro_2')
  and not exists (select 1 from public.pro_subscriptions s where s.user_id = p.id and s.revoked_at is null and s.ends_at > now());

-- ============ Інструменти ============
create schema if not exists qa;
revoke all on schema qa from public;
grant usage on schema qa to anon, authenticated;

create table if not exists qa.results (
  id bigint generated always as identity primary key,
  tester text not null,
  case_id text not null,
  ok boolean not null,
  note text,
  at timestamptz not null default now()
);

create or replace function qa.uid(p_tg text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.profiles where telegram = lower(p_tg)
$$;

/** Наступні запити — від імені користувача (як через API з його JWT). */
create or replace function qa.login(p_tg text) returns uuid
language plpgsql as $$
declare
  u uuid := qa.uid(p_tg);
begin
  if u is null then raise exception 'qa: немає користувача %', p_tg; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('role', 'authenticated', true);
  return u;
end $$;

/** Гість без входу (роль anon). */
create or replace function qa.anon() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', 'anon', true);
  perform set_config('role', 'anon', true);
end $$;

/** Повернутися в postgres (SQL Editor). */
create or replace function qa.logout() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'none', true);
end $$;

/** Записати результат перевірки (працює під будь-якою роллю). */
create or replace function qa.ok(p_tester text, p_case text, p_cond boolean, p_note text default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  insert into qa.results (tester, case_id, ok, note) values (p_tester, p_case, coalesce(p_cond, false),
    case when p_cond is null then coalesce(p_note, '') || ' [NULL]' else p_note end);
  return coalesce(p_cond, false);
end $$;

/** Запит має впасти з помилкою (за бажанням — що збігається із шаблоном regex, без урахування регістру). */
create or replace function qa.expect_error(p_tester text, p_case text, p_sql text, p_pattern text default null) returns boolean
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return qa.ok(p_tester, p_case, p_pattern is null or sqlerrm ~* p_pattern, 'помилка: ' || sqlerrm);
  end;
  return qa.ok(p_tester, p_case, false, 'очікували помилку, але запит пройшов: ' || left(p_sql, 120));
end $$;

/** Запит має пройти без помилки. */
create or replace function qa.expect_ok(p_tester text, p_case text, p_sql text) returns boolean
language plpgsql as $$
begin
  execute p_sql;
  return qa.ok(p_tester, p_case, true, null);
exception when others then
  return qa.ok(p_tester, p_case, false, 'помилка: ' || sqlerrm);
end $$;

/** Значення першого стовпця першого рядка як текст (null, якщо рядків немає); помилка → 'ERROR: …'. */
create or replace function qa.val(p_sql text) returns text
language plpgsql as $$
declare
  r text;
begin
  execute 'select (' || p_sql || ')::text' into r;
  return r;
exception when others then
  return 'ERROR: ' || sqlerrm;
end $$;

/** Скільки рядків повертає запит; помилка → -1. */
create or replace function qa.cnt(p_sql text) returns bigint
language plpgsql as $$
declare
  r bigint;
begin
  execute 'select count(*) from (' || p_sql || ') x' into r;
  return r;
exception when others then
  return -1;
end $$;

/** Очистити результати тестувальника перед прогоном. */
create or replace function qa.reset(p_tester text) returns void
language sql security definer as $$ delete from qa.results where tester = p_tester $$;

/** Підсумок прогону одним рядком. */
create or replace function qa.report(p_tester text) returns text
language sql stable security definer as $$
  select format('%s: PASS %s / FAIL %s', p_tester, count(*) filter (where ok), count(*) filter (where not ok)) || E'\n' ||
         coalesce(string_agg(case when ok then 'PASS ' else 'FAIL ' end || case_id || coalesce(' — ' || note, ''), E'\n' order by id), '')
  from qa.results where tester = p_tester
$$;

/** «Новий користувач входить через Telegram» — те саме, що робить функція telegram-auth. */
create or replace function qa.register(p_tg text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  u uuid := qa.uid(p_tg);
begin
  if u is null then
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', lower(p_tg) || '@qa.padel-lvl.app', now(),
            '{"provider":"email","providers":["email"]}', '{"test":true,"qa":true}', now(), now());
    insert into profiles (id, telegram_id, telegram, display_name, is_test)
    values (u, -(1000 + floor(random() * 100000))::bigint, lower(p_tg), p_name, true);
  end if;
  if not exists (select 1 from players where owner_id = u) then
    update players set owner_id = u where telegram = lower(p_tg) and owner_id is null;
  end if;
  return u;
end $$;

/** Видалити користувача QA і все, що він створив (крім сторонніх гравців). */
create or replace function qa.drop_user(p_tg text) returns void
language plpgsql security definer set search_path = public as $$
declare
  u uuid := qa.uid(p_tg);
begin
  if u is null then return; end if;
  if not exists (select 1 from profiles where id = u and is_test) then raise exception 'qa: % не тестовий', p_tg; end if;
  delete from players where owner_id = u;
  delete from auth.users where id = u;
end $$;

/** Тестовий гравець-«мішень» з чистими даними. p_owned: true — у гравця є свій акаунт, false — внесений кимось іншим. */
create or replace function qa.fixture(p_tg text, p_name text, p_self smallint default null, p_owned boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(p_tg);
  u uuid;
  pid uuid;
begin
  if tg !~ '^qa_' then raise exception 'qa: фікстура має починатися з qa_'; end if;
  perform qa.drop_user(tg);
  delete from players where telegram = tg;
  delete from admin_grants where telegram = tg;
  if p_owned then
    u := qa.register(tg, p_name);
  end if;
  insert into players (full_name, telegram, photo_url, city, gender, self_level, owner_id, created_by)
  select p_name, tg, photo_url, 'Київ', 'm', case when p_owned then p_self end, u, u
  from players where telegram = 'larin_dmytro'
  returning id into pid;
  return pid;
end $$;

/** Перед продакшеном: видалити всіх qa_* і схему. */
create or replace function qa.purge() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from players where telegram like 'qa\_%';
  delete from auth.users where id in (select id from profiles where telegram like 'qa\_%' and is_test);
  delete from admin_grants where telegram like 'qa\_%';
end $$;

revoke all on all functions in schema qa from public;
grant execute on function qa.ok(text, text, boolean, text), qa.expect_error(text, text, text, text), qa.expect_ok(text, text, text),
  qa.val(text), qa.cnt(text), qa.logout(), qa.uid(text) to anon, authenticated;
revoke all on qa.results from anon, authenticated;

select telegram, is_admin, is_superadmin, pro_until is not null and pro_until > now() as pro
from public.profiles where telegram like 'qa\_%' order by telegram;
