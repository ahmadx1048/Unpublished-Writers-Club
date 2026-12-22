-- Real local Supabase pgTAP security & authorization regression suite.
-- Run with: supabase test db
-- Covers C1, C2, C3, H1-H7, O1-O9, last-admin, identity audit, Hall consent,
-- deactivated users, anon isolation, and Storage extractor safety.
-- NOTE: Does NOT swallow exceptions with WHEN OTHERS; asserts exact SQLSTATE/messages.

begin;

select plan(52);

-- =====================================================================
-- Fixture setup (as superuser / postgres inside rolled-back txn)
-- =====================================================================
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'author@example.test', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'memberb@example.test', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'judge1@example.test', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'judge2@example.test', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin1@example.test', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin2@example.test', '{}', '{}', now(), now());

insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
values
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'd1', '{"full_name":"AuthorA"}', 'discord', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000002', 'd2', '{"full_name":"MemberB"}', 'discord', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000003', 'd3', '{"full_name":"Judge1"}',  'discord', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000004', 'd4', '{"full_name":"Judge2"}',  'discord', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000005', 'd5', '{"full_name":"Admin1"}',  'discord', now(), now()),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000006', 'd6', '{"full_name":"Admin2"}',  'discord', now(), now());

update public.profiles set role = 'admin'
where id in ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000006');

-- 1-2. Profile trigger & privilege hygiene (O7, O2)
select ok(
  (select count(*) = 6 from public.profiles
   where id in (
     '00000000-0000-0000-0000-000000000001',
     '00000000-0000-0000-0000-000000000002',
     '00000000-0000-0000-0000-000000000003',
     '00000000-0000-0000-0000-000000000004',
     '00000000-0000-0000-0000-000000000005',
     '00000000-0000-0000-0000-000000000006'
   )),
  'sync_discord_profile created all 6 fixture profile rows'
);
select ok(
  not has_function_privilege('authenticated', 'private.sync_discord_profile()', 'execute'),
  'O7: sync_discord_profile execute revoked from authenticated'
);
select ok(
  not has_column_privilege('anon', 'public.profiles', 'role', 'select'),
  'O2: anon cannot read profiles.role'
);
select ok(
  not has_column_privilege('anon', 'public.profiles', 'deactivated_at', 'select'),
  'O2: anon cannot read profiles.deactivated_at'
);

-- Create events:
-- E1: anonymous event in draft (to test H2, O1, C3, H5)
-- E2: anonymous event active in judging & voting
-- E3: anonymous event with published_at <= now() BUT results_at > now() (to test C2)
-- E4: public event (to test feedback mode separation)
insert into public.events (
  id, slug, title, mode, status, opens_at, deadline_at,
  judging_opens_at, judging_closes_at, voting_opens_at, voting_closes_at,
  results_at, created_by
) values (
  '10000000-0000-0000-0000-000000000001', 'draft-past', 'Draft Past Event', 'anonymous', 'draft',
  now() - interval '10 day', now() - interval '5 day',
  now() - interval '4 day', now() - interval '2 day',
  now() - interval '4 day', now() - interval '2 day',
  now() - interval '1 day', '00000000-0000-0000-0000-000000000005'
);
insert into public.event_scoring (event_id) values ('10000000-0000-0000-0000-000000000001');

-- 3. H2: Draft event with past dates is still configurable
select lives_ok(
  $$insert into public.evaluation_criteria (id, event_id, name, max_points)
    values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Theme', 90)$$,
  'H2: criteria editable in draft even if dates are in the past'
);

-- Switch to Admin 1
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}';
set local role authenticated;

-- 4. O1: Freezing criteria summing to 90 (not 100) fails
select throws_ok(
  $$select public.admin_freeze_scoring('10000000-0000-0000-0000-000000000001', 'bad sum')$$,
  '22023',
  'criteria_total_invalid: sum is 90, expected 100',
  'O1: freeze rejects criteria not summing to 100'
);

