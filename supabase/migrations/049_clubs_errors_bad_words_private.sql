-- 049. Блок QA «Низька»:
--   COACH-05 — довга назва клубу / міста: зрозуміла помилка замість сирої помилки Postgres;
--   COACH-06 — повторний тренер у тому ж клубі, «зняття» не-тренера, неіснуючий клуб — помилка, а не мовчазний «успіх»;
--   GUEST-F-09 — список нецензурних слів читають лише адміністратори; відгуки приходять з готовим списком слів для розмиття;
--   SUPER-A-05/07 — повторний адміністратор і зняття за «@ніком» / неіснуючим ніком — зрозуміла помилка;
--   PRO-CARD-03 — однаковий рівень → однакове місце в рейтингу;
--   RATE-F-03 — переноси рядків у відгуку зберігаються.

-- ================= Клуби й тренери =================
create or replace function public.superadmin_club_check(p_name text, p_city text)
returns void language plpgsql immutable as $$
begin
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Вкажіть назву клубу'; end if;
  if char_length(btrim(p_name)) > 80 then raise exception 'Назва клубу — до 80 символів'; end if;
  if char_length(btrim(coalesce(p_city, ''))) < 2 then raise exception 'Вкажіть місто'; end if;
  if char_length(btrim(p_city)) > 60 then raise exception 'Місто — до 60 символів'; end if;
end $$;
revoke all on function public.superadmin_club_check(text, text) from public;

