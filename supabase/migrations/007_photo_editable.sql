-- Фото знову можна змінювати під час редагування (Telegram, як і раніше, ні).
create or replace function public.players_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_tg text;
begin
  if uid is null then
    return new; -- service role / SQL editor
  end if;
  select telegram into my_tg from profiles where id = uid;
  if tg_op = 'INSERT' then
    new.created_by := uid;
    new.owner_id := null;
    if my_tg is not null and new.telegram = my_tg and not exists (select 1 from players where owner_id = uid) then
      new.owner_id := uid; -- самореєстрація
    elsif new.self_level is not null then
      new.self_level := null; -- самооцінку ставить лише сам гравець
    end if;
    return new;
  end if;
  -- UPDATE
  new.owner_id := old.owner_id;
  new.created_by := old.created_by;
  if new.self_level is distinct from old.self_level and old.owner_id is distinct from uid then
    raise exception 'Самооцінку може змінити лише сам гравець';
  end if;
  if not public.is_admin() then
    if new.telegram is distinct from old.telegram then
      raise exception 'Telegram змінити не можна';
    end if;
  end if;
  return new;
end $$;
