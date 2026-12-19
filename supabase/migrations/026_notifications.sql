-- Сповіщення в Telegram (ідея 4, #4) разом з «Оціни мене» (ідея 6, #6).
--
-- Пишемо лише власникам профілю (хто сам увійшов і має свій профіль гравця), не тестовим акаунтам.
-- Події: «вас оцінили» (рівень або навички), «вистачає оцінок для картки» (один раз),
-- «змінилася категорія» (лише буква D/C/B/A, коли рівень уже підтверджений ≥ 3 оцінками).
-- Не частіше одного повідомлення на годину, нічого з 22:00 до 10:00 за Києвом.
-- Відправка: pg_cron раз на 5 хвилин → notify_kick() → (якщо є що слати) Edge Function notify-send через pg_net.
-- Команди бота /start і /stop — Edge Function bot-webhook.

create extension if not exists pg_net;

-- ============ Налаштування ============
create table if not exists public.notify_prefs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  votes boolean not null default true,   -- «вас оцінили»
  card boolean not null default true,    -- «вистачає оцінок для картки»
  level boolean not null default true,   -- «змінилася категорія»
  stopped boolean not null default false, -- /stop у боті або вимкнено на сайті
  blocked boolean not null default false, -- Telegram не дає писати (403): чекаємо /start
  last_sent_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.notify_prefs enable row level security;
revoke all on public.notify_prefs from anon, authenticated;
grant all on public.notify_prefs to service_role;

-- ============ Черга ============
create table if not exists public.notify_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  kind text not null check (kind in ('vote', 'skills', 'card', 'level')),
  payload jsonb,
  created_at timestamptz not null default now(),
  claimed_at timestamptz, -- взято на відправку (щоб два виклики не надіслали те саме)
  sent_at timestamptz,
  dropped boolean not null default false -- не надіслано (бот заблоковано, застаріло)
);
create index if not exists notify_queue_pending_idx on public.notify_queue (user_id, id) where sent_at is null;
alter table public.notify_queue enable row level security;
revoke all on public.notify_queue from anon, authenticated;
grant all on public.notify_queue to service_role;

-- Що вже знаємо про гравця: остання підтверджена категорія й чи писали про картку.
create table if not exists public.notify_state (
  player_id uuid primary key references public.players (id) on delete cascade,
  cat smallint,   -- категорія 1–9, коли рівень підтверджений
  card_told boolean not null default false
);
alter table public.notify_state enable row level security;
revoke all on public.notify_state from anon, authenticated;
grant all on public.notify_state to service_role;

-- Буква категорії: 1–2 D, 3–5 C, 6–8 B, 9 A.
create or replace function public.level_group(p_cat integer) returns text
language sql immutable as $$
  select case when p_cat is null then null when p_cat <= 2 then 'D' when p_cat <= 5 then 'C' when p_cat <= 8 then 'B' else 'A' end
$$;

-- Поточні цифри гравця для сповіщень: оцінки рівня, категорія (зважено, як рівень системи), оцінки навичок.
create or replace function public.notify_numbers(p_player uuid, out n_votes integer, out cat integer, out n_skill integer)
language plpgsql stable security definer set search_path = public as $$
declare
  sys numeric;
begin
  select count(*), sum(level * case when is_admin then 2 else 1 end)::numeric / nullif(sum(case when is_admin then 2 else 1 end), 0)
    into n_votes, sys from votes where player_id = p_player;
  cat := case when sys is null then null else least(9, greatest(1, round(sys)))::int end;
  select count(*) into n_skill from skill_votes where player_id = p_player;
end $$;
revoke all on function public.notify_numbers(uuid) from public;

