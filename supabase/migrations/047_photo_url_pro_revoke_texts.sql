-- 047: фікси регресійного QA 22.12 (SEC-WRITE-01, SUPER-A-01, TEXTS-01).
--  * SEC-WRITE-01: photo_url гравця — лише файл у бакеті photos виду <uid>/<uuid>.(webp|jpg), без «..», «?» і «#».
--    Нове фото можна поставити лише зі своєї теки (своє завантаження), чуже — лише адміністратор.
--    Обмеження not valid: старі рядки не перевіряються (єдиний битий — тестовий qatest_probe_x, піде при чистці).
--  * SUPER-A-01: скасування підписки з середини ланцюжка вирізає її строк — наступні підписки зсуваються раніше,
--    тож pro_until реально зменшується (раніше скасування будь-якої, крім останньої, нічого не змінювало).
--  * TEXTS-01: повідомлення бази про оцінку — «оцінювати», а не «голосувати».

alter table public.players drop constraint if exists players_photo_url_storage;
alter table public.players add constraint players_photo_url_storage
  check (photo_url ~ '^https://ukqflzakelwvxioghlsg\.supabase\.co/storage/v1/object/public/photos/[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$') not valid;

create or replace function public.players_photo_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or new.photo_url is null then return new; end if; -- service role / SQL editor; без фото
  if tg_op = 'UPDATE' and new.photo_url is not distinct from old.photo_url then return new; end if;
  if public.is_admin() then return new; end if;
  if split_part(substr(new.photo_url, length('https://ukqflzakelwvxioghlsg.supabase.co/storage/v1/object/public/photos/') + 1), '/', 1) <> uid::text then
    raise exception 'Фото має бути завантажене вами';
  end if;
  return new;
end $$;
drop trigger if exists players_photo_guard on public.players;
create trigger players_photo_guard before insert or update of photo_url on public.players
  for each row execute function public.players_photo_guard();

create or replace function public.superadmin_revoke_pro(p_subscription bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  s pro_subscriptions%rowtype;
  cut interval;
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  select * into s from pro_subscriptions where id = p_subscription and revoked_at is null;
  if not found then return; end if;
  -- скільки строку реально забираємо: від початку (або від зараз, якщо вже йде) до кінця
  cut := s.ends_at - greatest(s.starts_at, now());
  update pro_subscriptions set revoked_at = now() where id = s.id;
  if cut > interval '0' then
    -- наступні в ланцюжку (починаються не раніше, ніж закінчувалась скасована) — зсуваємо раніше на вирізаний строк
    update pro_subscriptions
       set starts_at = starts_at - cut, ends_at = ends_at - cut
     where user_id = s.user_id and revoked_at is null and id <> s.id and starts_at >= s.ends_at;
  end if;
end $$;
revoke all on function public.superadmin_revoke_pro(bigint) from public;
grant execute on function public.superadmin_revoke_pro(bigint) to authenticated;

create or replace function public.cast_vote(p_player uuid, p_level smallint)
returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
begin
  if uid is null then raise exception 'Щоб оцінювати, увійдіть через Telegram'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб оцінювати, створіть свій профіль гравця з фото'; end if;
  if my_player = p_player then raise exception 'Себе не оцінюють: вкажіть самооцінку у своєму профілі'; end if;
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

select 'ok' as migration_047;
