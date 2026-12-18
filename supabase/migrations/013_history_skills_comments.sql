-- Історія оцінок, навички (радар), відгуки з модерацією.

-- ============ Журнал голосів (для історії рівня) ============
-- votes зберігає лише поточний голос; журнал зберігає кожну зміну, з нього відновлюється рівень на будь-яку дату.
create table if not exists public.vote_events (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  level smallint check (level between 1 and 9), -- null = голос відкликано
  is_admin boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists vote_events_player_idx on public.vote_events (player_id, at);
alter table public.vote_events enable row level security;
revoke all on public.vote_events from anon, authenticated;
grant all on public.vote_events to service_role;

insert into public.vote_events (player_id, voter_id, level, is_admin, at)
select player_id, voter_id, level, is_admin, created_at from public.votes
where not exists (select 1 from public.vote_events);

create or replace function public.votes_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into vote_events (player_id, voter_id, level, is_admin) values (old.player_id, old.voter_id, null, old.is_admin);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.level = old.level and new.is_admin = old.is_admin then
    return new;
  end if;
  insert into vote_events (player_id, voter_id, level, is_admin) values (new.player_id, new.voter_id, new.level, new.is_admin);
  return new;
end $$;
drop trigger if exists votes_log on public.votes;
create trigger votes_log after insert or update or delete on public.votes
  for each row execute function public.votes_log();

-- Історія для графіка (Pro): тих, хто голосує, знеособлено номером.
create or replace function public.player_level_history(p_player uuid)
returns table (voter_key integer, level smallint, is_admin boolean, at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_pro() then raise exception 'Доступно в Pro'; end if;
  return query
    select dense_rank() over (order by e.voter_id)::int, e.level, e.is_admin, e.at
    from vote_events e where e.player_id = p_player order by e.at, e.id;
end $$;
revoke all on function public.player_level_history(uuid) from public;
grant execute on function public.player_level_history(uuid) to authenticated;

-- ============ Навички ============
-- 6 параметрів 1–10: атака, захист, техніка, тактика, швидкість, психологія.
create table if not exists public.player_self_skills (
  player_id uuid primary key references public.players (id) on delete cascade,
  attack smallint check (attack between 1 and 10),
  defense smallint check (defense between 1 and 10),
  technique smallint check (technique between 1 and 10),
  tactics smallint check (tactics between 1 and 10),
  speed smallint check (speed between 1 and 10),
  mental smallint check (mental between 1 and 10),
  updated_at timestamptz not null default now()
);
alter table public.player_self_skills enable row level security;
drop policy if exists "self skills: owner" on public.player_self_skills;
create policy "self skills: owner" on public.player_self_skills for select to authenticated
  using (exists (select 1 from public.players p where p.id = player_id and p.owner_id = auth.uid()));
revoke all on public.player_self_skills from anon, authenticated;
grant select on public.player_self_skills to authenticated;
grant all on public.player_self_skills to service_role;

create table if not exists public.skill_votes (
  player_id uuid not null references public.players (id) on delete cascade,
  voter_id uuid not null references auth.users (id) on delete cascade,
  attack smallint check (attack between 1 and 10),
  defense smallint check (defense between 1 and 10),
  technique smallint check (technique between 1 and 10),
  tactics smallint check (tactics between 1 and 10),
  speed smallint check (speed between 1 and 10),
  mental smallint check (mental between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (player_id, voter_id)
);
alter table public.skill_votes enable row level security;
drop policy if exists "skill votes: own" on public.skill_votes;
create policy "skill votes: own" on public.skill_votes for select to authenticated using (voter_id = auth.uid());
revoke all on public.skill_votes from anon, authenticated;
grant select on public.skill_votes to authenticated;
grant all on public.skill_votes to service_role;

create or replace function public.set_my_skills(a smallint, d smallint, te smallint, ta smallint, s smallint, m smallint)
returns void language plpgsql security definer set search_path = public as $$
declare
  my_player uuid;
begin
  select id into my_player from players where owner_id = auth.uid();
  if my_player is null then raise exception 'Спочатку створіть свій профіль'; end if;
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
  insert into skill_votes (player_id, voter_id, attack, defense, technique, tactics, speed, mental, updated_at)
  values (p_player, uid, a, d, te, ta, s, m, now())
  on conflict (player_id, voter_id) do update set attack = excluded.attack, defense = excluded.defense,
    technique = excluded.technique, tactics = excluded.tactics, speed = excluded.speed, mental = excluded.mental, updated_at = now();
end $$;

-- Радар (Pro): самооцінка гравця й середні оцінки інших.
create or replace function public.player_skills(p_player uuid)
returns table (self_attack smallint, self_defense smallint, self_technique smallint, self_tactics smallint, self_speed smallint, self_mental smallint,
               avg_attack numeric, avg_defense numeric, avg_technique numeric, avg_tactics numeric, avg_speed numeric, avg_mental numeric,
               votes integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_pro() then raise exception 'Доступно в Pro'; end if;
  return query
    select ss.attack, ss.defense, ss.technique, ss.tactics, ss.speed, ss.mental,
      round(avg(v.attack), 1), round(avg(v.defense), 1), round(avg(v.technique), 1),
      round(avg(v.tactics), 1), round(avg(v.speed), 1), round(avg(v.mental), 1),
      count(v.voter_id)::int
    from (select p_player as pid) x
    left join player_self_skills ss on ss.player_id = x.pid
    left join skill_votes v on v.player_id = x.pid
    group by ss.attack, ss.defense, ss.technique, ss.tactics, ss.speed, ss.mental;
end $$;

revoke all on function public.set_my_skills(smallint, smallint, smallint, smallint, smallint, smallint) from public;
revoke all on function public.cast_skills(uuid, smallint, smallint, smallint, smallint, smallint, smallint) from public;
revoke all on function public.player_skills(uuid) from public;
grant execute on function public.set_my_skills(smallint, smallint, smallint, smallint, smallint, smallint) to authenticated;
grant execute on function public.cast_skills(uuid, smallint, smallint, smallint, smallint, smallint, smallint) to authenticated;
grant execute on function public.player_skills(uuid) to authenticated;

-- ============ Відгуки ============
-- Нецензурна лексика: латиниця-«двійники» зводяться до кирилиці, шукаються корені (укр/рос/англ). Замінено в 014 (список bad_words, розмиття).
create or replace function public.has_profanity(p text) returns boolean
language plpgsql immutable as $$
declare
  raw text := lower(coalesce(p, ''));
  t text;
begin
  if raw ~ '\m(fuck|fck|shit|bitch|cunt|asshole|dickhead|motherf)' then return true; end if;
  t := translate(raw, 'aeopcxykmth30@ёіїєґ', 'аеорсхукмтнзоаеииег');
  return t ~ '((\m|на|по|от|за)ху[йеёияю]|пизд|пзд|бляд|\mбля(\M|т|х)|\m(вы|за|на|по|от|у|при|раз|роз|до|про|с|об|под|пере|недо)?[еёи]б(а|у|л|н|ё|и|ы)|муда[кч]|мудил|пид[оа]р|залуп|гандон|шлюх|\mсук(а|и|е|у|ой)\M|\mсучар|долбо[её]б|уеб)';
end $$;

create table if not exists public.player_comments (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 3 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete set null,
  unique (player_id, author_id)
);
alter table public.player_comments enable row level security;
drop policy if exists "comments: own" on public.player_comments;
create policy "comments: own" on public.player_comments for select to authenticated using (author_id = auth.uid());
revoke all on public.player_comments from anon, authenticated;
grant select on public.player_comments to authenticated;
grant all on public.player_comments to service_role;

create or replace function public.save_comment(p_player uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  my_player uuid;
  b text := trim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
begin
  if uid is null then raise exception 'Потрібно увійти'; end if;
  select id into my_player from players where owner_id = uid;
  if my_player is null then raise exception 'Щоб залишити відгук, створіть свій профіль гравця'; end if;
  if my_player = p_player then raise exception 'Про себе відгук не залишають'; end if;
  if b = '' then
    delete from player_comments where player_id = p_player and author_id = uid;
    return;
  end if;
  if char_length(b) < 3 then raise exception 'Відгук закороткий'; end if;
  if char_length(b) > 500 then raise exception 'Відгук задовгий (до 500 символів)'; end if;
  if public.has_profanity(b) then raise exception 'Відгук містить нецензурну лексику. Переформулюйте, будь ласка.'; end if;
  insert into player_comments (player_id, author_id, body) values (p_player, uid, b)
  on conflict (player_id, author_id) do update set body = excluded.body, updated_at = now(), hidden_at = null, hidden_by = null;
end $$;

-- Читають Pro й адміністратори; приховані відгуки бачать лише адміністратори.
create or replace function public.player_comments_list(p_player uuid)
returns table (id bigint, author_name text, author_telegram text, author_player_id uuid, body text,
               created_at timestamptz, updated_at timestamptz, hidden boolean, mine boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  admin boolean := public.is_admin();
begin
  if not (public.is_pro() or admin) then raise exception 'Доступно в Pro'; end if;
  return query
    select c.id, pr.display_name, pr.telegram, pl.id, c.body, c.created_at, c.updated_at, c.hidden_at is not null, c.author_id = auth.uid()
    from player_comments c
    join profiles pr on pr.id = c.author_id
    left join players pl on pl.owner_id = c.author_id
    where c.player_id = p_player and (c.hidden_at is null or admin or c.author_id = auth.uid())
    order by c.updated_at desc;
end $$;

create or replace function public.hide_comment(p_comment bigint, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  update player_comments set hidden_at = case when p_hidden then now() end, hidden_by = case when p_hidden then auth.uid() end
  where id = p_comment;
end $$;

revoke all on function public.save_comment(uuid, text) from public;
revoke all on function public.player_comments_list(uuid) from public;
revoke all on function public.hide_comment(bigint, boolean) from public;
grant execute on function public.save_comment(uuid, text) to authenticated;
grant execute on function public.player_comments_list(uuid) to authenticated;
grant execute on function public.hide_comment(bigint, boolean) to authenticated;
