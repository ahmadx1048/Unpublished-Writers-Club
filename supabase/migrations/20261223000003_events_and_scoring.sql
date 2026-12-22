-- Migration 0003: Events, scoring configuration, criteria, tie-break rules, and scoring history

create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  theme text,
  description text not null default '',
  rules_markdown text not null default '',
  mode public.event_mode not null,
  status public.event_status not null default 'draft',

  -- Nullable word limits: do not hardcode limits absent from event rules. [DECISION #19]
  min_words int check (min_words is null or min_words > 0),
  max_words int check (max_words is null or max_words > 0),
  max_pdf_bytes int not null default 10485760 check (max_pdf_bytes between 1024 and 26214400),

  timezone text not null default 'UTC', -- [DECISION #20]
  opens_at timestamptz,
  deadline_at timestamptz,
  judging_opens_at timestamptz,
  judging_closes_at timestamptz,
  voting_opens_at timestamptz,
  voting_closes_at timestamptz,
  results_at timestamptz,

  -- Explicit one-way scoring freeze (fixes C3 & H2)
  scoring_frozen_at timestamptz,
  scoring_frozen_by uuid references public.profiles(id) on delete restrict,
  scoring_version int not null default 1 check (scoring_version >= 1),

  -- Approval & publication tracking (fixes C2)
  results_approved_at timestamptz,
  results_approved_by uuid references public.profiles(id) on delete restrict,
  published_at timestamptz,
  published_by uuid references public.profiles(id) on delete restrict,

  -- Explicit per-event policy flags (defaults from approved schema draft)
  members_can_read_during_voting boolean not null default true,      -- [DECISION #1]
  allow_judge_entry boolean not null default false,                  -- [DECISION #2]
  allow_judge_voting boolean not null default false,                 -- [DECISION #2]
  allow_author_self_feedback boolean not null default false,         -- [DECISION #10]
  anon_feedback_visible_during_judging boolean not null default false, -- [DECISION #9]

  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint events_word_limit_order
    check (min_words is null or max_words is null or max_words >= min_words),
  constraint events_submission_chronology
    check (opens_at is null or deadline_at is null or opens_at < deadline_at),
  constraint events_judging_chronology
    check (judging_opens_at is null or judging_closes_at is null or judging_opens_at < judging_closes_at),
  constraint events_voting_chronology
    check (voting_opens_at is null or voting_closes_at is null or voting_opens_at < voting_closes_at),
  constraint events_judging_after_deadline
    check (deadline_at is null or judging_opens_at is null or deadline_at <= judging_opens_at),
  constraint events_voting_after_deadline
    check (deadline_at is null or voting_opens_at is null or deadline_at <= voting_opens_at),
  constraint events_results_after_judging
    check (judging_closes_at is null or results_at is null or judging_closes_at <= results_at),
  constraint events_results_after_voting
    check (voting_closes_at is null or results_at is null or voting_closes_at <= results_at),
  constraint events_non_draft_requires_dates
    check (
      status in ('draft', 'cancelled') or (
        opens_at is not null and deadline_at is not null and
        judging_opens_at is not null and judging_closes_at is not null and
        voting_opens_at is not null and voting_closes_at is not null and
        results_at is not null
      )
    ),
  constraint events_non_draft_requires_frozen_scoring
    check (status in ('draft', 'cancelled') or scoring_frozen_at is not null),
  constraint events_published_requires_approval
    check (
      published_at is null or (
        results_approved_at is not null and results_approved_by is not null and published_by is not null
      )
    ),
  constraint events_status_published_consistent
    check (
      (status in ('results_published', 'archived') and published_at is not null)
      or (status not in ('results_published', 'archived'))
    )
);

create table public.event_scoring (
  event_id uuid primary key references public.events(id) on delete restrict,
  judge_weight numeric(5,4) not null default 0.7000,
  reader_weight numeric(5,4) not null default 0.3000,
  rubric_total_points int not null default 100 check (rubric_total_points = 100),
  votes_per_member int not null default 1 check (votes_per_member >= 1), -- [DECISION #6]
  allow_multiple_votes_same_entry boolean not null default false,        -- [DECISION #6]
  tie_break_mode public.tie_break_mode not null default 'shared_rank',   -- [DECISION #7]
  reader_normalization text not null default 'relative_max'              -- [DECISION #4]
    check (reader_normalization in ('relative_max')),
  count_deactivated_voter_votes boolean not null default true,           -- [DECISION #8]
  count_deactivated_judge_evals boolean not null default true,           -- [DECISION #8]
  updated_at timestamptz not null default now(),
  constraint event_scoring_weights_valid
    check (judge_weight >= 0 and reader_weight >= 0 and judge_weight + reader_weight = 1)
);

create table public.evaluation_criteria (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '',
  max_points int not null check (max_points > 0 and max_points <= 100),
  sort_order int not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  unique (event_id, id),
  unique (event_id, name)
);

create table public.event_tie_break_rules (
  event_id uuid not null,
  criterion_id uuid not null,
  priority_order int not null check (priority_order > 0),
  primary key (event_id, priority_order),
  unique (event_id, criterion_id),
  foreign key (event_id, criterion_id) references public.evaluation_criteria(event_id, id) on delete restrict
);

create table public.scoring_change_history (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  version int not null check (version >= 1),
  snapshot jsonb not null,
  reason text not null check (char_length(btrim(reason)) >= 5),
  changed_by uuid not null references public.profiles(id) on delete restrict,
  changed_at timestamptz not null default now(),
  unique (event_id, version)
);
