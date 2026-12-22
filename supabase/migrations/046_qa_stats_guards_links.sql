-- 046: фікси регресійного QA 22.12 (блок PRO-CARD / PROFILE-EDIT / RATE-API).
--  * PRO-CARD-01: player_stats віддає середні без округлення — рівень на картці й у списку рахується так само точно,
--    як місце в рейтингу (раніше «C 4.2» при реальних 4,25).
--  * PROFILE-EDIT-02: created_at гравця не змінити: при створенні — now(), при правці — старе значення
--    (інакше ліміт «20 нових гравців за добу» обходився датою в минулому).
--  * RATE-API-01: ліміт «10 дій за хвилину» рахує одну дію на запит: insert … on conflict do update запускав
--    і BEFORE INSERT, і BEFORE UPDATE — зміна оцінки рахувалася двічі.
--  * PROFILE-EDIT-04: save_player_links перевіряє Racket ID і PADO (1–99999).
--  * PROFILE-EDIT-01: посилання на рейтинги для форми редагування бачить і автор гравця без власника, і сам власник
--    (раніше автор бачив порожні поля, а введене мовчки ігнорувалося).

create or replace view public.player_stats as
select
  p.id as player_id,
  count(v.player_id)::int as votes_count,
  (count(v.player_id) filter (where not v.is_admin))::int as community_count,
  (count(v.player_id) filter (where v.is_admin))::int as admin_count,
  avg(v.level) filter (where not v.is_admin) as community_avg,
  avg(v.level) filter (where v.is_admin) as admin_avg,
  (
    select array_agg(coalesce(c.n, 0)::int order by g)
    from generate_series(1, 9) g
    left join (select level, count(*) as n from public.votes where player_id = p.id group by level) c on c.level = g
  ) as distribution
from public.players p
left join public.votes v on v.player_id = p.id
group by p.id;

create or replace function public.players_created_at_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- service role / SQL editor
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists players_created_at_guard on public.players;
create trigger players_created_at_guard before insert or update on public.players
  for each row execute function public.players_created_at_guard();

create or replace function public.rate_limit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  act text := tg_argv[0];
  lim integer := tg_argv[1]::int;
  n integer;
begin
  if uid is null or public.is_admin() or public.is_superadmin() then return new; end if;
  -- одна дія на транзакцію (запит): upsert запускає тригер двічі
  if current_setting('padel.rate_' || act, true) = 'y' then return new; end if;
  perform set_config('padel.rate_' || act, 'y', true);
  select count(*) into n from rate_hits where user_id = uid and action = act and at > now() - interval '1 minute';
  if n >= lim then
    raise exception 'Забагато дій за хвилину. Зачекайте трохи й спробуйте знову.';
  end if;
  insert into rate_hits (user_id, action) values (uid, act);
  return new;
end $$;

create or replace function public.save_player_links(
  p_player uuid, p_rankedin_id text, p_dropball_url text, p_racketid numeric, p_pado_elo integer
) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  admin boolean := public.is_admin();
  pl players%rowtype;
  cur player_pro%rowtype;
  v_rankedin text := p_rankedin_id;
  v_dropball text := p_dropball_url;
  v_racketid numeric := p_racketid;
  v_pado integer := p_pado_elo;
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select * into pl from players where id = p_player;
  if not found then raise exception 'Гравця не знайдено'; end if;
  if not (admin or coalesce(pl.owner_id = uid, false) or (pl.owner_id is null and coalesce(pl.created_by = uid, false))) then
    raise exception 'Недостатньо прав';
  end if;
  -- PROFILE-EDIT-04: зрозуміла помилка замість «numeric field overflow» чи від'ємного рейтингу назавжди
  if p_racketid is not null and (p_racketid <= 0 or p_racketid >= 100000) then
    raise exception 'Racket ID: вкажіть рейтинг числом від 1 до 99999, наприклад 1767';
  end if;
  if p_pado_elo is not null and (p_pado_elo <= 0 or p_pado_elo >= 100000) then
    raise exception 'PADO: вкажіть ELO числом від 1 до 99999, наприклад 1392';
  end if;
  select * into cur from player_pro where player_id = p_player;
  if not admin then
    v_rankedin := coalesce(cur.rankedin_id, p_rankedin_id);
    v_dropball := coalesce(cur.dropball_url, p_dropball_url);
    v_racketid := coalesce(cur.racketid_rating, p_racketid);
    v_pado := coalesce(cur.pado_elo, p_pado_elo);
  end if;
  insert into player_pro (player_id, rankedin_id, dropball_url, racketid_rating, pado_elo)
  values (p_player, v_rankedin, v_dropball, v_racketid, v_pado)
  on conflict (player_id) do update set
    rankedin_id = excluded.rankedin_id,
    dropball_url = excluded.dropball_url,
    racketid_rating = excluded.racketid_rating,
    pado_elo = excluded.pado_elo;
  if cur.player_id is not null and cur.rankedin_id is distinct from v_rankedin then
    update player_pro set rankedin_name = null, rankedin_player_id = null, rankedin_skill = null,
      rankedin_fed_skill = null, rankedin_fed_name = null, upf_points = null, upf_place = null, upf_category = null
    where player_id = p_player;
  end if;
  if cur.player_id is not null and cur.dropball_url is distinct from v_dropball then
    update player_pro set dropball_rating = null where player_id = p_player;
  end if;
end $$;


-- Посилання для форми редагування (без самих рейтингів): адмін, власник або автор гравця без власника.
create or replace function public.admin_player_links(p_player uuid)
returns table (rankedin_id text, dropball_url text, racketid_rating numeric, pado_elo integer)
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  pl players%rowtype;
begin
  select * into pl from players where id = p_player;
  if not (public.is_admin()
          or coalesce(pl.owner_id = uid, false)
          or (pl.owner_id is null and coalesce(pl.created_by = uid, false))) then
    raise exception 'Недостатньо прав';
  end if;
  return query select pp.rankedin_id, pp.dropball_url, pp.racketid_rating, pp.pado_elo from player_pro pp where pp.player_id = p_player;
end $$;
revoke all on function public.admin_player_links(uuid) from public;
grant execute on function public.admin_player_links(uuid) to authenticated;

select 'ok' as migration_046;
