-- Довідник «Область»: лише області. Київ — разом із Київською областю, Севастополь — разом з АР Крим.

-- Крим: коротка назва (зовнішній ключ оновить гравців сам — on update cascade)
update public.regions set name = 'АР Крим' where name = 'Автономна Республіка Крим';
insert into public.regions (name, sort) values ('АР Крим', 99) on conflict (name) do nothing;

update public.players set city = 'Київська область' where city = 'Київ';
update public.players set city = 'АР Крим' where city = 'Севастополь';
delete from public.regions where name in ('Київ', 'Севастополь');

insert into public.regions (name, sort) values
  ('Київська область', 1),
  ('Вінницька область', 2),
  ('Волинська область', 3),
  ('Дніпропетровська область', 4),
  ('Донецька область', 5),
  ('Житомирська область', 6),
  ('Закарпатська область', 7),
  ('Запорізька область', 8),
  ('Івано-Франківська область', 9),
  ('Кіровоградська область', 10),
  ('Луганська область', 11),
  ('Львівська область', 12),
  ('Миколаївська область', 13),
  ('Одеська область', 14),
  ('Полтавська область', 15),
  ('Рівненська область', 16),
  ('Сумська область', 17),
  ('Тернопільська область', 18),
  ('Харківська область', 19),
  ('Херсонська область', 20),
  ('Хмельницька область', 21),
  ('Черкаська область', 22),
  ('Чернівецька область', 23),
  ('Чернігівська область', 24),
  ('АР Крим', 25)
on conflict (name) do update set sort = excluded.sort;

select 'ok' as migration_028,
  (select count(*) from public.regions) as regions,
  (select string_agg(city || ': ' || n, ', ') from (select city, count(*) n from public.players group by city) x) as cities;
