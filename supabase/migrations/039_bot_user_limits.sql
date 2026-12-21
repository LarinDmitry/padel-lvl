-- 039. Ліміти команд бота (#10), рішення власника продукту:
--   • суперадмін — без обмежень;
--   • Pro й адміністратори — не більше 30 команд (/lvl, /check) на добу (за Києвом) на людину, у всіх чатах разом;
--   • решта — як було: не більше 20 команд на годину в одному чаті.

alter table public.bot_log add column if not exists tg_user bigint; -- хто надіслав команду (Telegram id)
create index if not exists bot_log_user_idx on public.bot_log (tg_user, at);

drop function if exists public.bot_allowed(bigint, integer);

-- Повертає: 'ok' — можна; 'user' — вичерпано денний ліміт людини (Pro/адмін); 'chat' — вичерпано годинний ліміт чату.
create or replace function public.bot_allowed(p_chat bigint, p_user bigint)
returns text language plpgsql security definer set search_path = public as $$
declare
  pr profiles;
  day_start timestamptz := date_trunc('day', now() at time zone 'Europe/Kyiv') at time zone 'Europe/Kyiv';
begin
  if random() < 0.02 then delete from bot_log where at < now() - interval '60 days'; end if;
  select * into pr from profiles where telegram_id = p_user and not is_test;
  if pr.is_superadmin then return 'ok'; end if;
  if pr.is_admin or coalesce(pr.pro_until > now(), false) then
    if (select count(*) from bot_log where tg_user = p_user and cmd in ('lvl', 'check') and at >= day_start) >= 30 then
      return 'user';
    end if;
    return 'ok';
  end if;
  if (select count(*) from bot_log where chat_id = p_chat and cmd in ('lvl', 'check') and at > now() - interval '1 hour') >= 20 then
    return 'chat';
  end if;
  return 'ok';
end $$;
revoke all on function public.bot_allowed(bigint, bigint) from public;
grant execute on function public.bot_allowed(bigint, bigint) to service_role;

select 'ok' as migration_039;
