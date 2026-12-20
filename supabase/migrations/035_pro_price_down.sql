-- Ціна Pro знижена (рішення 20.12.2026): 150 грн на 31 день, 1500 грн на рік (було 250 / 2500).
-- Сторінка Pro бере ціни звідси; текстом ціна ще згадується в «Про проєкт» і підказці «Суперадмін → Оплати».
update public.pro_plans set amount = 15000 where code = 'month';
update public.pro_plans set amount = 150000 where code = 'year';

select 'ok' as migration_035, string_agg(code || ' ' || amount / 100 || ' грн / ' || days || ' дн.', ', ' order by sort) as plans
from public.pro_plans;
