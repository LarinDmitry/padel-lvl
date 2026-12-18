-- Що можна змінювати після створення профілю (крім адміністратора):
--   ім'я, місто, стать, самооцінку (лише власник);
--   Telegram і фото — не можна;
--   Rankedin, Racket ID, PADO, DropBall — можна лише заповнити порожнє, але не змінити й не видалити;
--   голос — записати один раз, перезаписати не можна.

create or replace function public.players_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_tg text;
begin
  if uid is null then
    return new; -- service role / SQL editor
  end if;
  select telegram into my_tg from profiles where id = uid;
  if tg_op = 'INSERT' then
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
    if new.photo_url is distinct from old.photo_url then
      raise exception 'Фото змінити не можна';
    end if;
  end if;
  return new;
end $$;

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
  if not (pl.owner_id = uid or (pl.owner_id is null and pl.created_by = uid) or public.is_pro()) then
    raise exception 'Недостатньо прав';
  end if;
  select * into cur from player_pro where player_id = p_player;
  if not admin then
    -- уже заповнене не змінюється й не видаляється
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

-- Голос записується один раз.
drop policy if exists "voices: owner upload" on storage.objects;
create policy "voices: owner upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'voices'
    and (storage.foldername(name))[1] in (
      select p.id::text from public.players p
      left join public.player_pro pp on pp.player_id = p.id
      where p.owner_id = auth.uid() and pp.voice_path is null)
  );

create or replace function public.set_my_voice(p_path text)
returns void language plpgsql security definer set search_path = public as $$
declare
  my_player uuid;
begin
  select id into my_player from players where owner_id = auth.uid();
  if my_player is null then raise exception 'Спочатку створіть свій профіль'; end if;
  if split_part(p_path, '/', 1) <> my_player::text then raise exception 'Невірний шлях'; end if;
  if exists (select 1 from player_pro where player_id = my_player and voice_path is not null) then
    raise exception 'Голос уже записано, перезаписати не можна';
  end if;
  insert into player_pro (player_id, voice_path) values (my_player, p_path)
  on conflict (player_id) do update set voice_path = excluded.voice_path;
end $$;
