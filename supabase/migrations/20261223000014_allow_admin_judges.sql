-- Migration 0014: Allow admins to be assigned as judges (including self-assignment)
-- C1 isolation remains enforced: any admin who has ever been a judge on an event
-- still cannot read other judges' evaluations, review submissions, or look up owners
-- for that event (enforced via private.has_ever_been_judge).

create or replace function private.can_evaluate_submission(p_event_id uuid, p_submission_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_assigned_judge(p_event_id)
    and exists (
      select 1 from public.events e
      where e.id = p_event_id
        and e.status in ('judging', 'voting')
        and e.judging_opens_at is not null and now() >= e.judging_opens_at
        and e.judging_closes_at is not null and now() < e.judging_closes_at
    )
    and exists (
      select 1 from public.submissions s
      where s.id = p_submission_id
        and s.event_id = p_event_id
        and s.status = 'approved'
    )
    -- Fail closed: owner mapping MUST exist and not equal caller.
    and exists (
      select 1 from private.submission_owners o
      where o.submission_id = p_submission_id
        and o.event_id = p_event_id
        and o.owner_id <> auth.uid()
    );
$$;

create or replace function public.admin_assign_judge(
  p_event_id uuid,
  p_judge_id uuid,
  p_reason text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.profiles;
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;

  select * into v_target from public.profiles where id = p_judge_id;
  if v_target.id is null or v_target.deactivated_at is not null then
    raise exception 'judge_ineligible' using errcode = 'P0001';
  end if;

  select * into v_ev from public.events where id = p_event_id;
  if v_ev.id is null or v_ev.status in ('archived', 'cancelled', 'results_published') then
    raise exception 'event_not_assignable' using errcode = 'P0001';
  end if;

  if not v_ev.allow_judge_entry and exists (
    select 1 from private.submission_owners where event_id = p_event_id and owner_id = p_judge_id
  ) then
    raise exception 'conflict_of_interest: user has already submitted to this event' using errcode = 'P0001';
  end if;

  insert into public.event_judges (event_id, judge_id, assigned_by)
  values (p_event_id, p_judge_id, auth.uid())
  on conflict (event_id, judge_id) do update
    set removed_at = null,
        removed_by = null,
        remove_reason = null,
        assigned_by = auth.uid(),
        assigned_at = now();

  perform private.write_audit_log('judge_assigned', 'profile', p_judge_id, p_event_id, p_reason);
end;
$$;

create or replace function public.admin_set_user_role(
  p_target_id uuid,
  p_new_role public.user_role,
  p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_old_role public.user_role;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('unpublished:last_admin', 0));
  select role into v_old_role from public.profiles where id = p_target_id for update;
  if v_old_role is null then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if v_old_role = p_new_role then return; end if;

  update public.profiles set role = p_new_role where id = p_target_id;
  perform private.write_audit_log(
    'user_role_changed', 'profile', p_target_id, null, p_reason,
    jsonb_build_object('old_role', v_old_role, 'new_role', p_new_role)
  );
end;
$$;
