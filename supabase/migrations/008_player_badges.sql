-- Публічні значки гравців: адмін і/або чинний Pro власника профілю. Лише дві ознаки, без решти даних профілю.
create or replace view public.player_badges as
select p.id as player_id,
       pr.is_admin,
       coalesce(pr.pro_until > now(), false) as is_pro
from public.players p
join public.profiles pr on pr.id = p.owner_id
where pr.is_admin or pr.pro_until > now();
grant select on public.player_badges to anon, authenticated;
grant all on public.player_badges to service_role;
