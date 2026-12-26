-- Migration 0018: Switch reader_votes from single binary vote to
-- per-story 0.0-10.0 decimal rating, and clear existing member votes.

delete from public.reader_votes;

alter table public.reader_votes
  add column if not exists rating numeric(4,2) not null default 0
  check (rating >= 0 and rating <= 10);

alter table public.reader_votes
  alter column rating drop default;

create or replace function public.rate_submission(
  p_submission_id uuid,
  p_rating numeric
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_sub public.submissions;
  v_owner_id uuid;
  v_rounded numeric(4,2);
begin
  if not private.is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_rating is null or p_rating < 0 or p_rating > 10 then
    raise exception 'invalid_rating: must be between 0 and 10' using errcode = '22023';
  end if;
  v_rounded := round(p_rating, 2);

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

  select owner_id into v_owner_id
  from private.submission_owners
  where submission_id = p_submission_id and event_id = v_ev.id;
  if v_owner_id is null then
    raise exception 'owner_mapping_missing' using errcode = 'P0001';
  end if;
  if v_owner_id = auth.uid() then
    raise exception 'no_self_voting' using errcode = 'P0001';
  end if;

  insert into public.reader_votes (event_id, submission_id, voter_id, rating)
  values (v_ev.id, p_submission_id, auth.uid(), v_rounded)
  on conflict (voter_id, submission_id) do update
    set rating = excluded.rating,
        created_at = now();
end;
$$;

revoke all on function public.rate_submission(uuid, numeric) from public, anon, authenticated;
grant execute on function public.rate_submission(uuid, numeric) to authenticated;

create or replace function public.admin_calculate_results(p_event_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_ev public.events;
  v_scoring public.event_scoring;
  v_missing_evals int;
  v_max_reader_score numeric(7,4);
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
      )::int as vote_count,
      coalesce(
        round(
          avg(rv.rating) filter (
            where rv.id is not null and (v_scoring.count_deactivated_voter_votes or p.deactivated_at is null)
          ) * 10,
          4
        ),
        0::numeric(7,4)
      ) as r_score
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
      va.r_score,
      round(va.r_score * v_scoring.reader_weight, 4) as reader_contrib,
      round(round(ja.judge_avg * v_scoring.judge_weight, 4) + round(va.r_score * v_scoring.reader_weight, 4), 4) as f_score,
      ta.tie_vector
    from judge_agg ja
    join vote_agg va on va.submission_id = ja.submission_id
    join tie_agg ta on ta.submission_id = ja.submission_id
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
  from scored;

  get diagnostics v_count = row_count;

  update public.events
  set results_approved_at = null, results_approved_by = null
  where id = p_event_id;

  select coalesce(max(reader_score), 0) into v_max_reader_score
  from public.event_results
  where event_id = p_event_id and reader_vote_count > 0;

  if v_max_reader_score > 0 and exists (
    select 1 from public.special_awards where event_id = p_event_id and is_peoples_choice = true
  ) then
    delete from public.special_award_winners w
    using public.special_awards a
    where w.award_id = a.id and a.event_id = p_event_id and a.is_peoples_choice = true;

    insert into public.special_award_winners (event_id, award_id, submission_id, explanation, assigned_by)
    select p_event_id, a.id, er.submission_id, 'Highest reader rating', auth.uid()
    from public.special_awards a
    join public.event_results er on er.event_id = a.event_id
      and er.reader_vote_count > 0
      and er.reader_score = v_max_reader_score
    where a.event_id = p_event_id and a.is_peoples_choice = true;
  end if;

  perform private.write_audit_log('results_calculated', 'event', p_event_id, p_event_id, null,
    jsonb_build_object('submissions', v_count, 'max_reader_score', v_max_reader_score, 'scoring_version', v_ev.scoring_version));
  return v_count;
end;
$$;
