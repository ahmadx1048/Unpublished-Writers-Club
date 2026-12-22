-- Migration 0010: Views (security_invoker), RLS policies (anon/authenticated split), and explicit grants

create view public.v_event_submissions
with (security_invoker = true) as
select
  s.id,
  s.event_id,
  s.entry_code,
  s.random_sort_key,
  s.title,
  s.synopsis,
  s.status,
  s.cover_path,
  s.word_count_checked
from public.submissions s;

create view public.v_public_profiles
with (security_invoker = true) as
select id, username, avatar_url
from public.profiles
where deactivated_at is null;

-- 1. Enable RLS on ALL tables in public and private.
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','events','event_scoring','evaluation_criteria','event_tie_break_rules',
    'scoring_change_history','event_judges','submissions','evaluations','evaluation_scores',
    'reader_votes','event_results','special_awards','special_award_winners',
    'public_stories','public_feedback','anonymous_feedback','hall_entries',
    'admin_messages','admin_message_replies','announcements','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  foreach t in array array[
    'discord_accounts','submission_owners','submission_revisions',
    'upload_sessions','anonymous_feedback_owners','identity_lookup_logs'
  ] loop
    execute format('alter table private.%I enable row level security', t);
  end loop;
end $$;

-- 2. Default-deny: revoke all privileges from public/anon/authenticated.
revoke all on all tables in schema public, private from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- 3. Policies split cleanly into TO anon vs TO authenticated so anon never triggers
--    authenticated-only helper functions like private.is_admin().

