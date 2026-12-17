-- Отметки администраторов публично показываются без имени админа и без комментария:
-- чтобы игрок не шёл «разбираться» с конкретным человеком. Кто поставил — хранится в player_flags.admin_id.
drop view if exists public.player_flags_public;
create view public.player_flags_public as
select f.id, f.player_id, f.severity, f.direction, f.created_at
from public.player_flags f
where f.removed_at is null;
grant select on public.player_flags_public to anon, authenticated;
grant all on public.player_flags_public to service_role;