-- Покласти подію в чергу, якщо власник профілю її хоче.
create or replace function public.notify_enqueue(p_player uuid, p_kind text, p_payload jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  u uuid;
  pr notify_prefs;
begin
  select pl.owner_id into u
    from players pl join profiles p on p.id = pl.owner_id
    where pl.id = p_player and not pl.is_test and not p.is_test;
  if u is null then return; end if; -- профіль ще ніхто не отримав — не пишемо
  select * into pr from notify_prefs where user_id = u;
  if found then
    if pr.stopped or pr.blocked then return; end if;
    if (p_kind in ('vote', 'skills') and not pr.votes) or (p_kind = 'card' and not pr.card) or (p_kind = 'level' and not pr.level) then
      return;
    end if;
  end if;
  insert into notify_queue (user_id, player_id, kind, payload) values (u, p_player, p_kind, p_payload);
end $$;
revoke all on function public.notify_enqueue(uuid, text, jsonb) from public;

-- Після будь-якої зміни оцінок: чи змінилася буква категорії, чи вистачає оцінок для картки.
create or replace function public.notify_check(p_player uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  nums record;
  st notify_state;
  c integer;
begin
  -- гравця саме видаляють (каскадом видаляються й оцінки) — нічого не робимо
  if not exists (select 1 from players where id = p_player) then return; end if;
  nums := public.notify_numbers(p_player);
  c := case when nums.n_votes >= 3 then nums.cat end; -- до 3 оцінок рівень неточний — не стежимо
  insert into notify_state (player_id) values (p_player) on conflict do nothing;
  select * into st from notify_state where player_id = p_player for update;

  if c is not null then
    if st.cat is not null and public.level_group(st.cat) <> public.level_group(c) then
      perform public.notify_enqueue(p_player, 'level', jsonb_build_object('from', st.cat, 'to', c));
    end if;
    if st.cat is distinct from c then
      update notify_state set cat = c where player_id = p_player;
    end if;
  end if;

  if not st.card_told and nums.n_votes >= 3 and nums.n_skill >= 3 then
    if not exists (select 1 from player_cards where player_id = p_player) then
      perform public.notify_enqueue(p_player, 'card');
    end if;
    update notify_state set card_told = true where player_id = p_player;
  end if;
end $$;
revoke all on function public.notify_check(uuid) from public;

-- Тригери. Помилка сповіщень ніколи не ламає саму оцінку.
create or replace function public.notify_on_vote() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
begin
  if tg_op = 'DELETE' then pid := old.player_id; else pid := new.player_id; end if;
  begin
    if tg_op = 'INSERT' then
      perform public.notify_enqueue(pid, case when tg_table_name = 'votes' then 'vote' else 'skills' end);
    end if;
    perform public.notify_check(pid);
  exception when others then
    raise warning 'notify: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notify_on_vote on public.votes;
create trigger notify_on_vote after insert or update or delete on public.votes
  for each row execute function public.notify_on_vote();
drop trigger if exists notify_on_vote on public.skill_votes;
create trigger notify_on_vote after insert or update or delete on public.skill_votes
  for each row execute function public.notify_on_vote();

-- Початковий стан: щоб після запуску не розіслати «змінилась категорія» чи «картка» за минулими оцінками.
insert into public.notify_state (player_id, cat, card_told)
select p.id,
       case when coalesce(s.n, 0) >= 3 then least(9, greatest(1, round(s.sys)))::smallint end,
       coalesce(s.n, 0) >= 3 and coalesce(k.n, 0) >= 3
from public.players p
left join (
  select player_id, count(*) as n,
         sum(level * case when is_admin then 2 else 1 end)::numeric / sum(case when is_admin then 2 else 1 end) as sys
  from public.votes group by player_id
) s on s.player_id = p.id
left join (select player_id, count(*) as n from public.skill_votes group by player_id) k on k.player_id = p.id
on conflict (player_id) do nothing;

-- ============ Налаштування з сайту ============
create or replace function public.get_notify_prefs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pr notify_prefs;
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  select * into pr from notify_prefs where user_id = auth.uid();
  return jsonb_build_object(
    'votes', coalesce(pr.votes, true),
    'card', coalesce(pr.card, true),
    'level', coalesce(pr.level, true),
    'stopped', coalesce(pr.stopped, false),
    'blocked', coalesce(pr.blocked, false),
    'last_sent_at', pr.last_sent_at
  );
end $$;
revoke all on function public.get_notify_prefs() from public;
grant execute on function public.get_notify_prefs() to authenticated;

create or replace function public.set_notify_prefs(p_votes boolean, p_card boolean, p_level boolean, p_stopped boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Потрібно увійти'; end if;
  insert into notify_prefs (user_id, votes, card, level, stopped)
  values (auth.uid(), coalesce(p_votes, true), coalesce(p_card, true), coalesce(p_level, true), coalesce(p_stopped, false))
  on conflict (user_id) do update set votes = excluded.votes, card = excluded.card, level = excluded.level,
    stopped = excluded.stopped, updated_at = now();
end $$;
revoke all on function public.set_notify_prefs(boolean, boolean, boolean, boolean) from public;
grant execute on function public.set_notify_prefs(boolean, boolean, boolean, boolean) to authenticated;

-- ============ Для Edge Functions (service_role) ============
-- Чи зараз можна писати: з 10:00 до 22:00 за Києвом.
create or replace function public.notify_daytime() returns boolean
language sql stable as $$
  select (now() at time zone 'Europe/Kyiv')::time >= time '10:00' and (now() at time zone 'Europe/Kyiv')::time < time '22:00'
$$;

-- Узяти на відправку: по одному рядку на користувача, якому вже можна писати (минула година від попереднього).
create or replace function public.notify_take(p_limit integer default 50)
returns table (user_id uuid, telegram_id bigint, is_pro boolean, player_id uuid, ids bigint[],
               n_vote integer, n_skills integer, card boolean, level_from smallint, level_to smallint,
               level_votes integer, skill_raters integer, has_card boolean)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.notify_daytime() then return; end if;
  -- взяте, але не надіслане за 10 хвилин (функція впала) — повертаємо в чергу; старше 3 діб — відкидаємо
  update notify_queue q set claimed_at = null where q.sent_at is null and q.claimed_at < now() - interval '10 minutes';
  update notify_queue q set sent_at = now(), dropped = true where q.sent_at is null and q.created_at < now() - interval '3 days';

  return query
  with users as (
    select q.user_id from notify_queue q
    left join notify_prefs pr on pr.user_id = q.user_id
    where q.sent_at is null and q.claimed_at is null
      and not coalesce(pr.stopped, false) and not coalesce(pr.blocked, false)
      and (pr.last_sent_at is null or pr.last_sent_at < now() - interval '1 hour')
    group by q.user_id
    order by min(q.id)
    limit p_limit
  ), claimed as (
    update notify_queue q set claimed_at = now()
    where q.id in (
      select q2.id from notify_queue q2 join users u on u.user_id = q2.user_id
      where q2.sent_at is null and q2.claimed_at is null
      for update skip locked
    )
    returning q.id, q.user_id, q.player_id, q.kind, q.payload
  ), agg as (
    select c.user_id,
           (array_agg(c.player_id order by c.id desc))[1] as player_id,
           array_agg(c.id order by c.id) as ids,
           (count(*) filter (where c.kind = 'vote'))::int as n_vote,
           (count(*) filter (where c.kind = 'skills'))::int as n_skills,
           bool_or(c.kind = 'card') as card,
           ((array_agg(c.payload ->> 'from' order by c.id) filter (where c.kind = 'level'))[1])::smallint as level_from,
           ((array_agg(c.payload ->> 'to' order by c.id desc) filter (where c.kind = 'level'))[1])::smallint as level_to
    from claimed c group by c.user_id
  )
  select a.user_id, p.telegram_id, (p.is_admin or coalesce(p.pro_until > now(), false)), a.player_id, a.ids,
         a.n_vote, a.n_skills, a.card, a.level_from, a.level_to,
         (select count(*)::int from votes v where v.player_id = a.player_id),
         (select count(*)::int from skill_votes s where s.player_id = a.player_id),
         exists (select 1 from player_cards pc where pc.player_id = a.player_id)
  from agg a join profiles p on p.id = a.user_id;
end $$;
revoke all on function public.notify_take(integer) from public;
grant execute on function public.notify_take(integer) to service_role;

-- Результат відправки: 'ok' — надіслано; 'skip' — нічого писати; 'blocked' — Telegram не дає писати; 'retry' — пізніше.
-- Скільки надіслано — видно з самої черги (sent_at, dropped).
create or replace function public.notify_done(p_user uuid, p_ids bigint[], p_result text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_result = 'ok' then
    update notify_queue set sent_at = now() where id = any (p_ids);
    insert into notify_prefs (user_id, last_sent_at) values (p_user, now())
      on conflict (user_id) do update set last_sent_at = now();
  elsif p_result = 'skip' then
    update notify_queue set sent_at = now(), dropped = true where id = any (p_ids);
  elsif p_result = 'blocked' then
    update notify_queue set sent_at = now(), dropped = true where id = any (p_ids);
    insert into notify_prefs (user_id, blocked) values (p_user, true)
      on conflict (user_id) do update set blocked = true, updated_at = now();
  else
    update notify_queue set claimed_at = null where id = any (p_ids);
  end if;
end $$;
revoke all on function public.notify_done(uuid, bigint[], text) from public;
grant execute on function public.notify_done(uuid, bigint[], text) to service_role;

-- Команди бота: /stop, /start, а також блокування/розблокування бота самим користувачем.
-- Повертає 'none', якщо такого користувача на сайті немає.
create or replace function public.bot_set_notify(p_telegram_id bigint, p_stopped boolean default null, p_blocked boolean default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  u uuid;
begin
  select id into u from profiles where telegram_id = p_telegram_id;
  if u is null then return 'none'; end if;
  insert into notify_prefs (user_id, stopped, blocked)
  values (u, coalesce(p_stopped, false), coalesce(p_blocked, false))
  on conflict (user_id) do update set
    stopped = coalesce(p_stopped, notify_prefs.stopped),
    blocked = coalesce(p_blocked, notify_prefs.blocked),
    updated_at = now();
  return 'ok';
end $$;
revoke all on function public.bot_set_notify(bigint, boolean, boolean) from public;
grant execute on function public.bot_set_notify(bigint, boolean, boolean) to service_role;

-- ============ Розклад ============
-- Раз на 5 хвилин: якщо вдень є кому писати — викликаємо Edge Function (без підпису: вона лише розсилає чергу за правилами вище).
create or replace function public.notify_kick() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.notify_daytime() then return; end if;
  if not exists (
    select 1 from notify_queue q left join notify_prefs pr on pr.user_id = q.user_id
    where q.sent_at is null and q.claimed_at is null
      and not coalesce(pr.stopped, false) and not coalesce(pr.blocked, false)
      and (pr.last_sent_at is null or pr.last_sent_at < now() - interval '1 hour')
  ) then
    return;
  end if;
  perform net.http_post(
    url := 'https://ukqflzakelwvxioghlsg.supabase.co/functions/v1/notify-send',
    body := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 30000
  );
end $$;
revoke all on function public.notify_kick() from public;

select cron.unschedule('notify-send') where exists (select 1 from cron.job where jobname = 'notify-send');
select cron.schedule('notify-send', '*/5 * * * *', 'select public.notify_kick()');

select 'ok' as migration_026;
