-- 025: картка гравця (ідея 7, етап 1, issue #7).
--  * країна гравця (прапор на картці);
--  * вирізане фото без фону: готується заздалегідь у GitHub Actions, щойно гравцю змінили фото;
--  * розрахунок цифр картки лише з оцінок інших людей і знімок картки (player_cards).
-- Міграція лише додає нове: наявні таблиці й функції не змінюються.

-- ============ Країна ============
alter table public.players add column if not exists country text not null default 'UA';
alter table public.players drop constraint if exists players_country_iso;
alter table public.players add constraint players_country_iso check (country ~ '^[A-Z]{2}$');

-- ============ Вирізане фото ============
-- Оригінал фото (≥1000 px) браузер кладе в приватне сховище card-src/<uid>/…; Action вирізає фон,
-- кладе WebP у публічне cutouts/<player_id>/… і видаляє оригінал. Для старих гравців джерело — аватар 400×400.
create table if not exists public.player_cutouts (
  player_id uuid primary key references public.players (id) on delete cascade,
  src_path text,              -- оригінал у card-src, що чекає на вирізання (null — немає)
  src_photo_url text,         -- до якого аватара зроблено оригінал
  cutout_url text,            -- готове вирізане фото
  cutout_photo_url text,      -- з якої версії аватара зроблено cutout_url
  attempts smallint not null default 0,
  error text,
  error_photo_url text,
  updated_at timestamptz not null default now()
);
alter table public.player_cutouts enable row level security;
revoke all on public.player_cutouts from anon, authenticated;
grant all on public.player_cutouts to service_role;

-- Оригінали, які вже не потрібні (замінені новішими): Action їх видаляє.
create table if not exists public.card_src_trash (
  path text primary key,
  at timestamptz not null default now()
);
alter table public.card_src_trash enable row level security;
revoke all on public.card_src_trash from anon, authenticated;
grant all on public.card_src_trash to service_role;

-- Скільки нових фото для картки завантажив користувач (ліміт на добу).
create table if not exists public.cutout_requests (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists cutout_requests_idx on public.cutout_requests (user_id, at);
alter table public.cutout_requests enable row level security;
revoke all on public.cutout_requests from anon, authenticated;
grant all on public.cutout_requests to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-src', 'card-src', false, 3145728, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cutouts', 'cutouts', true, 2097152, array['image/webp', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- card-src: користувач лише завантажує у свою теку; читає й видаляє тільки сервіс (Action).
drop policy if exists "card-src: upload own" on storage.objects;
create policy "card-src: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'card-src' and (storage.foldername(name))[1] = auth.uid()::text);
-- cutouts: пише лише сервіс (політик на запис немає), читають усі (публічний бакет).

-- Хто може змінювати гравця (так само, як політика оновлення players).
create or replace function public.can_edit_player(p_player uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from players p
    where p.id = p_player
      and (p.owner_id = auth.uid() or (p.owner_id is null and p.created_by = auth.uid()) or public.is_admin())
  );
$$;

-- Браузер повідомляє: для поточного фото гравця завантажено оригінал. Викликати ПІСЛЯ збереження players.photo_url.
create or replace function public.set_photo_source(p_player uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  old_path text;
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  if not public.can_edit_player(p_player) then raise exception 'Недостатньо прав'; end if;
  if p_path is null or p_path !~ ('^' || uid::text || '/[A-Za-z0-9_-]{8,64}\.(jpg|webp)$') then
    raise exception 'Некоректний шлях до фото';
  end if;
  if not public.is_admin()
     and (select count(*) from cutout_requests where user_id = uid and at > now() - interval '1 day') >= 10 then
    raise exception 'Забагато нових фото за добу (до 10). Спробуйте завтра.';
  end if;
  insert into cutout_requests (user_id) values (uid);
  select src_path into old_path from player_cutouts where player_id = p_player;
  if old_path is not null and old_path <> p_path then
    insert into card_src_trash (path) values (old_path) on conflict do nothing;
  end if;
  insert into player_cutouts (player_id, src_path, src_photo_url, updated_at)
  select p_player, p_path, p.photo_url, now() from players p where p.id = p_player
  on conflict (player_id) do update
    set src_path = excluded.src_path, src_photo_url = excluded.src_photo_url, updated_at = now();
end $$;

-- Чи був у користувача щойно запит на вирізання (для Edge Function, що запускає Action).
create or replace function public.cutout_recent_request(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cutout_requests where user_id = p_user and at > now() - interval '10 minutes');
$$;

-- Черга для Action: гравці, у яких вирізане фото відсутнє або зроблене зі старого аватара.
create or replace function public.cutout_queue(p_limit integer default 50)
returns table (player_id uuid, kind text, source text, photo_url text)
language plpgsql security definer set search_path = public as $$
begin
  -- оригінал, зроблений для старого аватара (фото змінили без нового оригіналу), більше не потрібен
  insert into card_src_trash (path)
    select c.src_path from player_cutouts c join players p on p.id = c.player_id
    where c.src_path is not null and c.src_photo_url is distinct from p.photo_url
  on conflict do nothing;
  update player_cutouts c set src_path = null
    from players p
    where p.id = c.player_id and c.src_path is not null and c.src_photo_url is distinct from p.photo_url;

  return query
    select p.id,
           case when c.src_path is not null then 'src' else 'photo' end,
           coalesce(c.src_path, p.photo_url),
           p.photo_url
    from players p
    left join player_cutouts c on c.player_id = p.id
    where p.photo_url is not null
      and (c.player_id is null or c.src_path is not null or c.cutout_photo_url is distinct from p.photo_url)
      and (c.player_id is null or c.attempts < 3 or c.error_photo_url is distinct from p.photo_url)
    order by (c.src_path is not null) desc, p.updated_at desc
    limit greatest(1, least(p_limit, 200));
end $$;

-- Результат Action. Повертає шлях попереднього вирізаного фото в бакеті cutouts (щоб видалити), або null.
create or replace function public.cutout_done(p_player uuid, p_photo_url text, p_src_path text, p_cutout_url text, p_error text)
returns text language plpgsql security definer set search_path = public as $$
declare
  old_url text;
begin
  if not exists (select 1 from players where id = p_player) then return null; end if;
  insert into player_cutouts (player_id) values (p_player) on conflict do nothing;
  if p_error is not null then
    update player_cutouts
      set attempts = case when error_photo_url is not distinct from p_photo_url then attempts + 1 else 1 end,
          error = left(p_error, 500), error_photo_url = p_photo_url, updated_at = now()
      where player_id = p_player;
    return null;
  end if;
  select cutout_url into old_url from player_cutouts where player_id = p_player;
  update player_cutouts
    set cutout_url = p_cutout_url, cutout_photo_url = p_photo_url, attempts = 0, error = null, error_photo_url = null,
        src_path = case when src_path is not distinct from p_src_path then null else src_path end,
        updated_at = now()
    where player_id = p_player;
  return case when old_url is distinct from p_cutout_url then old_url end;
end $$;

-- Забрати шляхи з кошика (Action видаляє файли).
create or replace function public.card_src_trash_take(p_limit integer default 100)
returns setof text language sql security definer set search_path = public as $$
  delete from card_src_trash where path in (select path from card_src_trash order by at limit p_limit) returning path;
$$;

revoke all on function public.can_edit_player(uuid) from public;
revoke all on function public.set_photo_source(uuid, text) from public;
revoke all on function public.cutout_recent_request(uuid) from public;
revoke all on function public.cutout_queue(integer) from public;
revoke all on function public.cutout_done(uuid, text, text, text, text) from public;
revoke all on function public.card_src_trash_take(integer) from public;
grant execute on function public.can_edit_player(uuid) to authenticated;
grant execute on function public.set_photo_source(uuid, text) to authenticated;
grant execute on function public.cutout_recent_request(uuid) to service_role;
grant execute on function public.cutout_queue(integer) to service_role;
grant execute on function public.cutout_done(uuid, text, text, text, text) to service_role;
grant execute on function public.card_src_trash_take(integer) to service_role;

-- ============ Цифри картки ============
-- Усі коефіцієнти — тут, в одному місці (див. issue #7, «Як рахуються цифри»).
create or replace function public.player_card_calc(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c_admin_w   constant numeric := 2;     -- вага оцінки адміністратора (як у рівні системи)
  c_prior     constant numeric := 3;     -- скільки «віртуальних» оцінок середнього категорії домішуємо
  c_trim_from constant integer := 7;     -- з якої кількості оцінок обрізаємо крайні
  c_trim      constant numeric := 0.10;  -- яку частку обрізаємо з кожного боку
  c_min_votes constant integer := 3;     -- підтверджена категорія (MIN_CONFIDENT_VOTES)
  c_min_skill constant integer := 3;     -- скільки людей мають оцінити навички
  -- картку можна створити лише коли є і те, і те (confirmed)
  c_level_w   constant numeric := 0.6;   -- вага рівня в загальному балі (решта — навички)
  c_lvl_base  constant numeric := 40;    -- бали рівня: 40 + (рівень − 1) × 7 → D = 40 … A = 96
  c_lvl_step  constant numeric := 7;
  n_votes integer;
  sys numeric;
  cat integer;
  grp text;
  lvl_pts numeric;
  n_skill integer;
  skills jsonb;
  overall integer;
begin
  select count(*), sum(level * case when is_admin then c_admin_w else 1 end) / nullif(sum(case when is_admin then c_admin_w else 1 end), 0)
    into n_votes, sys
    from votes where player_id = p_player;
  cat := case when sys is null then null else least(9, greatest(1, round(sys)))::int end;
  grp := case when cat is null then null when cat <= 2 then 'D' when cat <= 5 then 'C' when cat <= 8 then 'B' else 'A' end;
  lvl_pts := case when sys is null then null else c_lvl_base + (sys - 1) * c_lvl_step end;
  select count(*) into n_skill from skill_votes where player_id = p_player;

  if n_skill >= c_min_skill and grp is not null then
    with sv as (
      select k.skill, k.val::numeric as val, case when coalesce(pr.is_admin, false) then c_admin_w else 1 end as w
      from skill_votes v
      left join profiles pr on pr.id = v.voter_id
      cross join lateral (values ('attack', v.attack), ('defense', v.defense), ('technique', v.technique),
                                 ('tactics', v.tactics), ('speed', v.speed), ('mental', v.mental)) k (skill, val)
      where v.player_id = p_player and k.val is not null
    ), ranked as (
      select skill, val, w,
             row_number() over (partition by skill order by val) as rn,
             count(*) over (partition by skill) as n
      from sv
    ), kept as (
      select skill, val, w from ranked r,
        lateral (select case when r.n >= c_trim_from then greatest(1, floor(r.n * c_trim))::int else 0 end as k) t
      where r.rn > t.k and r.rn <= r.n - t.k
    ), own as (
      select skill, sum(val * w) as s, sum(w) as ws from kept group by skill
    ), lvl as (
      -- рівень системи кожного гравця → буква категорії (для середнього по категорії)
      select player_id, sum(level * case when is_admin then c_admin_w else 1 end) / sum(case when is_admin then c_admin_w else 1 end) as s
      from votes group by player_id
    ), peers as (
      select k.skill, k.val::numeric as val,
             case when round(l.s) <= 2 then 'D' when round(l.s) <= 5 then 'C' when round(l.s) <= 8 then 'B' else 'A' end as g
      from skill_votes v
      join lvl l on l.player_id = v.player_id
      cross join lateral (values ('attack', v.attack), ('defense', v.defense), ('technique', v.technique),
                                 ('tactics', v.tactics), ('speed', v.speed), ('mental', v.mental)) k (skill, val)
      where k.val is not null
    ), prior_avg as (
      select s.skill, coalesce(avg(p.val) filter (where p.g = grp), avg(p.val), 5.5) as a
      from (values ('attack'), ('defense'), ('technique'), ('tactics'), ('speed'), ('mental')) s (skill)
      left join peers p on p.skill = s.skill
      group by s.skill
    )
    select jsonb_object_agg(pr.skill,
             least(99, greatest(1, round(10 * (coalesce(o.s, 0) + c_prior * pr.a) / (coalesce(o.ws, 0) + c_prior))))::int)
      into skills
      from prior_avg pr left join own o on o.skill = pr.skill;
  end if;

  if lvl_pts is not null then
    overall := round(case when skills is null then lvl_pts
                          else c_level_w * lvl_pts + (1 - c_level_w) *
                               (select avg(value::numeric) from jsonb_each_text(skills)) end)::int;
    overall := least(99, greatest(1, overall));
  end if;

  return jsonb_build_object(
    'level_votes', n_votes,
    'min_votes', c_min_votes,
    'confirmed', n_votes >= c_min_votes and skills is not null,
    'system', round(sys, 2),
    'category', cat,
    'overall', overall,
    'skill_raters', n_skill,
    'min_skill_raters', c_min_skill,
    'skills', skills
  );
end $$;
revoke all on function public.player_card_calc(uuid) from public;

-- ============ Знімок картки ============
-- Картка фіксується під час збереження: на профілі видно саме знімок, а не живі цифри.
create table if not exists public.player_cards (
  player_id uuid primary key references public.players (id) on delete cascade,
  category smallint not null check (category between 1 and 9),
  overall smallint not null check (overall between 1 and 99),
  skills jsonb,                 -- {"attack":78,…} або null, поки навички оцінили менше 3 людей
  level_votes integer not null,
  skill_raters integer not null,
  surname text not null,
  country text not null,
  photo_url text not null,      -- вирізане фото (або аватар, якщо вирізати не вдалося)
  photo_cutout boolean not null,
  photo_x real not null default 0 check (photo_x between -1 and 1),
  photo_y real not null default 0 check (photo_y between -1 and 1),
  photo_scale real not null default 1 check (photo_scale between 0.5 and 2),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  generated_at timestamptz not null default now(), -- коли востаннє оновлено цифри (ліміт раз на добу)
  updated_at timestamptz not null default now()
);
alter table public.player_cards enable row level security;
drop policy if exists "cards: read visible players" on public.player_cards;
-- картку видно тим, кому видно гравця (тестові — лише тестовим акаунтам і суперадміну)
create policy "cards: read visible players" on public.player_cards for select to anon, authenticated
  using (exists (select 1 from public.players p where p.id = player_id));
revoke all on public.player_cards from anon, authenticated;
grant select on public.player_cards to anon, authenticated;
grant all on public.player_cards to service_role;

-- Хто може створювати й оновлювати картку: власник профілю з чинним Pro або суперадмін (для будь-кого).
create or replace function public.can_make_card(p_player uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_superadmin()
      or (public.is_pro() and exists (select 1 from players where id = p_player and owner_id = auth.uid()));
$$;

-- Дані для вікна «Моя картка»: поточні цифри, фото, збережений знімок і чи можна оновити.
create or replace function public.player_card_preview(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  calc jsonb;
  pl players;
  cu player_cutouts;
  card player_cards;
  photo_status text;
begin
  if not public.can_make_card(p_player) then raise exception 'Картка гравця доступна в Pro'; end if;
  select * into pl from players where id = p_player;
  if pl.id is null then raise exception 'Гравця не знайдено'; end if;
  calc := public.player_card_calc(p_player);
  select * into cu from player_cutouts where player_id = p_player;
  select * into card from player_cards where player_id = p_player;
  photo_status := case
    when cu.cutout_url is not null and cu.cutout_photo_url is not distinct from pl.photo_url and cu.src_path is null then 'ready'
    when cu.attempts >= 3 and cu.error_photo_url is not distinct from pl.photo_url then 'failed'
    else 'pending' end;
  return calc || jsonb_build_object(
    'surname', split_part(pl.full_name, ' ', 1),
    'country', pl.country,
    'avatar_url', pl.photo_url,
    'cutout_url', case when cu.cutout_photo_url is not distinct from pl.photo_url then cu.cutout_url end,
    'photo_status', photo_status,
    'card', case when card.player_id is null then null else to_jsonb(card) end,
    'unlimited', public.is_superadmin(),
    'next_update_at', case when card.player_id is null or public.is_superadmin() then null
                           else card.generated_at + interval '1 day' end
  );
end $$;

-- Зберегти (оновити) картку. Цифри рахує база — клієнт передає лише положення фото.
create or replace function public.save_player_card(p_player uuid, p_x real, p_y real, p_scale real)
returns void language plpgsql security definer set search_path = public as $$
declare
  calc jsonb;
  pl players;
  cu player_cutouts;
  card player_cards;
  v_photo text;
  v_cut boolean;
  changed boolean;
begin
  if not public.can_make_card(p_player) then raise exception 'Картка гравця доступна в Pro'; end if;
  select * into pl from players where id = p_player;
  calc := public.player_card_calc(p_player);
  if not (calc ->> 'confirmed')::boolean then
    raise exception 'Картка відкриється після % оцінок рівня і % оцінок навичок (зараз % і %)',
      calc ->> 'min_votes', calc ->> 'min_skill_raters', calc ->> 'level_votes', calc ->> 'skill_raters';
  end if;
  select * into cu from player_cutouts where player_id = p_player;
  v_cut := cu.cutout_url is not null and cu.cutout_photo_url is not distinct from pl.photo_url;
  v_photo := case when v_cut then cu.cutout_url else pl.photo_url end;
  select * into card from player_cards where player_id = p_player for update;

  changed := card.player_id is null
    or card.category is distinct from (calc ->> 'category')::smallint
    or card.overall is distinct from (calc ->> 'overall')::smallint
    or card.skills is distinct from nullif(calc -> 'skills', 'null'::jsonb)
    or card.photo_url is distinct from v_photo
    or card.surname is distinct from split_part(pl.full_name, ' ', 1)
    or card.country is distinct from pl.country;

  if card.player_id is not null and changed and not public.is_superadmin()
     and card.generated_at > now() - interval '1 day' then
    raise exception 'Оновити картку можна раз на добу — після %',
      to_char((card.generated_at + interval '1 day') at time zone 'Europe/Kyiv', 'DD.MM HH24:MI');
  end if;

  insert into player_cards (player_id, category, overall, skills, level_votes, skill_raters, surname, country,
                            photo_url, photo_cutout, photo_x, photo_y, photo_scale, created_by)
  values (p_player, (calc ->> 'category')::smallint, (calc ->> 'overall')::smallint, nullif(calc -> 'skills', 'null'::jsonb),
          (calc ->> 'level_votes')::int, (calc ->> 'skill_raters')::int, split_part(pl.full_name, ' ', 1), pl.country,
          v_photo, v_cut, coalesce(p_x, 0), coalesce(p_y, 0), coalesce(p_scale, 1), auth.uid())
  on conflict (player_id) do update set
    category = excluded.category, overall = excluded.overall, skills = excluded.skills,
    level_votes = excluded.level_votes, skill_raters = excluded.skill_raters,
    surname = excluded.surname, country = excluded.country,
    photo_url = excluded.photo_url, photo_cutout = excluded.photo_cutout,
    photo_x = excluded.photo_x, photo_y = excluded.photo_y, photo_scale = excluded.photo_scale,
    generated_at = case when changed then now() else player_cards.generated_at end,
    updated_at = now();
end $$;

revoke all on function public.can_make_card(uuid) from public;
revoke all on function public.player_card_preview(uuid) from public;
revoke all on function public.save_player_card(uuid, real, real, real) from public;
grant execute on function public.can_make_card(uuid) to authenticated;
grant execute on function public.player_card_preview(uuid) to authenticated;
grant execute on function public.save_player_card(uuid, real, real, real) to authenticated;

select 'ok' as migration_025;
