-- Довідник «Місто / область» (src/lib/regions.ts — той самий список).
-- Поки майже всі гравці з Києва; надалі — рейтинги й сортування за областю, тому значення лише зі списку.

create table if not exists public.regions (
  name text primary key,
  sort smallint not null
);
alter table public.regions enable row level security;
drop policy if exists "regions: read" on public.regions;
create policy "regions: read" on public.regions for select to anon, authenticated using (true);
grant select on public.regions to anon, authenticated;

insert into public.regions (name, sort) values
  ('Київ', 1),
  ('Вінницька область', 2),
  ('Волинська область', 3),
  ('Дніпропетровська область', 4),
  ('Донецька область', 5),
  ('Житомирська область', 6),
  ('Закарпатська область', 7),
  ('Запорізька область', 8),
  ('Івано-Франківська область', 9),
  ('Київська область', 10),
  ('Кіровоградська область', 11),
  ('Луганська область', 12),
  ('Львівська область', 13),
  ('Миколаївська область', 14),
  ('Одеська область', 15),
  ('Полтавська область', 16),
  ('Рівненська область', 17),
  ('Сумська область', 18),
  ('Тернопільська область', 19),
  ('Харківська область', 20),
  ('Херсонська область', 21),
  ('Хмельницька область', 22),
  ('Черкаська область', 23),
  ('Чернівецька область', 24),
  ('Чернігівська область', 25),
  ('Автономна Республіка Крим', 26),
  ('Севастополь', 27)
on conflict (name) do update set sort = excluded.sort;

-- Наведення ладу: російське «Киев» і порожнє → «Київ».
update public.players set city = 'Київ' where city is null or btrim(city) = '' or lower(btrim(city)) in ('киев', 'kyiv', 'kiev', 'київ');

alter table public.players drop constraint if exists players_city_region_fk;
alter table public.players add constraint players_city_region_fk
  foreign key (city) references public.regions (name) on update cascade;

select 'ok' as migration_027,
  (select count(*) from public.regions) as regions,
  (select string_agg(city || ': ' || n, ', ') from (select city, count(*) n from public.players group by city) x) as cities;
