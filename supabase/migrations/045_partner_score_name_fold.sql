-- 045: схожість партнерів без навичок і пошук імен без апострофів (QA 22.12).
--  * PARTNERS-01: якщо навичок немає в когось із пари, навички рахуються як «наполовину схожі» (0,5),
--    а не викидаються — інакше гравець без жодної оцінки навичок при рівному рівні отримував 100%
--    і обганяв тих, у кого навички є. Тепер максимум без навичок — 78%.
--  * GUEST-F-01: players.name_fold — ім'я малими без апострофів (' ’ ʼ ‘ `), ё → е:
--    «В'ячеслав», «Вʼячеслав», «В’ячеслав» і «Вячеслав» знаходять одне й те саме (пошук «Порівняти з гравцем»).

create or replace function public.partner_score(l1 numeric, l2 numeric, s1 numeric[], s2 numeric[])
returns numeric language sql immutable as $$
  select case
    when l1 is null or l2 is null or abs(l1 - l2) > 2 then null
    when s1 is null or s2 is null then (5 * (1 - abs(l1 - l2) / 2) + 4 * 0.5) / 9
    else (5 * (1 - abs(l1 - l2) / 2)
          + 4 * greatest(0, 1 - sqrt((select avg((a - b) ^ 2) from unnest(s1, s2) u (a, b))) / 6)) / 9
  end
$$;

alter table public.players
  add column if not exists name_fold text
  generated always as (translate(replace(lower(full_name), 'ё', 'е'), '''’ʼ‘`', '')) stored;

select 'ok' as migration_045;
