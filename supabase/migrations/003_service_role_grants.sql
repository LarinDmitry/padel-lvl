-- Проект создан без «Grant API access to new tables automatically», поэтому серверной роли
-- (Edge Functions telegram-auth и sync-player) нужны явные права. RLS она обходит, но права на таблицы требуются.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
