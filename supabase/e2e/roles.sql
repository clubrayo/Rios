-- Roles y permisos equivalentes a los de un proyecto Supabase (solo para la pila local de pruebas).
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login password 'local' noinherit;
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login password 'local' createrole noinherit;
create schema auth authorization supabase_auth_admin;
grant create on database rios to supabase_auth_admin;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
