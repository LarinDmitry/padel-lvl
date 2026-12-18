-- 020:
--  * навички оцінюються повністю: усі 6 сторін (1–10) або нічого (зняти оцінку);
--  * приховувати відгуки може лише суперадмін; приховані бачать суперадмін і автор;
--  * суперадмін бачить, хто з адмінів поставив позначку, і може її зняти (решті позначки анонімні).

create or replace function public.skills_complete(a smallint, d smallint, te smallint, ta smallint, s smallint, m smallint)
returns boolean language sql immutable as $$
  select coalesce(a between 1 and 10 and d between 1 and 10 and te between 1 and 10
     and ta between 1 and 10 and s between 1 and 10 and m between 1 and 10, false)
$$;

create or replace function public.set_my_skills(a smallint, d smallint, te smallint, ta smallint, s smallint, m smallint)
returns void language plpgsql security definer set search_path = public as $$
declare
  my_player uuid;
begin
  select id into my_player from players where owner_id = auth.uid();
  if my_player is null then raise exception 'Спочатку створіть свій профіль'; end if;
  if a is null and d is null and te is null and ta is null and s is null and m is null then
    delete from player_self_skills where player_id = my_player;
    return;
  end if;
  if not public.skills_complete(a, d, te, ta, s, m) then raise exception 'Оцініть усі шість навичок від 1 до 10'; end if;
  insert into player_self_skills (player_id, attack, defense, technique, tactics, speed, mental, updated_at)
  values (my_player, a, d, te, ta, s, m, now())
  on conflict (player_id) do update set attack = excluded.attack, defense = excluded.defense, technique = excluded.technique,
    tactics = excluded.tactics, speed = excluded.speed, mental = excluded.mental, updated_at = now();
end $$;

create or replace function public.cast_skills(p_player uuid, a smallint, d smallint, te smallint, ta smallint, s smallint, m smallint)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб оцінювати, створіть свій профіль гравця з фото'; end if;
  if my_player = p_player then raise exception 'Свої навички вкажіть у редагуванні профілю'; end if;
  if a is null and d is null and te is null and ta is null and s is null and m is null then
    delete from skill_votes where player_id = p_player and voter_id = uid;
    return;
  end if;
  if not public.skills_complete(a, d, te, ta, s, m) then raise exception 'Оцініть усі шість навичок від 1 до 10'; end if;
  insert into skill_votes (player_id, voter_id, attack, defense, technique, tactics, speed, mental, updated_at)
  values (p_player, uid, a, d, te, ta, s, m, now())
  on conflict (player_id, voter_id) do update set attack = excluded.attack, defense = excluded.defense,
    technique = excluded.technique, tactics = excluded.tactics, speed = excluded.speed, mental = excluded.mental, updated_at = now();
end $$;

-- Відгуки читають Pro й адміністратори; приховані — лише суперадмін і автор.
create or replace function public.player_comments_list(p_player uuid)
returns table (id bigint, author_name text, author_telegram text, author_player_id uuid, body text,
               created_at timestamptz, updated_at timestamptz, hidden boolean, mine boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  sa boolean := public.is_superadmin();
begin
  if not (public.is_pro() or public.is_admin()) then raise exception 'Доступно в Pro'; end if;
  return query
    select c.id, pr.display_name, pr.telegram, pl.id, c.body, c.created_at, c.updated_at, c.hidden_at is not null, c.author_id = auth.uid()
    from player_comments c
    join profiles pr on pr.id = c.author_id
    left join players pl on pl.owner_id = c.author_id
    where c.player_id = p_player and (c.hidden_at is null or sa or c.author_id = auth.uid())
    order by c.updated_at desc;
end $$;

create or replace function public.hide_comment(p_comment bigint, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  update player_comments set hidden_at = case when p_hidden then now() end, hidden_by = case when p_hidden then auth.uid() end
  where id = p_comment;
end $$;

-- Хто поставив позначки (лише суперадмін).
create or replace function public.superadmin_player_flags(p_player uuid)
returns table (id bigint, direction text, created_at timestamptz, admin_telegram text, admin_name text, admin_player_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return query
    select f.id, f.direction, f.created_at, pr.telegram, pr.display_name, pl.id
    from player_flags f
    left join profiles pr on pr.id = f.admin_id
    left join players pl on pl.owner_id = f.admin_id
    where f.player_id = p_player and f.removed_at is null
    order by f.created_at;
end $$;

create or replace function public.superadmin_remove_flag(p_flag bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  update player_flags set removed_at = now() where id = p_flag and removed_at is null;
end $$;

revoke all on function public.skills_complete(smallint, smallint, smallint, smallint, smallint, smallint) from public;
revoke all on function public.superadmin_player_flags(uuid) from public;
revoke all on function public.superadmin_remove_flag(bigint) from public;
grant execute on function public.skills_complete(smallint, smallint, smallint, smallint, smallint, smallint) to authenticated;
grant execute on function public.superadmin_player_flags(uuid) to authenticated;
grant execute on function public.superadmin_remove_flag(bigint) to authenticated;

select 'ok' as migration_020;
