-- Проєкт створено без «Grant API access to new tables automatically», тому серверній ролі
-- (Edge Functions telegram-auth і sync-player) потрібні явні права. RLS вона обходить, але права на таблиці потрібні.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
