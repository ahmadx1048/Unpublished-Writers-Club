-- Migration 0007: Secondary and partial indexes

create index profiles_active_admins_idx on public.profiles(id)
  where role = 'admin' and deactivated_at is null;
create index profiles_role_idx on public.profiles(role, deactivated_at);

create index events_status_results_idx on public.events(status, results_at, published_at);
create index events_mode_idx on public.events(mode);

create index evaluation_criteria_event_sort_idx on public.evaluation_criteria(event_id, sort_order);

create index event_judges_active_judge_idx on public.event_judges(judge_id, event_id)
  where removed_at is null;

create index submissions_event_status_idx on public.submissions(event_id, status, random_sort_key);
create index submissions_event_approved_idx on public.submissions(event_id, id)
  where status = 'approved';

create index submission_owners_owner_event_idx on private.submission_owners(owner_id, event_id);
create index upload_sessions_uploader_idx on private.upload_sessions(uploader_id, expires_at)
  where consumed_at is null;

create index evaluations_event_submission_submitted_idx
  on public.evaluations(event_id, submission_id) where submitted_at is not null;
create index evaluations_judge_event_idx on public.evaluations(judge_id, event_id);
create index evaluation_scores_criterion_idx on public.evaluation_scores(criterion_id);

create index reader_votes_event_submission_idx on public.reader_votes(event_id, submission_id);
create index reader_votes_event_voter_idx on public.reader_votes(event_id, voter_id);

create index event_results_event_rank_idx on public.event_results(event_id, rank);
create index special_award_winners_event_idx on public.special_award_winners(event_id, award_id);

create index public_stories_published_idx on public.public_stories(published_at desc)
  where status = 'published' and deleted_at is null;
create index public_stories_author_idx on public.public_stories(author_id, status)
  where deleted_at is null;

create index public_feedback_story_idx on public.public_feedback(story_id, created_at)
  where story_id is not null and status = 'visible';
create index public_feedback_submission_idx on public.public_feedback(submission_id, created_at)
  where submission_id is not null and status = 'visible';

create index anonymous_feedback_submission_idx on public.anonymous_feedback(submission_id, created_at)
  where status = 'visible';
create index anonymous_feedback_owners_reviewer_idx on private.anonymous_feedback_owners(reviewer_id);

create index hall_entries_public_idx on public.hall_entries(event_id, published_at desc)
  where consent_status = 'granted' and published_at is not null;

create index admin_messages_sender_idx on public.admin_messages(sender_id, created_at desc);
create index admin_messages_status_idx on public.admin_messages(status, created_at desc);
create index admin_message_replies_message_idx on public.admin_message_replies(message_id, created_at);

create index announcements_public_idx on public.announcements(pinned desc, published_at desc)
  where published_at is not null and deleted_at is null;

create index audit_logs_occurred_idx on public.audit_logs(occurred_at desc);
create index audit_logs_event_idx on public.audit_logs(event_id, occurred_at desc) where event_id is not null;
create index audit_logs_actor_idx on public.audit_logs(actor_id, occurred_at desc);
create index audit_logs_target_idx on public.audit_logs(target_type, target_id);
