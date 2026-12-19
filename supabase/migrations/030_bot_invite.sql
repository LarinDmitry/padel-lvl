-- Доробка ідеї 6: «Попросити оцінку» через бота.
-- Сайт малює збережену картку гравця в JPEG і кладе в закритий бакет card-share (тека = auth.uid()).
-- Функція bot-webhook забирає файл, надсилає його власнику в Telegram і видаляє; file_id від Telegram
-- зберігаємо, щоб вбудований режим бота (@padel_lvl_bot у будь-якому чаті) вставляв ту саму картинку.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-share', 'card-share', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- користувач лише завантажує у свою теку; читає й видаляє тільки функція (service role)
drop policy if exists "card-share: upload own" on storage.objects;
create policy "card-share: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'card-share' and (storage.foldername(name))[1] = auth.uid()::text);

create table if not exists public.card_share (
  player_id uuid primary key references public.players (id) on delete cascade,
  file_id text not null,      -- file_id фото в Telegram
  updated_at timestamptz not null default now()
);
alter table public.card_share enable row level security;
revoke all on public.card_share from anon, authenticated;
grant all on public.card_share to service_role;

select 'ok' as migration_030;
