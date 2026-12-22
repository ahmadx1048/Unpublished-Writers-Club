-- Migration 0012: Explicit service_role privileges for hosted Supabase
-- Hosted Supabase projects may not grant blanket DML on public tables to service_role
-- after default-deny revocations in 0010.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