-- profiles ([DECISION #17]: anon sees id, username, avatar_url for active profiles only)
grant select (id, username, avatar_url) on public.profiles to anon, authenticated;
grant select on public.v_public_profiles to anon, authenticated;
create policy profiles_read_anon on public.profiles for select to anon
  using (deactivated_at is null);
create policy profiles_read_auth on public.profiles for select to authenticated
  using (deactivated_at is null or private.is_admin() or id = auth.uid());

-- events (drafts hidden from non-admins)
grant select on public.events to anon, authenticated;
create policy events_read_anon on public.events for select to anon
  using (status <> 'draft');
create policy events_read_auth on public.events for select to authenticated
  using (status <> 'draft' or private.is_admin());

-- event_scoring, evaluation_criteria, event_tie_break_rules
grant select on public.event_scoring, public.evaluation_criteria, public.event_tie_break_rules
  to anon, authenticated;
create policy event_scoring_read on public.event_scoring for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy evaluation_criteria_read on public.evaluation_criteria for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy tie_break_rules_read on public.event_tie_break_rules for select
  using (exists (select 1 from public.events e where e.id = event_id));

-- scoring_change_history (admin only)
grant select on public.scoring_change_history to authenticated;
create policy scoring_history_admin_read on public.scoring_change_history for select to authenticated
  using (private.is_admin());

-- event_judges (judge reads own active assignment; admin reads all — fixes H4)
grant select on public.event_judges to authenticated;
create policy event_judges_read on public.event_judges for select to authenticated
  using (private.is_admin() or (judge_id = auth.uid() and removed_at is null and private.is_active()));

-- submissions (column-restricted read; delegates to canonical SECURITY DEFINER predicate)
grant select (id, event_id, entry_code, random_sort_key, title, synopsis, status, cover_path, word_count_checked)
  on public.submissions to anon, authenticated;
grant select on public.v_event_submissions to anon, authenticated;
create policy submissions_read on public.submissions for select
  using (private.can_read_submission(id));

-- evaluations & evaluation_scores (judge reads own; non-judge admin reads all — fixes C1)
grant select on public.evaluations, public.evaluation_scores to authenticated;
create policy evaluations_read on public.evaluations for select to authenticated
  using (
    (judge_id = auth.uid() and private.is_assigned_judge(event_id))
    or (private.is_admin() and not private.has_ever_been_judge(event_id, auth.uid()))
  );
create policy evaluation_scores_read on public.evaluation_scores for select to authenticated
  using (exists (select 1 from public.evaluations ev where ev.id = evaluation_id));

-- reader_votes (caller reads own votes only — fixes H3)
grant select on public.reader_votes to authenticated;
create policy reader_votes_read_own on public.reader_votes for select to authenticated
  using (voter_id = auth.uid() and private.is_active());

-- event_results (public ONLY after canonical is_event_revealed — fixes C2)
grant select on public.event_results to anon, authenticated;
create policy event_results_read_anon on public.event_results for select to anon
  using (private.is_event_revealed(event_id));
create policy event_results_read_auth on public.event_results for select to authenticated
  using (private.is_event_revealed(event_id) or private.is_admin());

-- special_awards & winners
grant select on public.special_awards, public.special_award_winners to anon, authenticated;
create policy special_awards_read on public.special_awards for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy special_award_winners_read_anon on public.special_award_winners for select to anon
  using (private.is_event_revealed(event_id));
create policy special_award_winners_read_auth on public.special_award_winners for select to authenticated
  using (private.is_event_revealed(event_id) or private.is_admin());

-- public_stories
grant select on public.public_stories to anon, authenticated;
create policy public_stories_read_anon on public.public_stories for select to anon
  using (status = 'published' and deleted_at is null);
create policy public_stories_read_auth on public.public_stories for select to authenticated
  using (
    (status = 'published' and deleted_at is null)
    or (author_id = auth.uid() and deleted_at is null and private.is_active())
    or private.is_admin()
  );

-- public_feedback (explicit published/visible check)
grant select on public.public_feedback to anon, authenticated;
create policy public_feedback_read_anon on public.public_feedback for select to anon
  using (
    status = 'visible' and (
      (story_id is not null and exists (
        select 1 from public.public_stories ps
        where ps.id = story_id and ps.status = 'published' and ps.deleted_at is null
      ))
      or (submission_id is not null and private.can_read_submission(submission_id))
    )
  );
create policy public_feedback_read_auth on public.public_feedback for select to authenticated
  using (
    private.is_admin()
    or (
      status = 'visible' and (
        (story_id is not null and exists (
          select 1 from public.public_stories ps
          where ps.id = story_id and ps.status = 'published' and ps.deleted_at is null
        ))
        or (submission_id is not null and private.can_read_submission(submission_id))
      )
    )
  );

-- anonymous_feedback ([DECISION #9]: hidden from judges/admins during judging unless event flag enabled)
grant select on public.anonymous_feedback to anon, authenticated;
create policy anonymous_feedback_read_anon on public.anonymous_feedback for select to anon
  using (
    status = 'visible'
    and exists (
      select 1
      from public.submissions s
      join public.events e on e.id = s.event_id
      where s.id = anonymous_feedback.submission_id
        and private.is_event_revealed(e.id)
    )
  );
create policy anonymous_feedback_read_auth on public.anonymous_feedback for select to authenticated
  using (
    exists (
      select 1
      from public.submissions s
      join public.events e on e.id = s.event_id
      where s.id = anonymous_feedback.submission_id
        and (
          (private.is_admin() and (e.anon_feedback_visible_during_judging or e.status not in ('judging', 'voting')))
          or (
            anonymous_feedback.status = 'visible'
            and private.can_read_submission(s.id)
            and (
              not private.is_assigned_judge(e.id)
              or e.anon_feedback_visible_during_judging
              or private.is_event_revealed(e.id)
            )
          )
        )
    )
  );

-- hall_entries (public ONLY with explicit consent + revealed event)
grant select on public.hall_entries to anon, authenticated;
create policy hall_entries_read_anon on public.hall_entries for select to anon
  using (
    consent_status = 'granted'
    and published_at is not null
    and published_at <= now()
    and private.is_event_revealed(event_id)
  );
create policy hall_entries_read_auth on public.hall_entries for select to authenticated
  using (
    (consent_status = 'granted' and published_at is not null and published_at <= now() and private.is_event_revealed(event_id))
    or private.is_submission_owner(submission_id)
    or private.is_admin()
  );

-- admin_messages & replies (strictly sender or active admin)
grant select on public.admin_messages, public.admin_message_replies to authenticated;
create policy admin_messages_read on public.admin_messages for select to authenticated
  using ((sender_id = auth.uid() and private.is_active()) or private.is_admin());
create policy admin_message_replies_read on public.admin_message_replies for select to authenticated
  using (exists (select 1 from public.admin_messages m where m.id = message_id));

-- announcements
grant select on public.announcements to anon, authenticated;
create policy announcements_read_anon on public.announcements for select to anon
  using (published_at is not null and published_at <= now() and deleted_at is null);
create policy announcements_read_auth on public.announcements for select to authenticated
  using ((published_at is not null and published_at <= now() and deleted_at is null) or private.is_admin());

-- audit_logs (admin read-only; append strictly via private.write_audit_log)
grant select on public.audit_logs to authenticated;
create policy audit_logs_admin_read on public.audit_logs for select to authenticated
  using (private.is_admin());

-- 4. Explicit RPC execution grants
grant execute on function public.get_revealed_submission_authors(uuid) to anon, authenticated;

grant execute on function
  public.get_my_profile(),
  public.admin_set_user_role(uuid, public.user_role, text),
  public.admin_deactivate_user(uuid, text),
  public.admin_reactivate_user(uuid, text),
  public.admin_anonymize_user(uuid, text),
  public.admin_create_event(text, text, public.event_mode, text, text, text, text),
  public.admin_update_event(uuid, text, text, text, text, int, int, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text),
  public.admin_extend_event_deadline(uuid, timestamptz, text),
  public.admin_set_event_scoring(uuid, numeric, numeric, int, public.tie_break_mode, uuid[]),
  public.admin_replace_criteria(uuid, jsonb),
  public.admin_freeze_scoring(uuid, text),
  public.admin_transition_event_status(uuid, public.event_status, text),
  public.admin_assign_judge(uuid, uuid, text),
  public.admin_remove_judge(uuid, uuid, text),
  public.judge_list_assignments(),
  public.create_submission_upload_session(uuid, bigint),
  public.withdraw_submission(uuid),
  public.get_my_submissions(),
  public.admin_review_submission(uuid, public.submission_status, text, int, text),
  public.save_evaluation(uuid, uuid, text, jsonb, boolean),
  public.cast_vote(uuid),
  public.admin_calculate_results(uuid),
  public.admin_approve_results(uuid, text),
  public.admin_publish_results(uuid),
  public.admin_upsert_special_award(uuid, text, text, text, boolean, int),
  public.admin_assign_special_award_winner(uuid, uuid, uuid, text),
  public.admin_lookup_submission_owner(uuid, text),
  public.admin_lookup_feedback_owner(uuid, text),
  public.get_my_submission_judge_comments(uuid),
  public.upsert_story_draft(uuid, text, text, text, text, text[], int),
  public.submit_story_for_review(uuid),
  public.admin_moderate_story(uuid, public.story_status, text),
  public.post_public_feedback(uuid, uuid, text),
  public.post_anonymous_feedback(uuid, text),
  public.admin_moderate_feedback(boolean, uuid, public.feedback_status, text),
  public.admin_create_hall_entry(uuid, uuid, public.hall_recognition_tier),
  public.set_hall_consent(uuid, public.hall_consent_status, public.hall_display_mode, text, boolean),
  public.admin_publish_hall_entry(uuid),
  public.create_admin_message(text, text),
  public.reply_admin_message(uuid, text),
  public.admin_update_message_status(uuid, public.admin_message_status),
  public.admin_upsert_announcement(uuid, text, text, boolean, boolean)
to authenticated;

-- Service-role-only finalizer for sanitized PDF uploads (revoke default PUBLIC execute).
revoke all on function public.service_finalize_submission_upload(uuid, uuid, text, text, int, text, bigint)
  from public, anon, authenticated;
grant execute on function public.service_finalize_submission_upload(uuid, uuid, text, text, int, text, bigint)
  to service_role;
