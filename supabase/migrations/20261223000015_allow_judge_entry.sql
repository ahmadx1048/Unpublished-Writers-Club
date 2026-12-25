-- Migration 0015: Allow assigned judges to submit entries to events
-- Self-evaluation remains blocked at the database level in
-- private.can_evaluate_submission() and private.can_read_submission().

alter table public.events
  alter column allow_judge_entry set default true;

update public.events
set allow_judge_entry = true
where allow_judge_entry = false;