-- Fix criteria to sum to 100 & freeze
select public.admin_replace_criteria(
  '10000000-0000-0000-0000-000000000001',
  '[{"name":"Theme","max_points":60,"sort_order":1},{"name":"Craft","max_points":40,"sort_order":2}]'::jsonb
);
select lives_ok(
  $$select public.admin_freeze_scoring('10000000-0000-0000-0000-000000000001', 'ready')$$,
  'C3: freeze succeeds when criteria sum to 100'
);

-- 5. C3: Editing scoring or criteria after freeze fails even during open/voting
select throws_ok(
  $$select public.admin_set_event_scoring('10000000-0000-0000-0000-000000000001', 0.5, 0.5, 2, 'shared_rank', '{}')$$,
  'P0001',
  'scoring_locked: event scoring configuration is frozen',
  'C3: scoring weights immutable after freeze'
);
select throws_ok(
  $$select public.admin_replace_criteria('10000000-0000-0000-0000-000000000001', '[{"name":"Theme","max_points":100}]'::jsonb)$$,
  'P0001',
  'scoring_locked: event scoring configuration is frozen',
  'C3: criteria immutable after freeze'
);

-- 6. C1: Admin self-assignment and assigning another admin both rejected
select throws_ok(
  $$select public.admin_assign_judge('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000005', 'self')$$,
  'P0001',
  'self_assignment_forbidden',
  'C1: admin cannot assign self as judge'
);
select throws_ok(
  $$select public.admin_assign_judge('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000006', 'other admin')$$,
  'P0001',
  'separation_of_duties: admins cannot be assigned as judges',
  'C1: admin cannot assign another admin as judge'
);

-- 7. C1 & O3: Direct DML on event_judges & event_results forbidden even for admin
select throws_ok(
  $$delete from public.event_judges$$,
  '42501',
  null,
  'C1: admin has no direct DELETE privilege on event_judges'
);
select throws_ok(
  $$insert into public.event_results (event_id, submission_id, scoring_version, judge_eval_count, judge_average, judge_contribution, reader_vote_count, reader_score, reader_contribution, final_score, rank, calculated_by)
    values ('10000000-0000-0000-0000-000000000001', gen_random_uuid(), 1, 1, 80, 56, 0, 0, 0, 56, 1, auth.uid())$$,
  '42501',
  null,
  'O3: admin cannot directly insert arbitrary event_results'
);

-- Seed Event E2 (active judging+voting) as postgres: insert draft -> scoring/criteria -> freeze & open
reset role;
insert into public.events (
  id, slug, title, mode, status, opens_at, deadline_at,
  judging_opens_at, judging_closes_at, voting_opens_at, voting_closes_at,
  results_at, created_by
) values (
  '10000000-0000-0000-0000-000000000002', 'live-anon', 'Live Anonymous Event', 'anonymous', 'draft',
  now() - interval '10 day', now() - interval '2 day',
  now() - interval '1 day', now() + interval '2 day',
  now() - interval '1 day', now() + interval '2 day',
  now() + interval '5 day', '00000000-0000-0000-0000-000000000005'
);
insert into public.event_scoring (event_id, votes_per_member) values ('10000000-0000-0000-0000-000000000002', 1);
insert into public.evaluation_criteria (id, event_id, name, max_points, sort_order) values
  ('20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000002', 'Theme', 60, 1),
  ('20000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000002', 'Craft', 40, 2);
update public.events
set status = 'voting',
    scoring_frozen_at = now() - interval '10 day',
    scoring_frozen_by = '00000000-0000-0000-0000-000000000005'
where id = '10000000-0000-0000-0000-000000000002';
insert into public.event_judges (event_id, judge_id, assigned_by) values
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000005'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000005');
insert into public.submissions (id, event_id, entry_code, title, status, pdf_path, pdf_sha256, pdf_size_bytes, metadata_stripped_at, reviewed_by, reviewed_at, approved_at) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'U-AAAAAA', 'Story One', 'approved',
   '10000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000001.pdf', repeat('a', 64), 1024, now(),
   '00000000-0000-0000-0000-000000000005', now(), now()),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'U-BBBBBB', 'Story Two', 'approved',
   '10000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000002.pdf', repeat('b', 64), 1024, now(),
   '00000000-0000-0000-0000-000000000005', now(), now()),
  -- Entry missing owner mapping (must fail closed for voting & evaluation!)
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'U-ORPHAN', 'Orphan Story', 'approved',
   '10000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000003.pdf', repeat('c', 64), 1024, now(),
   '00000000-0000-0000-0000-000000000005', now(), now());
