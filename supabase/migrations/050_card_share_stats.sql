-- 050: «Поділитися карткою» (#9) — аналітика для суперадміна.
-- Скільки разів поділилися (подія card_share {ch, format}) і скільки людей прийшло за посиланнями з карток
-- (page_view з from=card і ch — мережа або формат картинки з QR), по каналах.

create or replace function public.card_share_stats(p_days integer default 30, p_internal boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := ((now() at time zone 'Europe/Kyiv')::date - (least(greatest(p_days, 1), 60) - 1))::timestamp at time zone 'Europe/Kyiv';
begin
  if not public.is_superadmin() then raise exception 'Лише для суперадміністратора'; end if;
  return (
    with ev as (
      select * from events
      where at >= since and (p_internal or role <> 'super')
        and (name = 'card_share' or (name = 'page_view' and props->>'from' = 'card'))
    ),
    ch as (
      select coalesce(props->>'ch', '?') ch,
        count(*) filter (where name = 'card_share') shares,
        count(*) filter (where name = 'page_view') visits,
        count(distinct sid) filter (where name = 'page_view') visitors
      from ev group by 1
    )
    select jsonb_build_object(
      'shares', (select count(*) from ev where name = 'card_share'),
      'visits', (select count(*) from ev where name = 'page_view'),
      'visitors', (select count(distinct sid) from ev where name = 'page_view'),
      'channels', coalesce((select jsonb_agg(jsonb_build_object('ch', ch, 'shares', shares, 'visits', visits, 'visitors', visitors)
                                             order by visits desc, shares desc) from ch), '[]'::jsonb),
      'formats', coalesce((select jsonb_agg(jsonb_build_object('format', f, 'shares', n) order by n desc)
                           from (select coalesce(props->>'format', '?') f, count(*) n from ev where name = 'card_share' group by 1) x), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.card_share_stats(integer, boolean) from public, anon;
grant execute on function public.card_share_stats(integer, boolean) to authenticated;
