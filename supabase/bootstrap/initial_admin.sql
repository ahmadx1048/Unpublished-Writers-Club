-- ONE-TIME MANUAL BOOTSTRAP SQL (NOT A VERSIONED MIGRATION)
-- Run manually in the Supabase SQL Editor AFTER the owner logs in via Discord once.
-- NEVER assign the first admin by username. Use the immutable auth.users.id UUID.

-- Replace both occurrences of <OWNER_SUPABASE_USER_UUID> before executing.
begin;

update public.profiles
set role = 'admin'
where id = '<OWNER_SUPABASE_USER_UUID>'::uuid;

insert into public.audit_logs (actor_id, actor_role, action, target_type, target_id, reason)
values (
  null,
  'bootstrap',
  'initial_admin_bootstrap',
  'profile',
  '<OWNER_SUPABASE_USER_UUID>'::uuid,
  'one-time initial admin assignment by UUID'
);

commit;
