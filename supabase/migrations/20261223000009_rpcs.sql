-- Migration 0009: Explicit workflow RPCs (SECURITY DEFINER, default-deny grants in 0010)

-- =====================================================================
-- A. Profiles, Roles, Deactivation & Anonymization
-- =====================================================================

create function public.get_my_profile()
returns table (
  id uuid,
  username text,
  avatar_url text,
  role public.user_role,
  deactivated_at timestamptz,
  created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.avatar_url, p.role, p.deactivated_at, p.created_at
  from public.profiles p
  where p.id = auth.uid();
$$;

create function public.admin_set_user_role(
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

  if p_new_role = 'admin' and exists (
    select 1 from public.event_judges ej
    join public.events e on e.id = ej.event_id
    where ej.judge_id = p_target_id
      and ej.removed_at is null
      and e.status not in ('archived', 'cancelled')
  ) then
    raise exception 'separation_of_duties: remove active judge assignments before promoting to admin'
      using errcode = 'P0001';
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

create function public.admin_deactivate_user(p_target_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_target_id = auth.uid() then raise exception 'cannot_deactivate_self' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('unpublished:last_admin', 0));
  update public.profiles
  set deactivated_at = coalesce(deactivated_at, now()),
      deactivated_reason = p_reason
  where id = p_target_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('user_deactivated', 'profile', p_target_id, null, p_reason);
end;
$$;

create function public.admin_reactivate_user(p_target_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles where id = p_target_id and anonymized_at is not null) then
    raise exception 'account_anonymized' using errcode = 'P0001';
  end if;

  update public.profiles
  set deactivated_at = null, deactivated_reason = null
  where id = p_target_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('user_reactivated', 'profile', p_target_id, null, p_reason);
end;
$$;

create function public.admin_anonymize_user(p_target_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_target_id = auth.uid() then raise exception 'cannot_anonymize_self' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('unpublished:last_admin', 0));
  update public.profiles
  set username = 'Deleted Writer',
      avatar_url = null,
      role = 'member',
      deactivated_at = coalesce(deactivated_at, now()),
      deactivated_reason = 'anonymized',
      anonymized_at = now()
  where id = p_target_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;

  delete from private.discord_accounts where profile_id = p_target_id;
  perform private.write_audit_log('user_anonymized', 'profile', p_target_id, null, p_reason);
end;
$$;

-- =====================================================================
-- B. Events, Scoring Freeze, State Machine & Judges
-- =====================================================================

create function public.admin_create_event(
  p_slug text,
  p_title text,
  p_mode public.event_mode,
  p_theme text default null,
  p_description text default '',
  p_rules_markdown text default '',
  p_timezone text default 'UTC'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.events (slug, title, mode, theme, description, rules_markdown, timezone, created_by)
  values (p_slug, p_title, p_mode, p_theme, coalesce(p_description, ''), coalesce(p_rules_markdown, ''), p_timezone, auth.uid())
  returning id into v_id;

  insert into public.event_scoring (event_id) values (v_id);
  perform private.write_audit_log('event_created', 'event', v_id, v_id, null,
    jsonb_build_object('slug', p_slug, 'mode', p_mode));
  return v_id;
end;
$$;

create function public.admin_update_event(
  p_event_id uuid,
  p_title text,
  p_theme text,
  p_description text,
  p_rules_markdown text,
  p_min_words int,
  p_max_words int,
  p_timezone text,
  p_opens_at timestamptz,
  p_deadline_at timestamptz,
  p_judging_opens_at timestamptz,
  p_judging_closes_at timestamptz,
  p_voting_opens_at timestamptz,
  p_voting_closes_at timestamptz,
  p_results_at timestamptz,
  p_reason text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if v_ev.status in ('archived', 'cancelled') then
    raise exception 'terminal_status' using errcode = 'P0001';
  end if;

  if (v_ev.opens_at is not null and v_ev.opens_at <= now() and p_opens_at is distinct from v_ev.opens_at)
     or (v_ev.deadline_at is not null and v_ev.deadline_at <= now() and p_deadline_at is distinct from v_ev.deadline_at)
     or (v_ev.judging_opens_at is not null and v_ev.judging_opens_at <= now() and p_judging_opens_at is distinct from v_ev.judging_opens_at)
     or (v_ev.judging_closes_at is not null and v_ev.judging_closes_at <= now() and p_judging_closes_at is distinct from v_ev.judging_closes_at)
     or (v_ev.voting_opens_at is not null and v_ev.voting_opens_at <= now() and p_voting_opens_at is distinct from v_ev.voting_opens_at)
     or (v_ev.voting_closes_at is not null and v_ev.voting_closes_at <= now() and p_voting_closes_at is distinct from v_ev.voting_closes_at)
     or (v_ev.results_at is not null and v_ev.results_at <= now() and p_results_at is distinct from v_ev.results_at) then
    raise exception 'passed_date_immutable: use audited deadline extension where permitted' using errcode = 'P0001';
  end if;

  update public.events
  set title = p_title,
      theme = p_theme,
      description = coalesce(p_description, ''),
      rules_markdown = coalesce(p_rules_markdown, ''),
      min_words = p_min_words,
      max_words = p_max_words,
      timezone = p_timezone,
      opens_at = p_opens_at,
      deadline_at = p_deadline_at,
      judging_opens_at = p_judging_opens_at,
      judging_closes_at = p_judging_closes_at,
      voting_opens_at = p_voting_opens_at,
      voting_closes_at = p_voting_closes_at,
      results_at = p_results_at
  where id = p_event_id;

  perform private.write_audit_log('event_updated', 'event', p_event_id, p_event_id, p_reason,
    jsonb_build_object('status', v_ev.status));
end;
$$;

create function public.admin_extend_event_deadline(
  p_event_id uuid,
  p_new_deadline_at timestamptz,
  p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if v_ev.status not in ('open', 'submission_closed') then
    raise exception 'cannot_extend_in_status' using errcode = 'P0001';
  end if;
  if v_ev.deadline_at is not null and p_new_deadline_at <= v_ev.deadline_at then
    raise exception 'extension_must_be_later' using errcode = '22023';
  end if;

  update public.events
  set deadline_at = p_new_deadline_at,
      status = 'open'
  where id = p_event_id;

  perform private.write_audit_log('event_deadline_extended', 'event', p_event_id, p_event_id, p_reason,
    jsonb_build_object('old_deadline', v_ev.deadline_at, 'new_deadline', p_new_deadline_at));
end;
$$;

create function public.admin_set_event_scoring(
  p_event_id uuid,
  p_judge_weight numeric,
  p_reader_weight numeric,
  p_votes_per_member int,
  p_tie_break_mode public.tie_break_mode,
  p_tie_break_criteria uuid[] default '{}'
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_idx int := 0;
  v_cid uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.event_scoring
  set judge_weight = p_judge_weight,
      reader_weight = p_reader_weight,
      votes_per_member = p_votes_per_member,
      tie_break_mode = p_tie_break_mode
  where event_id = p_event_id;
  if not found then raise exception 'event_not_found' using errcode = 'P0002'; end if;

  delete from public.event_tie_break_rules where event_id = p_event_id;
  if p_tie_break_mode = 'criteria_priority' then
    foreach v_cid in array p_tie_break_criteria loop
      v_idx := v_idx + 1;
      insert into public.event_tie_break_rules (event_id, criterion_id, priority_order)
      values (p_event_id, v_cid, v_idx);
    end loop;
  end if;

  perform private.write_audit_log('event_scoring_updated', 'event', p_event_id, p_event_id, null);
end;
$$;

create function public.admin_replace_criteria(p_event_id uuid, p_criteria jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.event_tie_break_rules where event_id = p_event_id;
  delete from public.evaluation_criteria where event_id = p_event_id;

  insert into public.evaluation_criteria (event_id, name, description, max_points, sort_order)
  select
    p_event_id,
    btrim(x->>'name'),
    coalesce(x->>'description', ''),
    (x->>'max_points')::int,
    coalesce((x->>'sort_order')::int, 0)
  from jsonb_array_elements(p_criteria) as x;

  perform private.write_audit_log('event_criteria_replaced', 'event', p_event_id, p_event_id, null,
    jsonb_build_object('count', jsonb_array_length(p_criteria)));
end;
$$;

create function public.admin_freeze_scoring(p_event_id uuid, p_reason text default 'initial freeze')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_scoring public.event_scoring;
  v_total int;
  v_snapshot jsonb;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if v_ev.scoring_frozen_at is not null then
    raise exception 'already_frozen' using errcode = 'P0001';
  end if;

  select * into v_scoring from public.event_scoring where event_id = p_event_id;
  if v_scoring.event_id is null then raise exception 'scoring_config_missing' using errcode = 'P0001'; end if;

  select coalesce(sum(max_points), 0) into v_total
  from public.evaluation_criteria where event_id = p_event_id;
  if v_total <> v_scoring.rubric_total_points then
    raise exception 'criteria_total_invalid: sum is %, expected %', v_total, v_scoring.rubric_total_points
      using errcode = '22023';
  end if;

  if v_scoring.tie_break_mode = 'criteria_priority' and not exists (
    select 1 from public.event_tie_break_rules where event_id = p_event_id
  ) then
    raise exception 'tie_break_rules_missing' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'scoring', to_jsonb(v_scoring),
    'criteria', coalesce((select jsonb_agg(to_jsonb(c) order by c.sort_order, c.name)
                          from public.evaluation_criteria c where c.event_id = p_event_id), '[]'::jsonb),
    'tie_breaks', coalesce((select jsonb_agg(to_jsonb(t) order by t.priority_order)
                            from public.event_tie_break_rules t where t.event_id = p_event_id), '[]'::jsonb)
  ) into v_snapshot;

  update public.events
  set scoring_frozen_at = now(),
      scoring_frozen_by = auth.uid()
  where id = p_event_id;

  insert into public.scoring_change_history (event_id, version, snapshot, reason, changed_by)
  values (p_event_id, v_ev.scoring_version, v_snapshot, p_reason, auth.uid());

  perform private.write_audit_log('scoring_frozen', 'event', p_event_id, p_event_id, p_reason,
    jsonb_build_object('version', v_ev.scoring_version));
end;
$$;

create function public.admin_transition_event_status(
  p_event_id uuid,
  p_target public.event_status,
  p_reason text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_target = 'results_published' then
    raise exception 'use_publish_rpc: call admin_publish_results to publish' using errcode = 'P0001';
  end if;

  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;

  if not (
    (v_ev.status = 'draft' and p_target in ('open', 'cancelled')) or
    (v_ev.status = 'open' and p_target in ('submission_closed', 'cancelled')) or
    (v_ev.status = 'submission_closed' and p_target in ('judging', 'voting', 'cancelled')) or
    (v_ev.status = 'judging' and p_target in ('voting', 'results_pending', 'cancelled')) or
    (v_ev.status = 'voting' and p_target in ('judging', 'results_pending', 'cancelled')) or
    (v_ev.status = 'results_published' and p_target = 'archived')
  ) then
    raise exception 'invalid_transition: % -> %', v_ev.status, p_target using errcode = 'P0001';
  end if;

  if p_target = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  if v_ev.status = 'draft' and p_target = 'open' and v_ev.scoring_frozen_at is null then
    perform public.admin_freeze_scoring(p_event_id, 'auto-freeze on opening event');
  end if;

  if p_target = 'submission_closed' and (v_ev.deadline_at is null or now() < v_ev.deadline_at) then
    raise exception 'deadline_not_reached' using errcode = 'P0001';
  end if;

  if p_target = 'results_pending' and (
    v_ev.judging_closes_at is null or now() < v_ev.judging_closes_at or
    v_ev.voting_closes_at is null or now() < v_ev.voting_closes_at
  ) then
    raise exception 'judging_or_voting_still_open' using errcode = 'P0001';
  end if;

  if p_target = 'archived' and not private.is_event_revealed(p_event_id) then
    raise exception 'event_not_revealed' using errcode = 'P0001';
  end if;

  update public.events set status = p_target where id = p_event_id;
  perform private.write_audit_log('event_status_changed', 'event', p_event_id, p_event_id, p_reason,
    jsonb_build_object('from', v_ev.status, 'to', p_target));
end;
$$;

create function public.admin_assign_judge(p_event_id uuid, p_judge_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.profiles;
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_judge_id = auth.uid() then
    raise exception 'self_assignment_forbidden' using errcode = 'P0001';
  end if;
  select * into v_target from public.profiles where id = p_judge_id;
  if v_target.id is null or v_target.deactivated_at is not null then
    raise exception 'judge_ineligible' using errcode = 'P0001';
  end if;
  if v_target.role = 'admin' then
    raise exception 'separation_of_duties: admins cannot be assigned as judges' using errcode = 'P0001';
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

create function public.admin_remove_judge(p_event_id uuid, p_judge_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_judge_id = auth.uid() then
    raise exception 'self_removal_forbidden' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  update public.event_judges
  set removed_at = now(), removed_by = auth.uid(), remove_reason = p_reason
  where event_id = p_event_id and judge_id = p_judge_id and removed_at is null;
  if not found then raise exception 'assignment_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('judge_removed', 'profile', p_judge_id, p_event_id, p_reason);
end;
$$;

create function public.judge_list_assignments()
returns table (
  event_id uuid,
  slug text,
  title text,
  status public.event_status,
  judging_opens_at timestamptz,
  judging_closes_at timestamptz,
  approved_entry_count bigint,
  submitted_eval_count bigint
)
language sql stable security definer set search_path = '' as $$
  select
    e.id, e.slug, e.title, e.status, e.judging_opens_at, e.judging_closes_at,
    (select count(*) from public.submissions s where s.event_id = e.id and s.status = 'approved'),
    (select count(*) from public.evaluations ev where ev.event_id = e.id and ev.judge_id = auth.uid() and ev.submitted_at is not null)
  from public.event_judges ej
  join public.events e on e.id = ej.event_id
  where ej.judge_id = auth.uid()
    and ej.removed_at is null
    and private.is_active()
  order by e.judging_opens_at desc nulls last;
$$;

-- =====================================================================
-- C. Submissions, Upload Sessions, Review, Evaluations & Voting
-- =====================================================================

create function public.create_submission_upload_session(
  p_event_id uuid,
  p_expected_size_bytes bigint
)
returns table (token uuid, quarantine_path text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_token uuid := gen_random_uuid();
  v_path text;
  v_exp timestamptz := now() + interval '15 minutes';
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id;
  if v_ev.id is null or v_ev.status <> 'open'
     or now() < v_ev.opens_at or now() >= v_ev.deadline_at then
    raise exception 'submissions_closed' using errcode = 'P0001';
  end if;
  if not v_ev.allow_judge_entry and private.is_assigned_judge(p_event_id) then
    raise exception 'judge_cannot_enter' using errcode = 'P0001';
  end if;
  if p_expected_size_bytes <= 0 or p_expected_size_bytes > v_ev.max_pdf_bytes then
    raise exception 'invalid_file_size' using errcode = '22023';
  end if;

  v_path := v_token::text || '.pdf';
  insert into private.upload_sessions (token, event_id, uploader_id, quarantine_path, expected_size_bytes, expires_at)
  values (v_token, p_event_id, auth.uid(), v_path, p_expected_size_bytes, v_exp);

  return query select v_token, v_path, v_exp;
end;
$$;

-- Restricted exclusively to service_role (called by server Route Handler after PDF sanitization).
-- Lives in public so PostgREST can route service_role RPC calls while private schema stays unexposed.
create function public.service_finalize_submission_upload(
  p_uploader_id uuid,
  p_upload_token uuid,
  p_title text,
  p_synopsis text,
  p_word_count_reported int,
  p_pdf_sha256 text,
  p_pdf_size_bytes bigint
)
returns table (submission_id uuid, event_id uuid, pdf_path text)
language plpgsql security definer set search_path = '' as $$
declare
  v_sess private.upload_sessions;
  v_ev public.events;
  v_existing public.submissions;
  v_sub_id uuid;
  v_code text;
  v_canonical_path text;
begin
  if not exists (select 1 from public.profiles where id = p_uploader_id and deactivated_at is null) then
    raise exception 'uploader_inactive' using errcode = '42501';
  end if;

  select * into v_sess from private.upload_sessions
  where token = p_upload_token and uploader_id = p_uploader_id
    and consumed_at is null and expires_at > now()
  for update;
  if v_sess.token is null then raise exception 'invalid_upload_session' using errcode = 'P0001'; end if;

  select * into v_ev from public.events where id = v_sess.event_id;
  if v_ev.id is null or v_ev.status <> 'open'
     or now() < v_ev.opens_at or now() >= v_ev.deadline_at then
    raise exception 'submissions_closed' using errcode = 'P0001';
  end if;
  if not v_ev.allow_judge_entry and exists (
    select 1 from public.event_judges ej
    where ej.event_id = v_ev.id and ej.judge_id = p_uploader_id and ej.removed_at is null
  ) then
    raise exception 'judge_cannot_enter' using errcode = 'P0001';
  end if;
  if p_pdf_size_bytes <= 0 or p_pdf_size_bytes > v_ev.max_pdf_bytes then
    raise exception 'invalid_file_size' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_ev.id::text || ':' || p_uploader_id::text, 0));

  select s.* into v_existing
  from private.submission_owners o
  join public.submissions s on s.id = o.submission_id
  where o.event_id = v_ev.id and o.owner_id = p_uploader_id
  for update;

  if v_existing.id is null then
    v_sub_id := gen_random_uuid();
    v_code := 'U-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    v_canonical_path := v_ev.id::text || '/' || v_sub_id::text || '.pdf';

    insert into public.submissions (
      id, event_id, entry_code, title, synopsis, status, version,
      pdf_path, pdf_sha256, pdf_size_bytes, metadata_stripped_at, word_count_reported
    ) values (
      v_sub_id, v_ev.id, v_code, btrim(p_title), coalesce(btrim(p_synopsis), ''),
      'pending_review', 1, v_canonical_path, p_pdf_sha256, p_pdf_size_bytes,
      now(), p_word_count_reported
    );

    insert into private.submission_owners (submission_id, event_id, owner_id)
    values (v_sub_id, v_ev.id, p_uploader_id);
  else
    if v_existing.status = 'disqualified' then
      raise exception 'submission_disqualified' using errcode = 'P0001';
    end if;

    v_sub_id := v_existing.id;
    v_canonical_path := v_ev.id::text || '/' || v_sub_id::text || '.pdf';

    insert into private.submission_revisions (
      submission_id, version, title, pdf_path, pdf_sha256, pdf_size_bytes
    ) values (
      v_existing.id, v_existing.version, v_existing.title,
      v_existing.pdf_path, v_existing.pdf_sha256, v_existing.pdf_size_bytes
    );

    -- Reset review/approval so replacing an approved PDF requires re-review.
    update public.submissions
    set title = btrim(p_title),
        synopsis = coalesce(btrim(p_synopsis), ''),
        status = 'pending_review',
        version = v_existing.version + 1,
        pdf_path = v_canonical_path,
        pdf_sha256 = p_pdf_sha256,
        pdf_size_bytes = p_pdf_size_bytes,
        metadata_stripped_at = now(),
        word_count_reported = p_word_count_reported,
        reviewed_by = null,
        reviewed_at = null,
        approved_at = null,
        rejected_at = null,
        rejection_reason = null,
        withdrawn_at = null,
        submitted_at = now()
    where id = v_existing.id;
  end if;

  update private.upload_sessions set consumed_at = now() where token = p_upload_token;
  return query select v_sub_id, v_ev.id, v_canonical_path;
end;
$$;

create function public.withdraw_submission(p_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_sub public.submissions;
begin
  if not private.is_submission_owner(p_submission_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.* into v_sub from public.submissions s where s.id = p_submission_id for update;
  select * into v_ev from public.events where id = v_sub.event_id;
  if v_ev.status <> 'open' or now() >= v_ev.deadline_at then
    raise exception 'deadline_passed' using errcode = 'P0001';
  end if;
  if v_sub.status = 'disqualified' then
    raise exception 'submission_disqualified' using errcode = 'P0001';
  end if;

  update public.submissions
  set status = 'withdrawn', withdrawn_at = now(), approved_at = null
  where id = p_submission_id;
end;
$$;

create function public.get_my_submissions()
returns table (
  submission_id uuid,
  event_id uuid,
  entry_code text,
  title text,
  synopsis text,
  status public.submission_status,
  version int,
  rejection_reason text,
  submitted_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.event_id, s.entry_code, s.title, s.synopsis, s.status, s.version, s.rejection_reason, s.submitted_at
  from private.submission_owners o
  join public.submissions s on s.id = o.submission_id
  where o.owner_id = auth.uid() and private.is_active()
  order by s.submitted_at desc;
$$;

create function public.admin_review_submission(
  p_submission_id uuid,
  p_decision public.submission_status,
  p_reason text default null,
  p_word_count_checked int default null,
  p_review_notes text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.submissions;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_sub from public.submissions where id = p_submission_id for update;
  if v_sub.id is null then raise exception 'submission_not_found' using errcode = 'P0002'; end if;
  if private.has_ever_been_judge(v_sub.event_id, auth.uid()) then
    raise exception 'separation_of_duties' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected', 'disqualified') then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  if p_decision = 'approved' then
    if v_sub.pdf_path is null or v_sub.metadata_stripped_at is null then
      raise exception 'pdf_not_sanitized' using errcode = 'P0001';
    end if;
    update public.submissions
    set status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        approved_at = now(),
        rejected_at = null,
        rejection_reason = null,
        word_count_checked = coalesce(p_word_count_checked, word_count_checked),
        review_notes = coalesce(p_review_notes, review_notes)
    where id = p_submission_id;
  elsif p_decision = 'rejected' then
    update public.submissions
    set status = 'rejected',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        approved_at = null,
        rejected_at = now(),
        rejection_reason = p_reason,
        word_count_checked = coalesce(p_word_count_checked, word_count_checked),
        review_notes = coalesce(p_review_notes, review_notes)
    where id = p_submission_id;
  else
    update public.submissions
    set status = 'disqualified',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        approved_at = null,
        disqualified_at = now(),
        disqualification_reason = p_reason,
        review_notes = coalesce(p_review_notes, review_notes)
    where id = p_submission_id;
  end if;

  perform private.write_audit_log('submission_' || p_decision::text, 'submission',
    p_submission_id, v_sub.event_id, p_reason);
end;
$$;

create function public.save_evaluation(
  p_event_id uuid,
  p_submission_id uuid,
  p_comment text,
  p_scores jsonb,
  p_submit boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_eval public.evaluations;
  v_eval_id uuid;
  v_required_count int;
  v_scored_count int;
  v_total int;
begin
  if not private.can_evaluate_submission(p_event_id, p_submission_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_eval from public.evaluations
  where submission_id = p_submission_id and judge_id = auth.uid()
  for update;

  if v_eval.id is not null and v_eval.submitted_at is not null then
    raise exception 'evaluation_already_submitted' using errcode = 'P0001';
  end if;

  if v_eval.id is null then
    insert into public.evaluations (event_id, submission_id, judge_id, comment)
    values (p_event_id, p_submission_id, auth.uid(), coalesce(p_comment, ''))
    returning id into v_eval_id;
  else
    update public.evaluations set comment = coalesce(p_comment, '')
    where id = v_eval.id;
    v_eval_id := v_eval.id;
  end if;

  insert into public.evaluation_scores (event_id, evaluation_id, criterion_id, score)
  select p_event_id, v_eval_id, (x->>'criterion_id')::uuid, (x->>'score')::int
  from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) as x
  on conflict (evaluation_id, criterion_id) do update
    set score = excluded.score;

  if p_submit then
    select count(*) into v_required_count
    from public.evaluation_criteria where event_id = p_event_id;

    select count(*), coalesce(sum(score), 0) into v_scored_count, v_total
    from public.evaluation_scores where evaluation_id = v_eval_id;

    if v_required_count = 0 or v_scored_count < v_required_count then
      raise exception 'incomplete_evaluation: scored % of % criteria', v_scored_count, v_required_count
        using errcode = '22023';
    end if;

    update public.evaluations
    set submitted_at = now(), total_score = v_total
    where id = v_eval_id;

    perform private.write_audit_log('evaluation_submitted', 'submission', p_submission_id, p_event_id, null);
  end if;

  return v_eval_id;
end;
$$;

create function public.cast_vote(p_submission_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_sub public.submissions;
  v_scoring public.event_scoring;
  v_owner_id uuid;
  v_existing_count int;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;

  select s.* into v_sub from public.submissions s where s.id = p_submission_id;
  if v_sub.id is null or v_sub.status <> 'approved' then
    raise exception 'submission_not_eligible' using errcode = 'P0001';
  end if;

  select * into v_ev from public.events where id = v_sub.event_id;
  if v_ev.id is null or v_ev.status not in ('voting', 'judging')
     or v_ev.voting_opens_at is null or v_ev.voting_closes_at is null
     or now() < v_ev.voting_opens_at or now() >= v_ev.voting_closes_at then
    raise exception 'voting_closed' using errcode = 'P0001';
  end if;

  if not private.can_read_submission(p_submission_id) then
    raise exception 'submission_not_visible' using errcode = '42501';
  end if;

  if not v_ev.allow_judge_voting and private.is_assigned_judge(v_ev.id) then
    raise exception 'judge_cannot_vote' using errcode = 'P0001';
  end if;

  -- Fail closed: require owner mapping row to exist.
  select owner_id into v_owner_id
  from private.submission_owners
  where submission_id = p_submission_id and event_id = v_ev.id;
  if v_owner_id is null then
    raise exception 'owner_mapping_missing' using errcode = 'P0001';
  end if;
  if v_owner_id = auth.uid() then
    raise exception 'no_self_voting' using errcode = 'P0001';
  end if;

  select * into v_scoring from public.event_scoring where event_id = v_ev.id;
  if v_scoring.event_id is null then
    raise exception 'scoring_config_missing' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_ev.id::text || ':' || auth.uid()::text, 0));

  select count(*) into v_existing_count
  from public.reader_votes
  where event_id = v_ev.id and voter_id = auth.uid();
  if v_existing_count >= v_scoring.votes_per_member then
    raise exception 'vote_limit_reached' using errcode = 'P0001';
  end if;

  insert into public.reader_votes (event_id, submission_id, voter_id)
  values (v_ev.id, p_submission_id, auth.uid());
end;
$$;

-- =====================================================================
-- D. Results Calculation, Approval, Publication & Special Awards
-- =====================================================================

create function public.admin_calculate_results(p_event_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_scoring public.event_scoring;
  v_missing_evals int;
  v_max_votes int;
  v_count int;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if v_ev.status <> 'results_pending' then
    raise exception 'invalid_status: event must be in results_pending' using errcode = 'P0001';
  end if;
  if v_ev.published_at is not null then
    raise exception 'already_published' using errcode = 'P0001';
  end if;

  select * into v_scoring from public.event_scoring where event_id = p_event_id;

  select count(*) into v_missing_evals
  from public.submissions s
  where s.event_id = p_event_id
    and s.status = 'approved'
    and not exists (
      select 1 from public.evaluations ev
      join public.profiles p on p.id = ev.judge_id
      where ev.submission_id = s.id
        and ev.submitted_at is not null
        and (v_scoring.count_deactivated_judge_evals or p.deactivated_at is null)
    );
  if v_missing_evals > 0 then
    raise exception 'incomplete_judging: % approved submission(s) have zero submitted evaluations', v_missing_evals
      using errcode = 'P0001';
  end if;

  delete from public.event_results where event_id = p_event_id;

  select coalesce(max(vc), 0) into v_max_votes
  from (
    select count(rv.id) filter (
      where rv.id is not null and (v_scoring.count_deactivated_voter_votes or p.deactivated_at is null)
    ) as vc
    from public.submissions s
    left join public.reader_votes rv on rv.submission_id = s.id
    left join public.profiles p on p.id = rv.voter_id
    where s.event_id = p_event_id and s.status = 'approved'
    group by s.id
  ) t;

  with judge_agg as (
    select
      s.id as submission_id,
      count(ev.id)::int as eval_count,
      avg(ev.total_score)::numeric(7,4) as judge_avg
    from public.submissions s
    join public.evaluations ev on ev.submission_id = s.id and ev.submitted_at is not null
    join public.profiles p on p.id = ev.judge_id
    where s.event_id = p_event_id and s.status = 'approved'
      and (v_scoring.count_deactivated_judge_evals or p.deactivated_at is null)
    group by s.id
  ),
  vote_agg as (
    select
      s.id as submission_id,
      count(rv.id) filter (
        where rv.id is not null and (v_scoring.count_deactivated_voter_votes or p.deactivated_at is null)
      )::int as vote_count
    from public.submissions s
    left join public.reader_votes rv on rv.submission_id = s.id
    left join public.profiles p on p.id = rv.voter_id
    where s.event_id = p_event_id and s.status = 'approved'
    group by s.id
  ),
  tie_agg as (
    select
      s.id as submission_id,
      coalesce(
        array_agg(
          (select coalesce(avg(es.score), 0)::numeric(7,4)
           from public.evaluations ev
           join public.evaluation_scores es on es.evaluation_id = ev.id and es.criterion_id = tbr.criterion_id
           join public.profiles p on p.id = ev.judge_id
           where ev.submission_id = s.id and ev.submitted_at is not null
             and (v_scoring.count_deactivated_judge_evals or p.deactivated_at is null))
          order by tbr.priority_order
        ),
        '{}'::numeric[]
      ) as tie_vector
    from public.submissions s
    left join public.event_tie_break_rules tbr on tbr.event_id = s.event_id
    where s.event_id = p_event_id and s.status = 'approved'
    group by s.id
  ),
  scored as (
    select
      ja.submission_id,
      ja.eval_count,
      ja.judge_avg,
      round(ja.judge_avg * v_scoring.judge_weight, 4) as judge_contrib,
      va.vote_count,
      case when v_max_votes > 0
           then round((va.vote_count::numeric / v_max_votes::numeric) * 100, 4)
           else 0::numeric(7,4)
      end as r_score,
      ta.tie_vector
    from judge_agg ja
    join vote_agg va on va.submission_id = ja.submission_id
    join tie_agg ta on ta.submission_id = ja.submission_id
  ),
  finalized as (
    select
      *,
      round(r_score * v_scoring.reader_weight, 4) as reader_contrib,
      round(judge_contrib + round(r_score * v_scoring.reader_weight, 4), 4) as f_score
    from scored
  )
  insert into public.event_results (
    event_id, submission_id, scoring_version,
    judge_eval_count, judge_average, judge_contribution,
    reader_vote_count, reader_score, reader_contribution,
    final_score, rank, calculated_by
  )
  select
    p_event_id, submission_id, v_ev.scoring_version,
    eval_count, judge_avg, judge_contrib,
    vote_count, r_score, reader_contrib,
    f_score,
    case
      when v_scoring.tie_break_mode = 'criteria_priority'
        then rank() over (order by f_score desc, tie_vector desc)::int
      else rank() over (order by f_score desc)::int
    end,
    auth.uid()
  from finalized;

  get diagnostics v_count = row_count;

  update public.events
  set results_approved_at = null, results_approved_by = null
  where id = p_event_id;

  if v_max_votes > 0 and exists (
    select 1 from public.special_awards where event_id = p_event_id and is_peoples_choice = true
  ) then
    delete from public.special_award_winners w
    using public.special_awards a
    where w.award_id = a.id and a.event_id = p_event_id and a.is_peoples_choice = true;

    insert into public.special_award_winners (event_id, award_id, submission_id, explanation, assigned_by)
    select p_event_id, a.id, er.submission_id, 'Highest reader vote count', auth.uid()
    from public.special_awards a
    join public.event_results er on er.event_id = a.event_id and er.reader_vote_count = v_max_votes
    where a.event_id = p_event_id and a.is_peoples_choice = true;
  end if;

  perform private.write_audit_log('results_calculated', 'event', p_event_id, p_event_id, null,
    jsonb_build_object('submissions', v_count, 'max_votes', v_max_votes, 'scoring_version', v_ev.scoring_version));
  return v_count;
end;
$$;

create function public.admin_approve_results(p_event_id uuid, p_reason text default 'approved for publication')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null or v_ev.status <> 'results_pending' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.event_results where event_id = p_event_id) then
    raise exception 'no_calculated_results' using errcode = 'P0001';
  end if;

  update public.events
  set results_approved_at = now(), results_approved_by = auth.uid()
  where id = p_event_id;

  perform private.write_audit_log('results_approved', 'event', p_event_id, p_event_id, p_reason);
end;
$$;

create function public.admin_publish_results(p_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_ev from public.events where id = p_event_id for update;
  if v_ev.id is null or v_ev.status <> 'results_pending' then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if v_ev.results_approved_at is null or v_ev.results_approved_by is null then
    raise exception 'results_not_approved' using errcode = 'P0001';
  end if;
  if v_ev.results_at is null then
    raise exception 'results_at_missing' using errcode = 'P0001';
  end if;

  update public.events
  set status = 'results_published',
      published_at = now(),
      published_by = auth.uid()
  where id = p_event_id;

  perform private.write_audit_log('results_published', 'event', p_event_id, p_event_id, null,
    jsonb_build_object('results_at', v_ev.results_at));
end;
$$;

create function public.admin_upsert_special_award(
  p_event_id uuid,
  p_slug text,
  p_name text,
  p_description text default '',
  p_is_peoples_choice boolean default false,
  p_sort_order int default 0
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.special_awards (event_id, slug, name, description, is_peoples_choice, sort_order)
  values (p_event_id, p_slug, p_name, coalesce(p_description, ''), p_is_peoples_choice, p_sort_order)
  on conflict (event_id, slug) do update
    set name = excluded.name,
        description = excluded.description,
        is_peoples_choice = excluded.is_peoples_choice,
        sort_order = excluded.sort_order
  returning id into v_id;

  perform private.write_audit_log('special_award_upserted', 'special_award', v_id, p_event_id, null);
  return v_id;
end;
$$;

create function public.admin_assign_special_award_winner(
  p_event_id uuid,
  p_award_id uuid,
  p_submission_id uuid,
  p_explanation text default ''
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_is_pc boolean;
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select is_peoples_choice into v_is_pc
  from public.special_awards
  where id = p_award_id and event_id = p_event_id;
  if v_is_pc is null then raise exception 'award_not_found' using errcode = 'P0002'; end if;
  if v_is_pc then
    raise exception 'peoples_choice_automated: calculated automatically from reader votes' using errcode = 'P0001';
  end if;

  insert into public.special_award_winners (event_id, award_id, submission_id, explanation, assigned_by)
  values (p_event_id, p_award_id, p_submission_id, coalesce(p_explanation, ''), auth.uid())
  returning id into v_id;

  perform private.write_audit_log('special_award_winner_assigned', 'special_award_winner', v_id, p_event_id, p_explanation);
  return v_id;
end;
$$;

-- =====================================================================
-- E. Audited Identity Lookups & Post-Reveal Authors / Judge Comments
-- =====================================================================

create function public.admin_lookup_submission_owner(p_submission_id uuid, p_reason text)
returns table (profile_id uuid, username text, avatar_url text)
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.submissions;
  v_owner_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'reason_required: provide at least 10 characters' using errcode = '22023';
  end if;
  select * into v_sub from public.submissions where id = p_submission_id;
  if v_sub.id is null then raise exception 'submission_not_found' using errcode = 'P0002'; end if;
  if private.has_ever_been_judge(v_sub.event_id, auth.uid()) then
    raise exception 'separation_of_duties' using errcode = '42501';
  end if;

  select owner_id into v_owner_id from private.submission_owners where submission_id = p_submission_id;
  if v_owner_id is null then raise exception 'owner_mapping_missing' using errcode = 'P0002'; end if;

  insert into private.identity_lookup_logs (actor_id, lookup_type, target_id, event_id, revealed_profile_id, reason)
  values (auth.uid(), 'submission_owner', p_submission_id, v_sub.event_id, v_owner_id, p_reason);

  perform private.write_audit_log('identity_lookup_submission', 'submission', p_submission_id, v_sub.event_id, p_reason);

  return query
    select p.id, p.username, p.avatar_url from public.profiles p where p.id = v_owner_id;
end;
$$;

create function public.admin_lookup_feedback_owner(p_feedback_id uuid, p_reason text)
returns table (profile_id uuid, username text, avatar_url text)
language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid;
  v_reviewer_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'reason_required: provide at least 10 characters' using errcode = '22023';
  end if;
  select s.event_id, o.reviewer_id into v_event_id, v_reviewer_id
  from public.anonymous_feedback f
  join public.submissions s on s.id = f.submission_id
  join private.anonymous_feedback_owners o on o.feedback_id = f.id
  where f.id = p_feedback_id;
  if v_reviewer_id is null then raise exception 'feedback_not_found' using errcode = 'P0002'; end if;

  insert into private.identity_lookup_logs (actor_id, lookup_type, target_id, event_id, revealed_profile_id, reason)
  values (auth.uid(), 'feedback_owner', p_feedback_id, v_event_id, v_reviewer_id, p_reason);

  perform private.write_audit_log('identity_lookup_feedback', 'anonymous_feedback', p_feedback_id, v_event_id, p_reason);

  return query
    select p.id, p.username, p.avatar_url from public.profiles p where p.id = v_reviewer_id;
end;
$$;

create function public.get_revealed_submission_authors(p_event_id uuid)
returns table (submission_id uuid, author_id uuid, username text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select o.submission_id, p.id, p.username, p.avatar_url
  from private.submission_owners o
  join public.submissions s on s.id = o.submission_id
  join public.profiles p on p.id = o.owner_id
  where o.event_id = p_event_id
    and s.status = 'approved'
    and private.is_event_revealed(p_event_id);
$$;

create function public.get_my_submission_judge_comments(p_submission_id uuid)
returns table (comment text, total_score int)
language sql stable security definer set search_path = '' as $$
  select ev.comment, ev.total_score
  from public.evaluations ev
  join public.submissions s on s.id = ev.submission_id
  where ev.submission_id = p_submission_id
    and ev.submitted_at is not null
    and private.is_submission_owner(p_submission_id)
    and private.is_event_revealed(s.event_id);
$$;

-- =====================================================================
-- F. Stories, Feedback, Hall of Unwritten, Messages & Announcements
-- =====================================================================

create function public.upsert_story_draft(
  p_story_id uuid,
  p_title text,
  p_synopsis text,
  p_content text,
  p_cover_path text default null,
  p_tags text[] default '{}',
  p_word_count int default 0
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_existing public.public_stories;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;

  if p_story_id is null then
    insert into public.public_stories (author_id, title, synopsis, content, cover_path, tags, word_count, status)
    values (auth.uid(), btrim(p_title), coalesce(btrim(p_synopsis), ''), p_content, p_cover_path, coalesce(p_tags, '{}'), greatest(p_word_count, 0), 'draft')
    returning id into v_id;
  else
    select * into v_existing from public.public_stories where id = p_story_id for update;
    if v_existing.id is null or v_existing.author_id <> auth.uid() or v_existing.deleted_at is not null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if v_existing.status not in ('draft', 'rejected') then
      raise exception 'story_not_editable' using errcode = 'P0001';
    end if;
    update public.public_stories
    set title = btrim(p_title),
        synopsis = coalesce(btrim(p_synopsis), ''),
        content = p_content,
        cover_path = p_cover_path,
        tags = coalesce(p_tags, '{}'),
        word_count = greatest(p_word_count, 0),
        status = 'draft',
        rejection_reason = null
    where id = p_story_id
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

create function public.submit_story_for_review(p_story_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.public_stories
  set status = 'pending'
  where id = p_story_id and author_id = auth.uid() and deleted_at is null and status in ('draft', 'rejected');
  if not found then raise exception 'story_not_submittable' using errcode = 'P0001'; end if;
end;
$$;

create function public.admin_moderate_story(
  p_story_id uuid,
  p_decision public.story_status,
  p_reason text default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_decision not in ('published', 'rejected') then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  update public.public_stories
  set status = p_decision,
      rejection_reason = case when p_decision = 'rejected' then p_reason else null end,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      published_at = case when p_decision = 'published' then coalesce(published_at, now()) else null end
  where id = p_story_id and deleted_at is null;
  if not found then raise exception 'story_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('story_' || p_decision::text, 'public_story', p_story_id, null, p_reason);
end;
$$;

create function public.post_public_feedback(
  p_story_id uuid,
  p_submission_id uuid,
  p_body text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  if num_nonnulls(p_story_id, p_submission_id) <> 1 then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  if p_story_id is not null and not exists (
    select 1 from public.public_stories where id = p_story_id and status = 'published' and deleted_at is null
  ) then
    raise exception 'story_not_visible' using errcode = '42501';
  end if;
  if p_submission_id is not null and not private.can_read_submission(p_submission_id) then
    raise exception 'submission_not_visible' using errcode = '42501';
  end if;

  insert into public.public_feedback (reviewer_id, story_id, submission_id, body)
  values (auth.uid(), p_story_id, p_submission_id, btrim(p_body))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.post_anonymous_feedback(p_submission_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_fb_id uuid;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not private.can_read_submission(p_submission_id) then
    raise exception 'submission_not_visible' using errcode = '42501';
  end if;
  select e.* into v_ev
  from public.submissions s join public.events e on e.id = s.event_id
  where s.id = p_submission_id;
  if v_ev.mode <> 'anonymous' then
    raise exception 'wrong_feedback_mode' using errcode = 'P0001';
  end if;
  if not v_ev.allow_author_self_feedback and private.is_submission_owner(p_submission_id) then
    raise exception 'no_self_feedback' using errcode = 'P0001';
  end if;

  insert into public.anonymous_feedback (submission_id, body)
  values (p_submission_id, btrim(p_body))
  returning id into v_fb_id;

  insert into private.anonymous_feedback_owners (feedback_id, reviewer_id)
  values (v_fb_id, auth.uid());

  return v_fb_id;
end;
$$;

create function public.admin_moderate_feedback(
  p_is_anonymous boolean,
  p_feedback_id uuid,
  p_status public.feedback_status,
  p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  if p_is_anonymous then
    update public.anonymous_feedback
    set status = p_status, moderated_by = auth.uid(), moderation_reason = p_reason
    where id = p_feedback_id;
  else
    update public.public_feedback
    set status = p_status, moderated_by = auth.uid(), moderation_reason = p_reason
    where id = p_feedback_id;
  end if;
  if not found then raise exception 'feedback_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('feedback_moderated',
    case when p_is_anonymous then 'anonymous_feedback' else 'public_feedback' end,
    p_feedback_id, null, p_reason, jsonb_build_object('status', p_status));
end;
$$;

create function public.admin_create_hall_entry(
  p_event_id uuid,
  p_submission_id uuid,
  p_tier public.hall_recognition_tier
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.hall_entries (event_id, submission_id, recognition_tier, consent_status)
  values (p_event_id, p_submission_id, p_tier, 'pending')
  returning id into v_id;

  perform private.write_audit_log('hall_entry_created', 'hall_entry', v_id, p_event_id, null);
  return v_id;
end;
$$;

create function public.set_hall_consent(
  p_hall_entry_id uuid,
  p_consent public.hall_consent_status,
  p_display_mode public.hall_display_mode default 'username',
  p_pseudonym text default null,
  p_include_story_file boolean default false
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_he public.hall_entries;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_he from public.hall_entries where id = p_hall_entry_id for update;
  if v_he.id is null or not private.is_submission_owner(v_he.submission_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_consent not in ('granted', 'declined', 'withdrawn') then
    raise exception 'invalid_consent_status' using errcode = '22023';
  end if;

  update public.hall_entries
  set consent_status = p_consent,
      display_mode = p_display_mode,
      pseudonym = case when p_display_mode = 'pseudonym' then btrim(p_pseudonym) else null end,
      include_story_file = case when p_consent = 'granted' then p_include_story_file else false end,
      consent_updated_at = now(),
      withdrawn_at = case when p_consent = 'withdrawn' then now() else withdrawn_at end,
      published_at = case when p_consent <> 'granted' then null else published_at end
  where id = p_hall_entry_id;

  perform private.write_audit_log('hall_consent_' || p_consent::text, 'hall_entry',
    p_hall_entry_id, v_he.event_id, null);
end;
$$;

create function public.admin_publish_hall_entry(p_hall_entry_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_he public.hall_entries;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_he from public.hall_entries where id = p_hall_entry_id for update;
  if v_he.id is null then raise exception 'hall_entry_not_found' using errcode = 'P0002'; end if;
  if v_he.consent_status <> 'granted' then
    raise exception 'author_consent_required' using errcode = 'P0001';
  end if;

  update public.hall_entries
  set published_at = now(), published_by = auth.uid()
  where id = p_hall_entry_id;

  perform private.write_audit_log('hall_entry_published', 'hall_entry', p_hall_entry_id, v_he.event_id, null);
end;
$$;

create function public.create_admin_message(p_subject text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.admin_messages (sender_id, subject, body)
  values (auth.uid(), btrim(p_subject), btrim(p_body))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.reply_admin_message(p_message_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_msg public.admin_messages;
  v_is_admin boolean := private.is_admin();
  v_id uuid;
begin
  if not private.is_active() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_msg from public.admin_messages where id = p_message_id;
  if v_msg.id is null or (v_msg.sender_id <> auth.uid() and not v_is_admin) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_msg.status = 'closed' then
    raise exception 'message_closed' using errcode = 'P0001';
  end if;

  insert into public.admin_message_replies (message_id, author_id, is_admin_reply, body)
  values (p_message_id, auth.uid(), v_is_admin, btrim(p_body))
  returning id into v_id;

  update public.admin_messages set updated_at = now() where id = p_message_id;
  return v_id;
end;
$$;

create function public.admin_update_message_status(
  p_message_id uuid,
  p_status public.admin_message_status
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.admin_messages
  set status = p_status, assigned_admin_id = coalesce(assigned_admin_id, auth.uid())
  where id = p_message_id;
  if not found then raise exception 'message_not_found' using errcode = 'P0002'; end if;
  perform private.write_audit_log('admin_message_status_changed', 'admin_message', p_message_id, null, null,
    jsonb_build_object('status', p_status));
end;
$$;

create function public.admin_upsert_announcement(
  p_id uuid,
  p_title text,
  p_body text,
  p_pinned boolean default false,
  p_publish boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.announcements (author_id, title, body, pinned, published_at)
    values (auth.uid(), btrim(p_title), p_body, p_pinned, case when p_publish then now() else null end)
    returning id into v_id;
  else
    update public.announcements
    set title = btrim(p_title),
        body = p_body,
        pinned = p_pinned,
        published_at = case when p_publish then coalesce(published_at, now()) else null end
    where id = p_id and deleted_at is null
    returning id into v_id;
    if v_id is null then raise exception 'announcement_not_found' using errcode = 'P0002'; end if;
  end if;
  perform private.write_audit_log('announcement_upserted', 'announcement', v_id, null, null,
    jsonb_build_object('published', p_publish));
  return v_id;
end;
$$;
