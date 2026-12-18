-- Позначки адміністраторів публічно показуються без імені адміна й без коментаря:
-- щоб гравець не йшов «розбиратися» з конкретною людиною. Хто поставив — зберігається в player_flags.admin_id.
drop view if exists public.player_flags_public;
create view public.player_flags_public as
select f.id, f.player_id, f.severity, f.direction, f.created_at
from public.player_flags f
where f.removed_at is null;
grant select on public.player_flags_public to anon, authenticated;
grant all on public.player_flags_public to service_role;
