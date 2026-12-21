-- 037: ручна заміна вирізаного фото гравця (суперадмін).
-- Автоматичне вирізання (Action «Cutout», 025) місцями помиляється. Суперадмін може виправити фото в будь-якому
-- редакторі (Photoshop тощо), зберегти PNG із прозорістю й завантажити — браузер переводить його у WebP і кладе
-- в cutouts/<player_id>/…, база підміняє вирізане фото. Діє і для картки гравця (#7), і для постера прогнозу (#13).
-- Ручне фото живе, доки в гравця те саме фото профілю: нове фото профілю знову вирізається автоматично.

alter table public.player_cutouts add column if not exists manual_at timestamptz;

-- cutouts: суперадмін може класти й видаляти файли (решта — лише сервіс, як і раніше).
drop policy if exists "cutouts: superadmin upload" on storage.objects;
create policy "cutouts: superadmin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'cutouts' and public.is_superadmin());
drop policy if exists "cutouts: superadmin read" on storage.objects;
create policy "cutouts: superadmin read" on storage.objects for select to authenticated
  using (bucket_id = 'cutouts' and public.is_superadmin());
drop policy if exists "cutouts: superadmin delete" on storage.objects;
create policy "cutouts: superadmin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'cutouts' and public.is_superadmin());

-- Стан вирізаного фото для блоку в профілі (лише суперадмін).
create or replace function public.cutout_info(p_player uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pl players%rowtype;
  cu player_cutouts%rowtype;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміна'; end if;
  select * into pl from players where id = p_player;
  if pl.id is null then raise exception 'Гравця не знайдено'; end if;
  select * into cu from player_cutouts where player_id = p_player;
  return jsonb_build_object(
    'photo_url', pl.photo_url,
    'cutout_url', cu.cutout_url,
    'current', cu.cutout_url is not null and cu.cutout_photo_url is not distinct from pl.photo_url,
    'pending', cu.src_path is not null or cu.cutout_url is null or cu.cutout_photo_url is distinct from pl.photo_url,
    'manual_at', cu.manual_at,
    'error', case when cu.error_photo_url is not distinct from pl.photo_url then cu.error end,
    'updated_at', cu.updated_at
  );
end $$;

-- Підмінити вирізане фото завантаженим вручну. Повертає URL попереднього файлу (браузер його видаляє) або null.
create or replace function public.cutout_set_manual(p_player uuid, p_url text)
returns text language plpgsql security definer set search_path = public as $$
declare
  pl players%rowtype;
  old_url text;
  old_src text;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміна'; end if;
  select * into pl from players where id = p_player;
  if pl.id is null then raise exception 'Гравця не знайдено'; end if;
  if pl.photo_url is null then raise exception 'У гравця немає фото профілю'; end if;
  if p_url is null or p_url !~ ('/storage/v1/object/public/cutouts/' || p_player::text || '/[0-9a-f]{32}\.webp$') then
    raise exception 'Некоректне посилання на вирізане фото';
  end if;

  insert into player_cutouts (player_id) values (p_player) on conflict do nothing;
  select cutout_url, src_path into old_url, old_src from player_cutouts where player_id = p_player for update;
  -- оригінал, що чекав на автоматичне вирізання, більше не потрібен: інакше Action перезапише ручне фото
  if old_src is not null then
    insert into card_src_trash (path) values (old_src) on conflict do nothing;
  end if;
  update player_cutouts
    set cutout_url = p_url, cutout_photo_url = pl.photo_url, src_path = null,
        attempts = 0, error = null, error_photo_url = null, manual_at = now(), updated_at = now()
    where player_id = p_player;
  -- збережена картка гравця посилалася на старий файл — переводимо на новий
  update player_cards set photo_url = p_url, updated_at = now()
    where player_id = p_player and photo_cutout and photo_url is not distinct from old_url;
  return case when old_url is distinct from p_url then old_url end;
end $$;

-- Автоматичне вирізання (нове фото профілю) знімає позначку «вручну». Решта — як у 025.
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
        manual_at = null, updated_at = now()
    where player_id = p_player;
  return case when old_url is distinct from p_cutout_url then old_url end;
end $$;

revoke all on function public.cutout_info(uuid) from public;
revoke all on function public.cutout_set_manual(uuid, text) from public;
revoke all on function public.cutout_done(uuid, text, text, text, text) from public;
grant execute on function public.cutout_info(uuid) to authenticated;
grant execute on function public.cutout_set_manual(uuid, text) to authenticated;
grant execute on function public.cutout_done(uuid, text, text, text, text) to service_role;
