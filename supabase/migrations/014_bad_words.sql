-- Нецензурні слова більше не блокують відгук: вони розмиваються під час показу (як спойлер у Telegram).
-- Список шаблонів редагують адміністратори. Шаблон без «*» — «слово починається з», «*» — будь-які символи.

create table if not exists public.bad_words (
  pattern text primary key check (pattern = lower(pattern) and char_length(pattern) between 2 and 40),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
alter table public.bad_words enable row level security;
drop policy if exists "bad words: read" on public.bad_words;
create policy "bad words: read" on public.bad_words for select to anon, authenticated using (true);
revoke all on public.bad_words from anon, authenticated;
grant select on public.bad_words to anon, authenticated;
grant all on public.bad_words to service_role;

insert into public.bad_words (pattern) values
  ('хуй'), ('хуе'), ('хуё'), ('хуя'), ('хую'), ('хуи'), ('нахуй'), ('нахуя'), ('похуй'), ('похую'),
  ('пизд'), ('пздц'), ('бля'), ('ебат'), ('ебан'), ('ебал'), ('ебу'), ('ебл'), ('ебн'), ('ёб'), ('ибат'), ('ибан'),
  ('заеб'), ('наеб'), ('поеб'), ('проеб'), ('выеб'), ('уеб'), ('отъеб'), ('съеб'), ('доеб'), ('разъеб'), ('долбоеб'), ('долбоёб'),
  ('мудак'), ('мудач'), ('мудил'), ('пидор'), ('пидар'), ('підор'), ('залуп'), ('гандон'), ('шлюх'),
  ('сука'), ('суки'), ('суке'), ('суку'), ('сукой'), ('сучар'), ('сучк'),
  ('fuck'), ('fck'), ('shit'), ('bitch'), ('cunt'), ('asshole'), ('dickhead'), ('motherf')
on conflict do nothing;

create or replace function public.add_bad_word(p_pattern text)
returns void language plpgsql security definer set search_path = public as $$
declare
  p text := lower(trim(coalesce(p_pattern, '')));
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  if char_length(replace(p, '*', '')) < 2 then raise exception 'Закороткий шаблон'; end if;
  if p ~ '\s' then raise exception 'Одне слово без пробілів'; end if;
  insert into bad_words (pattern, created_by) values (p, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.remove_bad_word(p_pattern text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Лише для адміністраторів'; end if;
  delete from bad_words where pattern = lower(p_pattern);
end $$;

revoke all on function public.add_bad_word(text) from public;
revoke all on function public.remove_bad_word(text) from public;
grant execute on function public.add_bad_word(text) to authenticated;
grant execute on function public.remove_bad_word(text) to authenticated;

-- відгук більше не відхиляється через лайку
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
  insert into player_comments (player_id, author_id, body) values (p_player, uid, b)
  on conflict (player_id, author_id) do update set body = excluded.body, updated_at = now(), hidden_at = null, hidden_by = null;
end $$;

drop function if exists public.has_profanity(text);