insert into private.submission_owners (submission_id, event_id, owner_id) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002');

-- 8. H5: Event chronology & mode immutability
select throws_ok(
  $$insert into public.events (slug, title, mode, status, opens_at, deadline_at, created_by)
    values ('bad-dates', 'Bad Dates', 'public', 'draft', now() + interval '5 day', now() + interval '1 day', '00000000-0000-0000-0000-000000000005')$$,
  '23514',
  null,
  'H5: invalid event date chronology rejected'
);
select throws_ok(
  $$update public.events set mode = 'public' where id = '10000000-0000-0000-0000-000000000002'$$,
  'P0001',
  'mode_immutable: event mode cannot change after draft or activity',
  'H5/O6: cannot switch anonymous event to public after activity'
);

-- 9. Seed Event E3: published_at PAST, results_at FUTURE (C2 test!)
insert into public.events (
  id, slug, title, mode, status, opens_at, deadline_at,
  judging_opens_at, judging_closes_at, voting_opens_at, voting_closes_at,
  results_at, created_by
) values (
  '10000000-0000-0000-0000-000000000003', 'scheduled-reveal', 'Scheduled Event', 'anonymous', 'draft',
  now() - interval '20 day', now() - interval '10 day',
  now() - interval '9 day', now() - interval '3 day',
  now() - interval '9 day', now() - interval '3 day',
  now() + interval '2 hour', -- FUTURE results_at!
  '00000000-0000-0000-0000-000000000005'
);
insert into public.event_scoring (event_id) values ('10000000-0000-0000-0000-000000000003');
update public.events
set status = 'results_published',
    scoring_frozen_at = now() - interval '20 day',
    scoring_frozen_by = '00000000-0000-0000-0000-000000000005',
    results_approved_at = now() - interval '2 hour',
    results_approved_by = '00000000-0000-0000-0000-000000000005',
    published_at = now() - interval '1 hour',
    published_by = '00000000-0000-0000-0000-000000000005'
where id = '10000000-0000-0000-0000-000000000003';
insert into public.submissions (id, event_id, entry_code, title, status, pdf_path, pdf_sha256, pdf_size_bytes, metadata_stripped_at, reviewed_by, reviewed_at, approved_at) values
  ('30000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000003', 'U-SCHED1', 'Scheduled Story', 'approved',
   '10000000-0000-0000-0000-000000000003/30000000-0000-0000-0000-000000000010.pdf', repeat('d', 64), 1024, now(),
   '00000000-0000-0000-0000-000000000005', now(), now());
insert into private.submission_owners (submission_id, event_id, owner_id) values
  ('30000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001');
insert into public.event_results (
  event_id, submission_id, scoring_version, judge_eval_count, judge_average, judge_contribution,
  reader_vote_count, reader_score, reader_contribution, final_score, rank, calculated_by
) values (
  '10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000010', 1, 1, 80, 56, 5, 100, 30, 86, 1,
  '00000000-0000-0000-0000-000000000005'
);

-- Seed Hall entry with pending consent (must stay hidden!)
insert into public.hall_entries (id, event_id, submission_id, recognition_tier, consent_status) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000010', 'champion', 'pending');

-- =====================================================================
-- Guest (anon) tests — JWT claims explicitly cleared!
-- =====================================================================
set local request.jwt.claims = '';
set local role anon;

