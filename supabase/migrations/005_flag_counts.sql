-- Отметки складываются: каждый администратор ставит игроку одну отметку (занижает/завышает).
-- Цвет считается сам: 1–2 администратора — жёлтая («буває»), от 3 — красная («систематично»).
-- Публично видно только направление, число администраторов и дату первой отметки, без имён.

-- одна активная отметка от администратора на игрока
update public.player_flags f set removed_at = now()
where removed_at is null and exists (
  select 1 from public.player_flags g
  where g.player_id = f.player_id and g.admin_id = f.admin_id and g.removed_at is null and g.id > f.id);
create unique index if not exists player_flags_one_per_admin
  on public.player_flags (player_id, admin_id) where removed_at is null;
alter table public.player_flags alter column severity drop not null;

drop view if exists public.player_flags_public;
create view public.player_flags_public as
select f.player_id,
       f.direction,
       count(*)::int as admins,
       min(f.created_at) as first_at,
       max(f.created_at) as last_at,
       case when count(*) >= 3 then 'red' else 'yellow' end as severity,
       coalesce(bool_or(f.admin_id = auth.uid()), false) as mine
from public.player_flags f
where f.removed_at is null
group by f.player_id, f.direction;
grant select on public.player_flags_public to anon, authenticated;
grant all on public.player_flags_public to service_role;

drop function if exists public.add_flag(uuid, text, text, text);
drop function if exists public.remove_flag(bigint);

-- поставить (или поменять направление) своей отметки
create or replace function public.add_flag(p_player uuid, p_direction text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  if p_direction not in ('under', 'over') then raise exception 'Невідомий напрямок'; end if;
  update player_flags set removed_at = now()
    where player_id = p_player and admin_id = auth.uid() and removed_at is null;
  insert into player_flags (player_id, direction, admin_id) values (p_player, p_direction, auth.uid());
end $$;

-- снять свою отметку
create or replace function public.remove_my_flag(p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  update player_flags set removed_at = now()
    where player_id = p_player and admin_id = auth.uid() and removed_at is null;
end $$;

revoke all on function public.add_flag(uuid, text) from public;
revoke all on function public.remove_my_flag(uuid) from public;
grant execute on function public.add_flag(uuid, text) to authenticated;
grant execute on function public.remove_my_flag(uuid) to authenticated;
