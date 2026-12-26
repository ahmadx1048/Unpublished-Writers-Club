-- Migration 0016: Allow admins who are also assigned as judges to view the
-- Submission Review Queue and approve/reject/disqualify submissions.
-- Self-evaluation remains blocked in private.can_evaluate_submission(), and
-- other judges' evaluations remain hidden via evaluations_read RLS.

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
          and e.status in ('judging', 'voting', 'results_pending', 'results_published', 'archived')
          and private.is_assigned_judge(e.id)
          and not exists (
            select 1 from private.submission_owners o
            where o.submission_id = s.id and o.owner_id = auth.uid()
          )
        )
        or (
          s.status = 'approved'
          and e.members_can_read_during_voting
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

create or replace function public.admin_review_submission(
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