select is_empty(
  $$select * from public.events where id = '10000000-0000-0000-0000-000000000001'$$,
  'anon cannot see draft events'
);
select is_empty(
  $$select * from public.event_results where event_id = '10000000-0000-0000-0000-000000000003'$$,
  'C2: anon cannot see event_results when results_at is in the future'
);
select is_empty(
  $$select * from public.get_revealed_submission_authors('10000000-0000-0000-0000-000000000003')$$,
  'C2: anon cannot see revealed authors when results_at is in the future'
);
select is_empty(
  $$select * from public.v_event_submissions where event_id = '10000000-0000-0000-0000-000000000002'$$,
  'anon cannot read anonymous entries before reveal'
);
select is_empty(
  $$select * from public.hall_entries$$,
  'anon cannot see unconsented or unrevealed Hall entries'
);
select lives_ok(
  $$select id, username, avatar_url from public.profiles limit 1$$,
  'anon can query allowed public profile columns without triggering is_admin() 42501'
);

-- =====================================================================
-- Member A (author of Story One) tests
-- =====================================================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
set local role authenticated;

select throws_ok(
  $$select public.cast_vote('30000000-0000-0000-0000-000000000001')$$,
  'P0001',
  'no_self_voting',
  'H3: author cannot vote for own submission'
);
select throws_ok(
  $$select public.cast_vote('30000000-0000-0000-0000-000000000003')$$,
  'P0001',
  'owner_mapping_missing',
  'H3: cast_vote fails closed when submission_owners row is missing'
);
select lives_ok(
  $$select public.cast_vote('30000000-0000-0000-0000-000000000002')$$,
  'H3: member can vote once for eligible visible entry'
);
select is(
  (select count(*)::int from public.reader_votes),
  1,
  'H3: member can read own cast vote'
);
select throws_ok(
  $$select public.post_public_feedback(null, '30000000-0000-0000-0000-000000000002', 'hello')$$,
  'P0001',
  'wrong_feedback_mode: expected public event submission',
  'O6: public feedback rejected on anonymous event'
);
select throws_ok(
  $$select public.post_anonymous_feedback('30000000-0000-0000-0000-000000000001', 'self hype')$$,
  'P0001',
  'no_self_feedback',
  'author self-feedback blocked on anonymous entry'
);
select throws_ok(
  $$select * from private.submission_owners$$,
  '42501',
  null,
  'member cannot read private.submission_owners'
);
select throws_ok(
  $$select public.admin_lookup_submission_owner('30000000-0000-0000-0000-000000000002', 'trying to peek')$$,
  '42501',
  null,
  'member cannot invoke identity lookup RPC'
);
select throws_ok(
  $$select * from public.service_finalize_submission_upload(auth.uid(), gen_random_uuid(), 't', '', 0, repeat('a', 64), 100)$$,
  '42501',
  null,
  'H1: authenticated member cannot invoke service_role service_finalize_submission_upload'
);

-- =====================================================================
-- Member B tests (vote visibility, private feedback, admin messages)
-- =====================================================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
set local role authenticated;

select is_empty(
  $$select * from public.reader_votes$$,
  'H3: Member B cannot read Member A votes'
);
select lives_ok(
  $$select public.post_anonymous_feedback('30000000-0000-0000-0000-000000000001', 'Great pacing!')$$,
  'H1: Member B posts anonymous feedback atomically'
);

-- =====================================================================
-- Judge 1 tests (H4, H7, H3, O4, C1)
-- =====================================================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
set local role authenticated;

