-- 044: аналітика бота в чатах і блокування чатів (SUPER-B-01 + рішення власника 22.12).
--  * bot_stats падала з «column reference "found" is ambiguous» (змінна FOUND у PL/pgSQL) — блок не показувався з 21.12;
--  * більше цифр: нові/вийшли групи за період, активні групи, охоплення учасників, скільки людей користуються ботом, команди по днях;
--  * суперадмін може вивести бота з чату й заблокувати чат: якщо бота додадуть знову, він одразу вийде.

alter table public.bot_chats add column if not exists members integer;          -- учасників (getChatMemberCount)
alter table public.bot_chats add column if not exists members_at timestamptz;   -- коли востаннє оновлено
alter table public.bot_chats add column if not exists blocked_at timestamptz;   -- заблоковано суперадміном
alter table public.bot_chats add column if not exists blocked_reason text;

create or replace function public.bot_stats(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - make_interval(days => least(greatest(p_days, 1), 60));
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return jsonb_build_object(
    'groups_active', (select count(*) from bot_chats c where c.type in ('group', 'supergroup') and c.removed_at is null),
    'groups_total', (select count(*) from bot_chats c where c.type in ('group', 'supergroup')),
    'groups_new', (select count(*) from bot_chats c where c.type in ('group', 'supergroup') and c.added_at >= since),
    'groups_left', (select count(*) from bot_chats c where c.type in ('group', 'supergroup') and c.removed_at >= since),
    'groups_blocked', (select count(*) from bot_chats c where c.blocked_at is not null),
    'groups_used', (select count(distinct l.chat_id) from bot_log l where l.at >= since and l.chat_type in ('group', 'supergroup')
                      and l.cmd in ('lvl', 'check', 'match_start')),
    'members_reach', (select coalesce(sum(c.members), 0) from bot_chats c where c.type in ('group', 'supergroup') and c.removed_at is null),
    'users', (select count(distinct l.tg_user) from bot_log l where l.at >= since and l.tg_user is not null),
    'users_private', (select count(distinct l.tg_user) from bot_log l where l.at >= since and l.chat_type = 'private' and l.tg_user is not null),
    'commands', (select coalesce(jsonb_agg(jsonb_build_object('cmd', x.cmd, 'chat', x.chat_type, 'n', x.n, 'found', x.f) order by x.n desc), '[]'::jsonb)
                 from (select l.cmd, l.chat_type, count(*) as n, count(*) filter (where l.found > 0) as f
                       from bot_log l where l.at >= since group by 1, 2) x),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'n', d.n) order by d.day), '[]'::jsonb)
              from (select (l.at at time zone 'Europe/Kyiv')::date as day, count(*) as n
                    from bot_log l where l.at >= since and l.cmd in ('lvl', 'check', 'match_start') group by 1) d),
    'chats', (select coalesce(jsonb_agg(jsonb_build_object(
                'chat_id', c.chat_id::text, 'title', c.title, 'type', c.type, 'added_at', c.added_at,
                'removed', c.removed_at is not null, 'blocked', c.blocked_at is not null, 'blocked_reason', c.blocked_reason,
                'members', c.members,
                'commands', (select count(*) from bot_log l where l.chat_id = c.chat_id and l.at >= since and l.cmd in ('lvl', 'check', 'match_start')),
                'users', (select count(distinct l.tg_user) from bot_log l where l.chat_id = c.chat_id and l.at >= since),
                'limits', (select count(*) from bot_log l where l.chat_id = c.chat_id and l.at >= since and l.cmd = 'limit'),
                'last_at', (select max(l.at) from bot_log l where l.chat_id = c.chat_id))
              order by (c.removed_at is null) desc, c.added_at desc), '[]'::jsonb)
              from bot_chats c where c.type in ('group', 'supergroup'))
  );
end $$;
revoke all on function public.bot_stats(integer) from public, anon;
grant execute on function public.bot_stats(integer) to authenticated;

-- Зняти блокування (бот сам не повернеться — його мають знову додати в чат).
create or replace function public.bot_chat_unblock(p_chat bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  update bot_chats set blocked_at = null, blocked_reason = null, updated_at = now() where chat_id = p_chat;
end $$;
revoke all on function public.bot_chat_unblock(bigint) from public, anon;
grant execute on function public.bot_chat_unblock(bigint) to authenticated;

select 'ok' as migration_044;