create or replace function public.superadmin_add_club(p_name text, p_city text, p_region text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  nid bigint;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  perform public.superadmin_club_check(p_name, p_city);
  if exists (select 1 from clubs where lower(name) = lower(btrim(p_name)) and lower(city) = lower(btrim(p_city))) then
    raise exception 'Такий клуб у цьому місті вже є';
  end if;
  insert into clubs (name, city, region) values (btrim(p_name), btrim(p_city), nullif(btrim(coalesce(p_region, '')), ''))
  returning id into nid;
  return nid;
end $$;

create or replace function public.superadmin_update_club(p_id bigint, p_name text, p_city text, p_region text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  perform public.superadmin_club_check(p_name, p_city);
  update clubs set name = btrim(p_name), city = btrim(p_city), region = nullif(btrim(coalesce(p_region, '')), '') where id = p_id;
  if not found then raise exception 'Клуб не знайдено — можливо, його вже видалили'; end if;
exception when unique_violation then
  raise exception 'Такий клуб у цьому місті вже є';
end $$;

create or replace function public.superadmin_delete_club(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from clubs where id = p_id; -- прив'язки тренерів видаляються каскадом
  if not found then raise exception 'Клуб не знайдено — можливо, його вже видалили'; end if;
end $$;

create or replace function public.superadmin_add_coach(p_club bigint, p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(btrim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
  pid uuid;
  club text;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  select name into club from clubs where id = p_club;
  if club is null then raise exception 'Клуб не знайдено'; end if;
  select id into pid from players where telegram = tg;
  if pid is null then raise exception 'Гравця @% немає в базі — спершу додайте його', tg; end if;
  if exists (select 1 from coach_clubs where player_id = pid and club_id = p_club) then
    raise exception '@% уже тренер у клубі %', tg, club;
  end if;
  insert into coach_clubs (player_id, club_id, created_by) values (pid, p_club, auth.uid());
end $$;

create or replace function public.superadmin_remove_coach(p_club bigint, p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from coach_clubs where club_id = p_club and player_id = p_player;
  if not found then raise exception 'Цей гравець не тренер у цьому клубі'; end if;
end $$;

-- ================= Нецензурні слова: лише адміністраторам =================
drop policy if exists "bad words: read" on public.bad_words;
create policy "bad words: read" on public.bad_words for select to authenticated using (public.is_admin());
revoke all on public.bad_words from anon, authenticated;
grant select on public.bad_words to authenticated;

-- Слова тексту, які треба розмити. Те саме правило, що в src/lib/profanity.ts: слово — послідовність літер,
-- цифр і «@»; латиниця-«двійники» та ё/і/ї/є/ґ зводяться до кирилиці; шаблон без «*» — «слово починається з»,
-- «*» — будь-які символи. Повертає самі слова (як у тексті), без шаблонів — список шаблонів назовні не віддаємо.
create or replace function public.bad_tokens(p_body text)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct t.w), '{}')
  from regexp_split_to_table(coalesce(p_body, ''), '[^[:alpha:][:digit:]@]+') as t(w)
  where t.w ~ '[[:alpha:]]'
    and exists (
      select 1 from bad_words b
      where translate(lower(t.w), 'aeopcxykmth30@ёіїєґ', 'аеорсхукмтнзоаеииег')
            like replace(replace(replace(translate(lower(btrim(b.pattern)), 'aeopcxykmth30@ёіїєґ', 'аеорсхукмтнзоаеииег'),
                                         '%', '\%'), '_', '\_'), '*', '%')
                 || case when b.pattern like '%*%' then '' else '%' end
    )
$$;
revoke all on function public.bad_tokens(text) from public;

-- Відгуки: ті самі правила доступу (020) + слова для розмиття.
drop function if exists public.player_comments_list(uuid);
create function public.player_comments_list(p_player uuid)
returns table (id bigint, author_name text, author_telegram text, author_player_id uuid, body text,
               created_at timestamptz, updated_at timestamptz, hidden boolean, mine boolean, bad text[])
language plpgsql stable security definer set search_path = public as $$
declare
  sa boolean := public.is_superadmin();
begin
  if not (public.is_pro() or public.is_admin()) then raise exception 'Доступно в Pro'; end if;
  return query
    select c.id, pr.display_name, pr.telegram, pl.id, c.body, c.created_at, c.updated_at, c.hidden_at is not null,
           c.author_id = auth.uid(), public.bad_tokens(c.body)
    from player_comments c
    join profiles pr on pr.id = c.author_id
    left join players pl on pl.owner_id = c.author_id
    where c.player_id = p_player and (c.hidden_at is null or sa or c.author_id = auth.uid())
    order by c.updated_at desc;
end $$;
revoke all on function public.player_comments_list(uuid) from public;
grant execute on function public.player_comments_list(uuid) to authenticated;

-- ================= Адміністратори =================
create or replace function public.superadmin_add_admin(p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(btrim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if tg !~ '^[a-z0-9_]{4,32}$' then raise exception 'Неправильний нік: потрібен @username або t.me/username'; end if;
  if exists (select 1 from profiles where telegram = tg and is_superadmin) then raise exception 'Це суперадміністратор'; end if;
  if exists (select 1 from admin_grants where telegram = tg) then raise exception '@% уже адміністратор', tg; end if;
  insert into admin_grants (telegram, created_by) values (tg, auth.uid());
  update profiles set is_admin = true where telegram = tg;
end $$;

create or replace function public.superadmin_remove_admin(p_telegram text)
returns void language plpgsql security definer set search_path = public as $$
declare
  tg text := lower(regexp_replace(btrim(coalesce(p_telegram, '')), '^(https?://)?(t\.me/|telegram\.me/)?@?', ''));
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  delete from admin_grants where telegram = tg;
  if not found and not exists (select 1 from profiles where telegram = tg and is_admin) then
    raise exception '@% не адміністратор', tg;
  end if;
  update profiles set is_admin = false where telegram = tg and not is_superadmin;
end $$;

-- ================= Місце в рейтингу: рівні рівні — одне місце =================
create or replace function public.player_rank(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  res jsonb;
begin
  if not (public.is_pro()
          or coalesce((select is_superadmin from profiles where id = auth.uid()), false)
          or exists (select 1 from players where id = p_player and owner_id = auth.uid())) then
    raise exception 'Місце в рейтингу доступне в Pro';
  end if;

  -- rank(): однаковий рівень (до сотих, як показуємо) — однакове місце, а не порядок за id гравця
  with cur as (
    select r.*,
           rank() over (partition by r.letter order by round(r.sys, 2) desc) place,
           count(*) over (partition by r.letter) total,
           rank() over (partition by r.letter, r.city order by round(r.sys, 2) desc) region_place,
           count(*) over (partition by r.letter, r.city) region_total
    from public.rated_players() r
  ),
  prev as (
    select r.player_id, r.letter,
           rank() over (partition by r.letter order by round(r.sys, 2) desc) place
    from public.rated_players(now() - interval '7 days') r
  )
  select jsonb_build_object(
           'rated', true,
           'letter', c.letter,
           'sys', round(c.sys, 2),
           'place', c.place,
           'total', c.total,
           'weaker', (select count(*) from cur o where o.letter = c.letter and round(o.sys, 2) < round(c.sys, 2)),
           'region', c.city,
           'region_place', case when c.city is null then null else c.region_place end,
           'region_total', case when c.city is null then null else c.region_total end,
           'week_change', (select pv.place - c.place from prev pv where pv.player_id = c.player_id and pv.letter = c.letter))
    into res
  from cur c
  where c.player_id = p_player;

  return coalesce(res, jsonb_build_object('rated', false));
end $$;

-- ================= Відгук: переноси рядків зберігаються =================
create or replace function public.save_comment(p_player uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
  b text := coalesce(p_body, '');
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб залишити відгук, створіть свій профіль гравця'; end if;
  if my_player = p_player then raise exception 'Про себе відгук не залишають'; end if;
  -- пробіли всередині рядка — один; порожніх рядків поспіль — не більше одного
  b := regexp_replace(b, E'\r\n?', E'\n', 'g');
  b := regexp_replace(b, E'[ \t\f\u00a0]+', ' ', 'g');
  b := regexp_replace(b, E' *\n *', E'\n', 'g');
  b := regexp_replace(b, E'\n{3,}', E'\n\n', 'g');
  b := btrim(b, E' \n');
  if b = '' then
    delete from player_comments where player_id = p_player and author_id = uid;
    return;
  end if;
  if char_length(b) < 3 then raise exception 'Відгук закороткий — напишіть хоча б 3 символи'; end if;
  if char_length(b) > 500 then raise exception 'Відгук задовгий (до 500 символів)'; end if;
  insert into player_comments (player_id, author_id, body) values (p_player, uid, b)
  on conflict (player_id, author_id) do update set body = excluded.body, updated_at = now();
end $$;

select 'ok' as migration_049;
