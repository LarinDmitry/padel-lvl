-- 043: картка гравця з живими цифрами (CARD-01).
-- Власник формує лише вигляд фото на картці (яке фото й як розташоване). Рівень, загальний бал, навички,
-- прізвище й країну картка бере наживо під час показу, тому вона більше не «застаріває» і ліміту «раз на добу» немає.
-- Збережені в player_cards цифри лишаються запасом: якщо гравець втратить підтверджені оцінки, картка покаже їх.

-- Картка для показу (видно всім, хто бачить гравця): знімок фото + живі цифри. null — картки немає.
create or replace function public.player_card_live(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  card player_cards;
  pl players;
  calc jsonb;
begin
  select * into card from player_cards where player_id = p_player;
  if card.player_id is null then return null; end if;
  select * into pl from players where id = p_player;
  if pl.id is null then return null; end if;
  calc := public.player_card_calc(p_player);
  return to_jsonb(card) || jsonb_build_object(
    'category', coalesce((calc ->> 'category')::smallint, card.category),
    'overall', coalesce((calc ->> 'overall')::smallint, card.overall),
    'skills', coalesce(nullif(calc -> 'skills', 'null'::jsonb), card.skills),
    'level_votes', coalesce((calc ->> 'level_votes')::int, card.level_votes),
    'skill_raters', coalesce((calc ->> 'skill_raters')::int, card.skill_raters),
    'surname', split_part(pl.full_name, ' ', 1),
    'country', pl.country
  );
end $$;
revoke all on function public.player_card_live(uuid) from public;
grant execute on function public.player_card_live(uuid) to anon, authenticated;

-- Вікно «Моя картка»: ліміту на оновлення більше немає.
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
    'unlimited', true,
    'next_update_at', null
  );
end $$;

-- Зберегти картку: фото й положення фото. Цифри рахує база (запас на випадок втрати оцінок), ліміту немає.
create or replace function public.save_player_card(p_player uuid, p_x real, p_y real, p_scale real)
returns void language plpgsql security definer set search_path = public as $$
declare
  calc jsonb;
  pl players;
  cu player_cutouts;
  v_photo text;
  v_cut boolean;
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
    generated_at = now(), updated_at = now();
end $$;

select 'ok' as migration_043;
