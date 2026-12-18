-- Безпека після QA і тестовий вхід за прапорцем.

-- ============ Гравці: дубль ніка, ліміт, фото лише з нашого сховища ============
create or replace function public.players_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_tg text;
begin
  -- один гравець на Telegram-нік: зрозуміла помилка замість порушення унікальності
  if new.telegram is not null and (tg_op = 'INSERT' or new.telegram is distinct from old.telegram)
     and exists (select 1 from players where telegram = new.telegram and id <> new.id) then
    raise exception 'Гравець @% уже є в базі', new.telegram using errcode = 'unique_violation';
  end if;
  if uid is null then
    return new; -- service role / SQL editor
  end if;
  select telegram into my_tg from profiles where id = uid;
  if tg_op = 'INSERT' then
    if not public.is_admin()
       and (select count(*) from players where created_by = uid and created_at > now() - interval '1 day') >= 20 then
      raise exception 'Забагато нових гравців за добу (до 20). Спробуйте завтра.';
    end if;
    new.created_by := uid;
    new.owner_id := null;
    if my_tg is not null and new.telegram = my_tg and not exists (select 1 from players where owner_id = uid) then
      new.owner_id := uid; -- самореєстрація
    elsif new.self_level is not null then
      new.self_level := null; -- самооцінку ставить лише сам гравець
    end if;
    return new;
  end if;
  -- UPDATE
  new.owner_id := old.owner_id;
  new.created_by := old.created_by;
  if new.self_level is distinct from old.self_level and old.owner_id is distinct from uid then
    raise exception 'Самооцінку може змінити лише сам гравець';
  end if;
  if not public.is_admin() then
    if new.telegram is distinct from old.telegram then
      raise exception 'Telegram змінити не можна';
    end if;
  end if;
  return new;
end $$;

-- Фото — лише з публічного бакета photos цього проєкту (не зовнішні посилання й не javascript:/data:).
alter table public.players drop constraint if exists players_photo_url_storage;
alter table public.players add constraint players_photo_url_storage
  check (photo_url like 'https://ukqflzakelwvxioghlsg.supabase.co/storage/v1/object/public/photos/%') not valid;

-- ============ Посилання на рейтинги: власник, автор профілю без власника або адмін ============
-- (раніше міг будь-який Pro — прибрано: чужі посилання править лише адмін)
create or replace function public.save_player_links(
  p_player uuid, p_rankedin_id text, p_dropball_url text, p_racketid numeric, p_pado_elo integer
) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  admin boolean := public.is_admin();
  pl players%rowtype;
  cur player_pro%rowtype;
  v_rankedin text := p_rankedin_id;
  v_dropball text := p_dropball_url;
  v_racketid numeric := p_racketid;
  v_pado integer := p_pado_elo;
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select * into pl from players where id = p_player;
  if not found then raise exception 'Гравця не знайдено'; end if;
  if not (admin or coalesce(pl.owner_id = uid, false) or (pl.owner_id is null and coalesce(pl.created_by = uid, false))) then
    raise exception 'Недостатньо прав';
  end if;
  select * into cur from player_pro where player_id = p_player;
  if not admin then
    v_rankedin := coalesce(cur.rankedin_id, p_rankedin_id);
    v_dropball := coalesce(cur.dropball_url, p_dropball_url);
    v_racketid := coalesce(cur.racketid_rating, p_racketid);
    v_pado := coalesce(cur.pado_elo, p_pado_elo);
  end if;
  insert into player_pro (player_id, rankedin_id, dropball_url, racketid_rating, pado_elo)
  values (p_player, v_rankedin, v_dropball, v_racketid, v_pado)
  on conflict (player_id) do update set
    rankedin_id = excluded.rankedin_id,
    dropball_url = excluded.dropball_url,
    racketid_rating = excluded.racketid_rating,
    pado_elo = excluded.pado_elo;
  if cur.player_id is not null and cur.rankedin_id is distinct from v_rankedin then
    update player_pro set rankedin_name = null, rankedin_player_id = null, rankedin_skill = null,
      rankedin_fed_skill = null, rankedin_fed_name = null, upf_points = null, upf_place = null, upf_category = null
    where player_id = p_player;
  end if;
  if cur.player_id is not null and cur.dropball_url is distinct from v_dropball then
    update player_pro set dropball_rating = null where player_id = p_player;
  end if;
end $$;

-- Посилання для форми редагування адміністратора (без самих рейтингів): адмін править, не бачачи Pro-даних.
create or replace function public.admin_player_links(p_player uuid)
returns table (rankedin_id text, dropball_url text, racketid_rating numeric, pado_elo integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  return query select pp.rankedin_id, pp.dropball_url, pp.racketid_rating, pp.pado_elo from player_pro pp where pp.player_id = p_player;
end $$;
revoke all on function public.admin_player_links(uuid) from public;
grant execute on function public.admin_player_links(uuid) to authenticated;

-- ============ Сховище ============
-- Фото: лише картинки до 512 КБ, кожен пише у свою теку <uid>/ і може видалити свої файли.
update storage.buckets set file_size_limit = 524288, allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
where id = 'photos';
drop policy if exists "photos: upload" on storage.objects;
create policy "photos: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos: delete own" on storage.objects;
create policy "photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Голос: до 1 МБ (20 секунд із запасом).
update storage.buckets set file_size_limit = 1048576 where id = 'voices';

-- ============ Тестовий Pro по кнопці вимкнено: Pro — лише підписка або промо від суперадміна ============
update public.app_settings set value = 'false' where key = 'test_pro_self_serve';

-- ============ Тестовий вхід (QA) за прапорцем ============
-- Суперадмін відкриває вікно на N хвилин; поки воно відкрите, функція qa-login видає вхід
-- у тестові акаунти qa_free_*, qa_pro_*, qa_admin_* і нові qa_ui_* (суперадмінів — ніколи).
insert into public.app_settings (key, value) values ('qa_login_until', 'null') on conflict (key) do nothing;

create or replace function public.qa_login_until() returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when value = 'null'::jsonb then null else (value #>> '{}')::timestamptz end
  from app_settings where key = 'qa_login_until'
$$;
revoke all on function public.qa_login_until() from public;
grant execute on function public.qa_login_until() to anon, authenticated;

create or replace function public.superadmin_set_qa_login(p_minutes integer)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  t timestamptz;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  if p_minutes is null or p_minutes <= 0 then
    t := null;
  else
    t := now() + make_interval(mins => least(p_minutes, 24 * 60));
  end if;
  update app_settings set value = coalesce(to_jsonb(t), 'null'::jsonb) where key = 'qa_login_until';
  return t;
end $$;
revoke all on function public.superadmin_set_qa_login(integer) from public;
grant execute on function public.superadmin_set_qa_login(integer) to authenticated;

-- Тестовим акаунтам потрібна identity, інакше GoTrue не приймає magic link.
insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', u.id::text, now(), now(), now()
from auth.users u join public.profiles p on p.id = u.id
where p.telegram like 'qa\_%' and p.is_test
  and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');
update auth.users u set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
  email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
from public.profiles p where p.id = u.id and p.telegram like 'qa\_%' and p.is_test;

select (select count(*) from public.players where photo_url not like 'https://ukqflzakelwvxioghlsg.supabase.co/storage/v1/object/public/photos/%') as foreign_photos,
       (select count(*) from auth.identities i join public.profiles p on p.id = i.user_id where p.telegram like 'qa\_%') as qa_identities;
