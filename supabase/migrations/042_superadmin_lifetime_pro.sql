-- 042: суперадмін завжди має Pro (довічно).
-- profiles.pro_until — кеш строку Pro (його веде тригер pro_sync з pro_subscriptions). Для суперадміна
-- тримаємо там 9999-12-31: усі перевірки «pro_until > now()» (is_pro, бот, сповіщення, перегляди, ліміти)
-- працюють без змін. Коли прапорець суперадміна знімають — строк знову рахується з підписок.

create or replace function public.superadmin_pro() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_superadmin then
    new.pro_until := timestamptz '9999-12-31 00:00:00+00';
  elsif tg_op = 'UPDATE' and old.is_superadmin then
    new.pro_until := (select max(ends_at) from pro_subscriptions where user_id = new.id and revoked_at is null);
  end if;
  return new;
end $$;
revoke all on function public.superadmin_pro() from public, anon, authenticated;

drop trigger if exists superadmin_pro on public.profiles;
create trigger superadmin_pro before insert or update of is_superadmin, pro_until on public.profiles
  for each row execute function public.superadmin_pro();

update public.profiles set pro_until = timestamptz '9999-12-31 00:00:00+00' where is_superadmin;