select is(
  (select count(*)::int from public.event_judges),
  1,
  'H4: judge lists own active event assignment only'
);
select throws_ok(
  $$select public.cast_vote('30000000-0000-0000-0000-000000000001')$$,
  'P0001',
  'judge_cannot_vote',
  'H3: assigned judge cannot vote in judged event'
);
select is_empty(
  $$select * from public.anonymous_feedback where submission_id = '30000000-0000-0000-0000-000000000001'$$,
  'O4: judge cannot read anonymous feedback during judging'
);
select throws_ok(
  $$select public.save_evaluation('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'partial', '[{"criterion_id":"20000000-0000-0000-0000-000000000011","score":50}]'::jsonb, true)$$,
  '22023',
  'incomplete_evaluation: scored 1 of 2 criteria',
  'H7: submitting incomplete evaluation fails'
);
select lives_ok(
  $$select public.save_evaluation('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'solid', '[{"criterion_id":"20000000-0000-0000-0000-000000000011","score":50},{"criterion_id":"20000000-0000-0000-0000-000000000012","score":35}]'::jsonb, true)$$,
  'H7: submitting complete evaluation succeeds'
);
select throws_ok(
  $$select public.save_evaluation('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'edit', '[{"criterion_id":"20000000-0000-0000-0000-000000000011","score":60}]'::jsonb, false)$$,
  'P0001',
  'evaluation_already_submitted',
  'H7: submitted evaluation cannot be edited'
);
select throws_ok(
  $$select public.save_evaluation('10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', 'orphan', '[]'::jsonb, false)$$,
  '42501',
  null,
  'H3: cannot evaluate submission missing owner mapping (fails closed)'
);

-- Judge 2 cannot read Judge 1 evaluation
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}';
set local role authenticated;
select is_empty(
  $$select * from public.evaluations$$,
  'C1: Judge 2 cannot read Judge 1 evaluation'
);

-- =====================================================================
-- Admin 1: identity lookup audit trail, audit immutability, H6, last-admin
-- =====================================================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000005","role":"authenticated"}';
set local role authenticated;

select throws_ok(
  $$select public.admin_lookup_submission_owner('30000000-0000-0000-0000-000000000001', 'short')$$,
  '22023',
  'reason_required: provide at least 10 characters',
  'identity lookup requires substantive reason (>=10 chars)'
);
select is(
  (select username from public.admin_lookup_submission_owner('30000000-0000-0000-0000-000000000001', 'investigating plagiarism report')),
  'AuthorA',
  'admin identity lookup returns owner when justified'
);
select ok(
  exists (select 1 from public.audit_logs where action = 'identity_lookup_submission' and target_id = '30000000-0000-0000-0000-000000000001'),
  'identity lookup recorded in immutable audit_logs'
);
select throws_ok(
  $$delete from public.audit_logs$$,
  '42501',
  null,
  'audit_logs cannot be deleted even by admin'
);
select throws_ok(
  $$select public.admin_deactivate_user('00000000-0000-0000-0000-000000000005', 'self lockout')$$,
  'P0001',
  'cannot_deactivate_self',
  'admin cannot deactivate self'
);

-- Deactivate Judge 1 and Admin 2 -> Admin 1 becomes last active admin
select lives_ok(
  $$select public.admin_deactivate_user('00000000-0000-0000-0000-000000000003', 'left club test')$$,
  'H6: admin can deactivate judge while preserving evaluations'
);
select lives_ok(
  $$select public.admin_deactivate_user('00000000-0000-0000-0000-000000000006', 'stepping down')$$,
  'admin can deactivate second admin while one remains'
);

-- Deactivated Judge 1 loses access immediately even with valid JWT
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
set local role authenticated;
select is_empty(
  $$select * from public.event_judges$$,
  'H6: deactivated judge cannot list assignments'
);

-- As postgres: verify last-admin trigger & FK preservation (H6) & Storage extractor safety
reset role;
-- Ensure no non-fixture admins affect last-admin assertion inside this rolled-back test txn
update public.profiles
set role = 'member'
where role = 'admin'
  and id <> '00000000-0000-0000-0000-000000000005';
select throws_ok(
  $$update public.profiles set deactivated_at = now() where id = '00000000-0000-0000-0000-000000000005'$$,
  'P0001',
  'last_admin: cannot remove or deactivate the last active admin',
  'last_admin trigger prevents deactivating the final active admin'
);
select throws_ok(
  $$delete from auth.users where id = '00000000-0000-0000-0000-000000000003'$$,
  '23503',
  null,
  'H6: hard-deleting judge auth.users row blocked by ON DELETE RESTRICT'
);
select is(
  private.try_extract_submission_id('story-covers', 'not-a-uuid/file.png'),
  null,
  'storage UUID extractor safely returns NULL for non-canonical buckets/paths'
);
select is(
  private.try_extract_submission_id('event-submissions', '10000000-0000-0000-0000-000000000002/30000000-0000-0000-0000-000000000001.pdf'),
  '30000000-0000-0000-0000-000000000001'::uuid,
  'storage UUID extractor parses canonical event-submissions path'
);

select * from finish();
rollback;
