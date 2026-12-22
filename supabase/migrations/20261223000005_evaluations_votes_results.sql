-- Migration 0005: Evaluations, scores, reader votes, results, and special awards

create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  submission_id uuid not null,
  judge_id uuid not null,
  comment text not null default '' check (char_length(comment) <= 8000),
  submitted_at timestamptz, -- NULL = draft; NOT NULL = complete & submitted
  total_score int check (total_score is null or total_score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict,
  foreign key (event_id, judge_id) references public.event_judges(event_id, judge_id) on delete restrict,
  unique (submission_id, judge_id),
  unique (event_id, id),
  constraint evaluations_submitted_requires_total
    check (submitted_at is null or total_score is not null)
);

create table public.evaluation_scores (
  event_id uuid not null,
  evaluation_id uuid not null,
  criterion_id uuid not null,
  score int not null check (score >= 0),
  primary key (evaluation_id, criterion_id),
  foreign key (event_id, evaluation_id) references public.evaluations(event_id, id) on delete restrict,
  foreign key (event_id, criterion_id) references public.evaluation_criteria(event_id, id) on delete restrict
);

create table public.reader_votes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  submission_id uuid not null,
  voter_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict,
  unique (voter_id, submission_id)
);

create table public.event_results (
  event_id uuid not null,
  submission_id uuid primary key,
  scoring_version int not null check (scoring_version >= 1),
  judge_eval_count int not null check (judge_eval_count >= 0),
  judge_average numeric(7,4) not null check (judge_average between 0 and 100),
  judge_contribution numeric(7,4) not null check (judge_contribution between 0 and 100),
  reader_vote_count int not null check (reader_vote_count >= 0),
  reader_score numeric(7,4) not null check (reader_score between 0 and 100),
  reader_contribution numeric(7,4) not null check (reader_contribution between 0 and 100),
  final_score numeric(7,4) not null check (final_score between 0 and 100),
  rank int not null check (rank > 0), -- deliberately not unique: ties can share rank
  calculated_by uuid not null references public.profiles(id) on delete restrict,
  calculated_at timestamptz not null default now(),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict
);

create table public.special_awards (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '',
  is_peoples_choice boolean not null default false,
  sort_order int not null default 0,
  unique (event_id, id),
  unique (event_id, slug)
);

create unique index special_awards_one_peoples_choice_idx
  on public.special_awards(event_id) where is_peoples_choice = true;

create table public.special_award_winners (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  award_id uuid not null,
  submission_id uuid not null,
  explanation text not null default '' check (char_length(explanation) <= 1000),
  assigned_by uuid not null references public.profiles(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  unique (award_id, submission_id),
  foreign key (event_id, award_id) references public.special_awards(event_id, id) on delete restrict,
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict
);
