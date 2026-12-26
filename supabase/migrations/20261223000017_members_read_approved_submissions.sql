-- Migration 0017: Allow active authenticated members to read approved
-- submissions immediately after admin approval (even before voting opens).

create or replace function private.can_read_submission(p_submission_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.submissions s
    join public.events e on e.id = s.event_id
    where s.id = p_submission_id
      and (
        private.is_admin()
        or private.is_submission_owner(s.id)
        or (
          s.status = 'approved'
          and private.is_active()
        )
        or (
          s.status = 'approved'
          and private.is_event_revealed(e.id)
        )
      )
  );
$$;
