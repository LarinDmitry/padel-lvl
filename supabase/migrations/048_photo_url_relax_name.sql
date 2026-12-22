-- 048: правило photo_url з 047 — ім'я файлу будь-яке з літер, цифр, «_» і «-» (без крапок, «?», «#» і «/»),
-- а не лише uuid: у тестових акаунтів файли названі qa.webp, і повернути їм фото було неможливо.
-- Захист той самий: лише бакет photos, тека — uuid, нове фото — лише зі своєї теки (тригер players_photo_guard).
alter table public.players drop constraint if exists players_photo_url_storage;
alter table public.players add constraint players_photo_url_storage
  check (photo_url ~ '^https://ukqflzakelwvxioghlsg\.supabase\.co/storage/v1/object/public/photos/[0-9a-f-]{36}/[A-Za-z0-9_-]{1,64}\.(webp|jpg|jpeg|png)$') not valid;

select 'ok' as migration_048;
