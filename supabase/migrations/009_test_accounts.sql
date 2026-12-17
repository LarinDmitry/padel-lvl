-- Метка тестовых аккаунтов: в них администратор может войти кнопкой «Увійти як» (функция test-login).
-- Функция дополнительно проверяет auth.users.raw_user_meta_data.test = true.
alter table public.profiles add column if not exists is_test boolean not null default false;
update public.profiles p set is_test = true
from auth.users u
where u.id = p.id and (u.raw_user_meta_data ->> 'test') = 'true';
