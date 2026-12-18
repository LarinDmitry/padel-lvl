-- Прихований модератором відгук лишається прихованим, навіть якщо автор його відредагує (QA E-13).
create or replace function public.save_comment(p_player uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
  b text := trim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб залишити відгук, створіть свій профіль гравця'; end if;
  if my_player = p_player then raise exception 'Про себе відгук не залишають'; end if;
  if b = '' then
    delete from player_comments where player_id = p_player and author_id = uid;
    return;
  end if;
  if char_length(b) < 3 then raise exception 'Відгук закороткий'; end if;
  if char_length(b) > 500 then raise exception 'Відгук задовгий (до 500 символів)'; end if;
  insert into player_comments (player_id, author_id, body) values (p_player, uid, b)
  on conflict (player_id, author_id) do update set body = excluded.body, updated_at = now();
end $$;

-- Голос поза 1..9: зрозуміле повідомлення замість помилки обмеження таблиці (зауваження QA до C-07).
create or replace function public.cast_vote(p_player uuid, p_level smallint)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
begin
  if uid is null then raise exception 'Щоб голосувати, увійдіть через Telegram'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб голосувати, створіть свій профіль гравця з фото'; end if;
  if my_player = p_player then raise exception 'За себе не голосують: вкажіть самооцінку у своєму профілі'; end if;
  if p_level is null then
    delete from votes where player_id = p_player and voter_id = uid;
    return;
  end if;
  if p_level < 1 or p_level > 9 then raise exception 'Оцінка має бути від D до A'; end if;
  insert into votes (player_id, voter_id, level, is_admin)
  values (p_player, uid, p_level, public.is_admin())
  on conflict (player_id, voter_id)
  do update set level = excluded.level, is_admin = excluded.is_admin, updated_at = now();
end $$;
revoke all on function public.cast_vote(uuid, smallint) from public;
grant execute on function public.cast_vote(uuid, smallint) to authenticated;

-- Видалення гравця або користувача з голосами падало: каскадне видалення votes запускало журнал,
-- який писав подію з посиланням на вже видалений запис (QA X-01).
create or replace function public.votes_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from players where id = old.player_id) and exists (select 1 from auth.users where id = old.voter_id) then
      insert into vote_events (player_id, voter_id, level, is_admin) values (old.player_id, old.voter_id, null, old.is_admin);
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and new.level = old.level and new.is_admin = old.is_admin then
    return new;
  end if;
  insert into vote_events (player_id, voter_id, level, is_admin) values (new.player_id, new.voter_id, new.level, new.is_admin);
  return new;
end $$;

-- save_player_links: перевірка прав була не null-safe (гравець без власника й автора відкривався всім),
-- і адмін без Pro не міг правити посилання після відокремлення адмінства від Pro (QA admin_1, E-10).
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
  if not (admin or coalesce(pl.owner_id = uid, false) or (pl.owner_id is null and coalesce(pl.created_by = uid, false)) or public.is_pro()) then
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
