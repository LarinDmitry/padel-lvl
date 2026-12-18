-- Позначка тестових акаунтів: у них адміністратор може увійти кнопкою «Увійти як» (функція test-login).
-- Функція додатково перевіряє auth.users.raw_user_meta_data.test = true.
alter table public.profiles add column if not exists is_test boolean not null default false;
update public.profiles p set is_test = true
from auth.users u
where u.id = p.id and (u.raw_user_meta_data ->> 'test') = 'true';
