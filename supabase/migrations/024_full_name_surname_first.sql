-- 024: ім'я гравця у форматі «Прізвище Ім'я» (рішення власника 18.12.2026: на прізвище орієнтуються частіше).
-- 1) Наявні імена з двох слів міняються місцями («Дмитро Ларін» → «Ларін Дмитро»).
-- 2) Під час додавання гравця й зміни імені база прибирає зайві пробіли й вимагає рівно два слова з літер
--    (дефіс і апостроф усередині слова дозволені: «Петренко-Сидоренко», «Мар'яна»).

-- ============ 1. Дані: прізвище першим ============
update public.players
set full_name = split_part(full_name, ' ', 2) || ' ' || split_part(full_name, ' ', 1)
where full_name ~ '^[[:alpha:]]+([''’ʼ-][[:alpha:]]+)* [[:alpha:]]+([''’ʼ-][[:alpha:]]+)*$';

-- ============ 2. Перевірка імені ============
create or replace function public.players_name_check() returns trigger
language plpgsql set search_path = public as $$
begin
  new.full_name := regexp_replace(btrim(coalesce(new.full_name, '')), '\s+', ' ', 'g');
  if (tg_op = 'INSERT' or new.full_name is distinct from old.full_name)
     and new.full_name !~ '^[[:alpha:]]+([''’ʼ-][[:alpha:]]+)* [[:alpha:]]+([''’ʼ-][[:alpha:]]+)*$' then
    raise exception 'Вкажіть прізвище та ім''я через пробіл, напр. «Петренко Іван»';
  end if;
  return new;
end $$;
revoke all on function public.players_name_check() from public, anon, authenticated;

drop trigger if exists players_name_check on public.players;
create trigger players_name_check before insert or update of full_name on public.players
  for each row execute function public.players_name_check();
