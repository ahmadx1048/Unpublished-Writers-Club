-- Migration 0008: Canonical security helper functions and invariant triggers

create function private.is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles
    where id = auth.uid() and deactivated_at is null
  );
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles
    where id = auth.uid()
      and deactivated_at is null
      and role = 'admin'
  );
$$;

create function private.is_assigned_judge(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active() and exists (
    select 1 from public.event_judges
    where event_id = p_event_id
      and judge_id = auth.uid()
      and removed_at is null
  );
$$;

-- Defense in depth for C1: checks EVER assigned (even if soft-removed).
create function private.has_ever_been_judge(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.event_judges
    where event_id = p_event_id
      and judge_id = p_profile_id
  );
$$;

-- Canonical reveal predicate (fixes C2 everywhere).
create function private.is_event_revealed(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id
      and e.status in ('results_published', 'archived')
      and e.published_at is not null
      and e.published_at <= now()
      and e.results_at is not null
      and e.results_at <= now()
  );
$$;

create function private.is_submission_owner(p_submission_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active() and exists (
    select 1 from private.submission_owners
    where submission_id = p_submission_id
      and owner_id = auth.uid()
  );
$$;

-- Canonical submission readability predicate (reused by RLS, voting, feedback, Storage).
create function private.can_read_submission(p_submission_id uuid)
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
        (private.is_admin() and not private.has_ever_been_judge(e.id, auth.uid()))
        or private.is_submission_owner(s.id)
        or (
          s.status = 'approved'
          and e.status in ('judging', 'voting', 'results_pending', 'results_published', 'archived')
          and private.is_assigned_judge(e.id)
          and not exists (
            select 1 from private.submission_owners o
            where o.submission_id = s.id and o.owner_id = auth.uid()
          )
        )
        or (
          s.status = 'approved'
          and e.members_can_read_during_voting -- [DECISION #1]
          and e.status in ('voting', 'judging')
          and e.voting_opens_at is not null and e.voting_opens_at <= now()
          and e.voting_closes_at is not null and now() < e.voting_closes_at
          and private.is_active()
        )
        or (
          s.status = 'approved'
          and private.is_event_revealed(e.id)
        )
      )
  );
$$;

create function private.can_evaluate_submission(p_event_id uuid, p_submission_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_assigned_judge(p_event_id)
    and not private.is_admin() -- [DECISION #5]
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

-- Safe UUID extractor for Storage policies (CASE guarantees short-circuit before ::uuid cast).
create function private.try_extract_submission_id(p_bucket text, p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_bucket = 'event-submissions'
     and p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    then replace(split_part(p_name, '/', 2), '.pdf', '')::uuid
    else null
  end;
$$;

create function private.write_audit_log(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_event_id uuid default null,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  select coalesce(p.role::text, 'system') into v_role
  from public.profiles p
  where p.id = auth.uid();

  insert into public.audit_logs (
    actor_id, actor_role, action, target_type, target_id, event_id, reason, metadata
  ) values (
    auth.uid(), coalesce(v_role, 'system'), p_action, p_target_type, p_target_id,
    p_event_id, p_reason, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

-- Triggers
create function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function private.lock_scoring_config()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid := case when tg_op = 'DELETE' then old.event_id else new.event_id end;
  v_old_event_id uuid := case when tg_op = 'UPDATE' then old.event_id else v_event_id end;
begin
  if exists (
    select 1 from public.events
    where id in (v_event_id, v_old_event_id)
      and scoring_frozen_at is not null
  ) then
    raise exception 'scoring_locked: event scoring configuration is frozen'
      using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger lock_event_scoring before insert or update or delete on public.event_scoring
  for each row execute function private.lock_scoring_config();
create trigger lock_evaluation_criteria before insert or update or delete on public.evaluation_criteria
  for each row execute function private.lock_scoring_config();
create trigger lock_tie_break_rules before insert or update or delete on public.event_tie_break_rules
  for each row execute function private.lock_scoring_config();

create function private.guard_event_invariants()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.mode is distinct from old.mode then
    if old.status <> 'draft' or exists (select 1 from public.submissions where event_id = old.id) then
      raise exception 'mode_immutable: event mode cannot change after draft or activity'
        using errcode = 'P0001';
    end if;
  end if;

  if old.scoring_frozen_at is not null and new.scoring_frozen_at is distinct from old.scoring_frozen_at then
    raise exception 'freeze_immutable: scoring_frozen_at cannot be cleared or changed'
      using errcode = 'P0001';
  end if;

  if old.published_at is not null and new.published_at is null then
    raise exception 'unpublish_forbidden: published events cannot be unpublished directly'
      using errcode = 'P0001';
  end if;

  if new.status is distinct from old.status and old.status in ('archived', 'cancelled') then
    raise exception 'terminal_status: event is already in terminal state %', old.status
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger guard_event_invariants before update on public.events
  for each row execute function private.guard_event_invariants();

create function private.guard_last_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_remaining int;
begin
  if (old.role = 'admin' and old.deactivated_at is null)
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.deactivated_at is not null) then
    perform pg_advisory_xact_lock(hashtextextended('unpublished:last_admin', 0));
    select count(*) into v_remaining
    from public.profiles
    where role = 'admin' and deactivated_at is null and id <> old.id;
    if v_remaining = 0 then
      raise exception 'last_admin: cannot remove or deactivate the last active admin'
        using errcode = 'P0001';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger guard_last_admin before update or delete on public.profiles
  for each row execute function private.guard_last_admin();

create function private.check_evaluation_score()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_max int;
  v_submitted timestamptz;
begin
  select submitted_at into v_submitted
  from public.evaluations
  where id = coalesce(new.evaluation_id, old.evaluation_id);

  if v_submitted is not null then
    raise exception 'evaluation_submitted: submitted evaluations cannot be modified'
      using errcode = 'P0001';
  end if;

  if tg_op <> 'DELETE' then
    select max_points into v_max
    from public.evaluation_criteria
    where id = new.criterion_id and event_id = new.event_id;
    if v_max is null then
      raise exception 'invalid_criterion: criterion does not belong to event'
        using errcode = '23503';
    end if;
    if new.score > v_max then
      raise exception 'score_exceeds_max: score % exceeds maximum %', new.score, v_max
        using errcode = '22003';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger check_evaluation_score before insert or update or delete on public.evaluation_scores
  for each row execute function private.check_evaluation_score();

create function private.check_feedback_mode()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_mode public.event_mode;
begin
  if new.submission_id is not null then
    select e.mode into v_mode
    from public.submissions s
    join public.events e on e.id = s.event_id
    where s.id = new.submission_id;

    if v_mode is null or v_mode::text <> tg_argv[0] then
      raise exception 'wrong_feedback_mode: expected % event submission', tg_argv[0]
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger check_public_feedback_mode before insert or update on public.public_feedback
  for each row execute function private.check_feedback_mode('public');
create trigger check_anonymous_feedback_mode before insert or update on public.anonymous_feedback
  for each row execute function private.check_feedback_mode('anonymous');

create function private.prevent_log_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_immutable: log rows cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.prevent_log_mutation();
create trigger identity_lookup_logs_immutable before update or delete on private.identity_lookup_logs
  for each row execute function private.prevent_log_mutation();

create trigger touch_profiles before update on public.profiles for each row execute function private.touch_updated_at();
create trigger touch_events before update on public.events for each row execute function private.touch_updated_at();
create trigger touch_event_scoring before update on public.event_scoring for each row execute function private.touch_updated_at();
create trigger touch_submissions before update on public.submissions for each row execute function private.touch_updated_at();
create trigger touch_evaluations before update on public.evaluations for each row execute function private.touch_updated_at();
create trigger touch_public_stories before update on public.public_stories for each row execute function private.touch_updated_at();
create trigger touch_public_feedback before update on public.public_feedback for each row execute function private.touch_updated_at();
create trigger touch_anonymous_feedback before update on public.anonymous_feedback for each row execute function private.touch_updated_at();
create trigger touch_hall_entries before update on public.hall_entries for each row execute function private.touch_updated_at();
create trigger touch_admin_messages before update on public.admin_messages for each row execute function private.touch_updated_at();
create trigger touch_announcements before update on public.announcements for each row execute function private.touch_updated_at();

-- Default-deny revoke on all helper and trigger functions.
revoke all on all functions in schema private from public, anon, authenticated;

-- Minimum grants required for RLS and Storage policy evaluation.
grant usage on schema private to anon, authenticated;
grant execute on function
  private.is_event_revealed(uuid),
  private.can_read_submission(uuid),
  private.try_extract_submission_id(text, text)
to anon, authenticated;
grant execute on function
  private.is_active(),
  private.is_admin(),
  private.is_assigned_judge(uuid),
  private.has_ever_been_judge(uuid, uuid),
  private.is_submission_owner(uuid),
  private.can_evaluate_submission(uuid, uuid)
to authenticated;
