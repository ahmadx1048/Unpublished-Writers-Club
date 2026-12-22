# Unpublished — Complete Revised Database Schema (Review Draft)

> [!IMPORTANT]
> **Status:** Design draft for review only. **Not applied** to any database and **not converted** into production migration files yet.
> Lines tagged `-- [DECISION #N]` depend on unresolved items in `OPEN_DECISIONS.md` and use the *recommended default* solely to keep the SQL coherent; **none of these are confirmed requirements** until you approve or change them.
> The original `unpublished-milestone1.zip` remains untouched as a reference baseline.

---

## 0. Conventions & Security Design Principles

1. **Unexposed `private` schema:** `private` is **not** listed in PostgREST `db-schemas` (never reachable via REST API). Only `USAGE` on `private` and `EXECUTE` on specific helper functions are granted where RLS policies call them.
2. **Default-deny:** Every table in `public` and `private` has RLS enabled and all privileges revoked from `public`, `anon`, and `authenticated`. Only minimal table/column grants or narrow `SECURITY DEFINER` RPCs are granted.
3. **Hard `SECURITY DEFINER` hygiene:** Every `SECURITY DEFINER` function sets `search_path = ''`, schema-qualifies all objects, validates `auth.uid()` and `private.is_active()` (or `private.is_admin()`), revokes `EXECUTE` from `public, anon, authenticated` by default, and grants `EXECUTE` strictly to the required role.
4. **Canonical predicates:** Reveal (`private.is_event_revealed`), readability (`private.can_read_submission`), evaluation eligibility (`private.can_evaluate_submission`), and admin checks (`private.is_admin`) live in one place and are reused everywhere.
5. **No hard deletes of historical identities:** `auth.users` → `public.profiles` uses `ON DELETE RESTRICT` so Dashboard/API deletion cannot silently cascade away historical evaluations, votes, or audit trails. Account removal uses deactivation + explicit anonymization (`admin_anonymize_user`).
6. **Zero author identity in public rows:** `public.submissions` has no `author_id` column and does not expose submission creation timestamps prior to reveal. `public.anonymous_feedback` has no `reviewer_id` column.
7. **Anonymous entry timing & order hardening:** Pre-reveal displays use a random `entry_code` / randomized sort order rather than sequential IDs or raw `submitted_at` timestamps.
8. **PostgreSQL version baseline:** Targets Supabase PostgreSQL 15+ (uses `num_nonnulls`, `gen_random_uuid()`, `nulls not distinct`, `security_invoker = true` views).

---

## 1. Schemas, Extensions & Enums

```sql
-- Migration 0001_schemas_and_enums.sql
create schema if not exists private;

-- Ensure PostgREST cannot expose private tables even if misconfigured;
-- also exclude 'private' from supabase/config.toml [api].schemas.
revoke all on schema private from public, anon, authenticated;

create type public.user_role as enum ('member', 'admin');

create type public.event_mode as enum ('public', 'anonymous');

create type public.event_status as enum (
  'draft',             -- Free configuration of dates, mode, rubric, weights
  'open',              -- Scoring frozen; accepting submissions in [opens_at, deadline_at)
  'submission_closed', -- Deadline passed; admin review/metadata check before judging/voting
  'judging',           -- Assigned judges evaluate approved entries
  'voting',            -- Eligible members vote (can run concurrently or sequentially per dates)
  'results_pending',   -- Judging & voting closed; results calculated, awaiting admin approval
  'results_published', -- Admin approved & scheduled; revealed ONLY when results_at <= now()
  'archived',          -- Historical read-only state
  'cancelled'          -- Cancelled; no results published
);

create type public.submission_status as enum (
  'draft',          -- Created by upload session before final submit
  'pending_review', -- Submitted by author; awaiting admin review/metadata check
  'approved',       -- Cleared by admin for judging/voting
  'rejected',       -- Rejected by admin with reason (author may replace before deadline)
  'withdrawn',      -- Withdrawn by author before deadline
  'disqualified'    -- Disqualified by admin with audited reason
);

create type public.story_status as enum ('draft', 'pending', 'published', 'rejected');

create type public.feedback_status as enum ('visible', 'flagged', 'hidden', 'deleted');

create type public.tie_break_mode as enum ('shared_rank', 'criteria_priority');

create type public.hall_consent_status as enum (
  'not_requested',
  'pending',
  'granted',
  'declined',
  'withdrawn'
);

create type public.hall_recognition_tier as enum (
  'champion',      -- 1st place (Author King/Queen)
  'runner_up',     -- 2nd place (Author Knight/Dame)
  'third',         -- 3rd place (Author Captain)
  'top_10',        -- Places 4-10 (The Unforgotten)
  'special_award'  -- Special award recipient (independent of Top 10)
);

create type public.hall_display_mode as enum ('username', 'pseudonym');

create type public.admin_message_status as enum ('open', 'in_progress', 'resolved', 'closed');
```

> [!NOTE]
> **Concurrent judging + voting:** If an event runs judging and voting simultaneously, `event_status` allows `judging` and `voting` windows to overlap (`judging_opens_at`/`judging_closes_at` and `voting_opens_at`/`voting_closes_at` are validated against `deadline_at` and `results_at`). RPCs (`save_evaluation_draft`, `submit_evaluation`, `cast_vote`) enforce **both** explicit status (`status in ('judging', 'voting')`) **and** the exact time window!

---

## 2. Tables, Constraints & Foreign Keys

### 2.1 Identity, Profiles & Discord Mapping

```sql
-- Migration 0002_profiles.sql
create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  username text not null check (char_length(btrim(username)) between 1 and 80),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  role public.user_role not null default 'member',
  deactivated_at timestamptz,
  deactivated_reason text,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_anonymized_requires_deactivated
    check (anonymized_at is null or deactivated_at is not null)
);

-- Stable Discord ID separated from public profiles so anonymous entries or
-- scraped IDs cannot be passively correlated via PostgREST.
create table private.discord_accounts (
  profile_id uuid primary key references public.profiles(id) on delete restrict,
  discord_user_id text not null unique,
  last_synced_at timestamptz not null default now()
);

-- Profile sync trigger (includes revocation in SAME migration)
create function private.sync_discord_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_discord_id text;
  v_avatar text;
  v_existing_anon timestamptz;
begin
  if new.provider <> 'discord' then
    return new;
  end if;

  select anonymized_at into v_existing_anon
  from public.profiles
  where id = new.user_id;

  -- Never re-populate PII on an explicitly anonymized account
  if v_existing_anon is not null then
    return new;
  end if;

  v_username := left(
    coalesce(
      nullif(btrim(new.identity_data->>'full_name'), ''),
      nullif(btrim(new.identity_data->>'name'), ''),
      nullif(btrim(new.identity_data->>'user_name'), ''),
      'writer'
    ),
    80
  );
  v_avatar := case
    when (new.identity_data->>'avatar_url') ~ '^https://' then new.identity_data->>'avatar_url'
    else null
  end;
  v_discord_id := nullif(btrim(coalesce(new.provider_id, new.identity_data->>'provider_id', new.identity_data->>'sub')), '');

  insert into public.profiles (id, username, avatar_url)
  values (new.user_id, v_username, v_avatar)
  on conflict (id) do update
    set username = case
          when excluded.username = 'writer' and public.profiles.username <> 'writer'
            then public.profiles.username
          else excluded.username
        end,
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
        updated_at = now();

  if v_discord_id is not null then
    insert into private.discord_accounts (profile_id, discord_user_id, last_synced_at)
    values (new.user_id, v_discord_id, now())
    on conflict (profile_id) do update
      set discord_user_id = excluded.discord_user_id,
          last_synced_at = now();
  end if;

  return new;
end;
$$;

revoke all on function private.sync_discord_profile() from public, anon, authenticated;

create trigger sync_discord_profile
after insert or update on auth.identities
for each row execute function private.sync_discord_profile();

-- Backfill existing Discord-authenticated users (idempotent)
insert into public.profiles (id, username, avatar_url)
select
  i.user_id,
  left(coalesce(
    nullif(btrim(i.identity_data->>'full_name'), ''),
    nullif(btrim(i.identity_data->>'name'), ''),
    nullif(btrim(i.identity_data->>'user_name'), ''),
    'writer'
  ), 80),
  case when (i.identity_data->>'avatar_url') ~ '^https://' then i.identity_data->>'avatar_url' else null end
from auth.identities i
where i.provider = 'discord'
on conflict (id) do nothing;

insert into private.discord_accounts (profile_id, discord_user_id)
select
  i.user_id,
  nullif(btrim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub')), '')
from auth.identities i
join public.profiles p on p.id = i.user_id
where i.provider = 'discord'
  and nullif(btrim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub')), '') is not null
on conflict (profile_id) do nothing;
```

### 2.2 Events, Scoring Configuration, Criteria & Tie-Break Rules

```sql
-- Migration 0003_events_and_scoring.sql
create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  theme text,
  description text not null default '',
  rules_markdown text not null default '',
  mode public.event_mode not null,
  status public.event_status not null default 'draft',

  -- Nullable word limits (do not invent limits not specified in event rules)
  min_words int check (min_words is null or min_words > 0),
  max_words int check (max_words is null or max_words > 0),
  max_pdf_bytes int not null default 10485760 check (max_pdf_bytes between 1024 and 26214400),

  -- Explicit schedule (stored in timestamptz; official display timezone is event data)
  timezone text not null default 'UTC', -- [DECISION #20]
  opens_at timestamptz,
  deadline_at timestamptz,
  judging_opens_at timestamptz,
  judging_closes_at timestamptz,
  voting_opens_at timestamptz,
  voting_closes_at timestamptz,
  results_at timestamptz,

  -- Explicit one-way scoring freeze & publication approval
  scoring_frozen_at timestamptz,
  scoring_frozen_by uuid references public.profiles(id) on delete restrict,
  scoring_version int not null default 1 check (scoring_version >= 1),

  results_approved_at timestamptz,
  results_approved_by uuid references public.profiles(id) on delete restrict,
  published_at timestamptz,
  published_by uuid references public.profiles(id) on delete restrict,

  -- [DECISION #1], [DECISION #2], [DECISION #10] explicit per-event policy flags
  members_can_read_during_voting boolean not null default true,   -- [DECISION #1]
  allow_judge_entry boolean not null default false,               -- [DECISION #2]
  allow_judge_voting boolean not null default false,              -- [DECISION #2]
  allow_author_self_feedback boolean not null default false,      -- [DECISION #10]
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

-- Used only when tie_break_mode = 'criteria_priority' ([DECISION #7])
create table public.event_tie_break_rules (
  event_id uuid not null,
  criterion_id uuid not null,
  priority_order int not null check (priority_order > 0),
  primary key (event_id, priority_order),
  unique (event_id, criterion_id),
  foreign key (event_id, criterion_id) references public.evaluation_criteria(event_id, id) on delete restrict
);

-- Immutable version history of scoring config snapshots (supports [DECISION #3])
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
```

### 2.3 Judges & Submissions (Anonymous Separation)

```sql
-- Migration 0004_judges_and_submissions.sql
create table public.event_judges (
  event_id uuid not null references public.events(id) on delete restrict,
  judge_id uuid not null references public.profiles(id) on delete restrict,
  assigned_by uuid not null references public.profiles(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  -- Soft-removal preserves historical evaluation FK and blocks C1 toggle bypass
  removed_at timestamptz,
  removed_by uuid references public.profiles(id) on delete restrict,
  remove_reason text,
  primary key (event_id, judge_id),
  constraint event_judges_removal_metadata
    check (removed_at is null or (removed_by is not null and char_length(btrim(coalesce(remove_reason, ''))) >= 5))
);

-- Public-facing submission record: NO author_id column!
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  -- Opaque random display label assigned without leaking submission order
  entry_code text not null,
  random_sort_key double precision not null default random(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  synopsis text not null default '' check (char_length(synopsis) <= 1000),
  status public.submission_status not null default 'pending_review',
  version int not null default 1 check (version >= 1),

  -- Anonymized canonical Storage path: '<event_id>/<submission_id>.pdf'
  -- Uploaded via service role after quarantine validation & metadata strip.
  pdf_path text unique,
  pdf_sha256 text check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_size_bytes bigint check (pdf_size_bytes is null or pdf_size_bytes > 0),
  metadata_stripped_at timestamptz,
  cover_path text,

  word_count_reported int check (word_count_reported is null or word_count_reported >= 0),
  word_count_checked int check (word_count_checked is null or word_count_checked >= 0),

  -- Staff review metadata (NOT author identity)
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  review_notes text,
  rejection_reason text,
  approved_at timestamptz,
  rejected_at timestamptz,
  withdrawn_at timestamptz,
  disqualified_at timestamptz,
  disqualification_reason text,

  -- NOTE: Do NOT expose submitted_at / updated_at to judges/readers pre-reveal
  -- (handled via sanitized views/column grants).
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (event_id, id),
  unique (event_id, entry_code),
  constraint submissions_approved_requires_pdf
    check (status <> 'approved' or (pdf_path is not null and approved_at is not null and reviewed_by is not null)),
  constraint submissions_rejected_requires_reason
    check (status <> 'rejected' or (rejected_at is not null and char_length(btrim(coalesce(rejection_reason, ''))) >= 5)),
  constraint submissions_disqualified_requires_reason
    check (status <> 'disqualified' or (disqualified_at is not null and char_length(btrim(coalesce(disqualification_reason, ''))) >= 5))
);

-- STRICTLY PRIVATE: author ownership mapping
create table private.submission_owners (
  submission_id uuid primary key,
  event_id uuid not null,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict,
  unique (event_id, owner_id) -- One entry per author per event
);

-- Tracks pre-deadline PDF replacements for moderation/abuse audit (private)
create table private.submission_revisions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete restrict,
  version int not null check (version >= 1),
  title text not null,
  pdf_path text not null,
  pdf_sha256 text not null,
  pdf_size_bytes bigint not null,
  created_at timestamptz not null default now(),
  unique (submission_id, version)
);

-- Tracks direct-to-quarantine signed uploads before server validation & anonymization
create table private.upload_sessions (
  token uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  uploader_id uuid not null references public.profiles(id) on delete restrict,
  quarantine_path text not null unique,
  expected_size_bytes bigint not null check (expected_size_bytes > 0),
  consumed_at timestamptz,
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  created_at timestamptz not null default now()
);
```

### 2.4 Evaluations, Scores, Reader Votes & Results

```sql
-- Migration 0005_evaluations_votes_results.sql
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
  unique (voter_id, submission_id) -- [DECISION #6] prevents voting same entry twice
);

-- Derived results ONLY (no direct client/admin INSERT/UPDATE/DELETE grants)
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

-- Special awards (independent of Top 10 placement)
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
-- At most one People's Choice award per event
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
```

### 2.5 Public Stories, Feedback Separation, Hall of Unwritten, Messages, Announcements & Audit Logs

```sql
-- Migration 0006_community_and_governance.sql
create table public.public_stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  synopsis text not null default '' check (char_length(synopsis) <= 1000),
  content text not null check (char_length(btrim(content)) > 0),
  cover_path text,
  tags text[] not null default '{}'::text[] check (cardinality(tags) <= 8),
  word_count int not null default 0 check (word_count >= 0),
  status public.story_status not null default 'draft',
  rejection_reason text,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  published_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint public_stories_rejected_requires_reason
    check (status <> 'rejected' or char_length(btrim(coalesce(rejection_reason, ''))) >= 5)
);

-- Public feedback displays reviewer identity (stories + public-mode events only)
create table public.public_feedback (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  story_id uuid references public.public_stories(id) on delete restrict,
  submission_id uuid references public.submissions(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  status public.feedback_status not null default 'visible',
  moderated_by uuid references public.profiles(id) on delete restrict,
  moderation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(story_id, submission_id) = 1)
);

-- Anonymous feedback hides reviewer identity (anonymous-mode events only; NO reviewer_id column)
create table public.anonymous_feedback (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  status public.feedback_status not null default 'visible',
  moderated_by uuid references public.profiles(id) on delete restrict,
  moderation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- STRICTLY PRIVATE: reviewer identity for abuse moderation
create table private.anonymous_feedback_owners (
  feedback_id uuid primary key references public.anonymous_feedback(id) on delete restrict,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

-- Hall of Unwritten — explicit author consent & withdrawal ([DECISION #15])
create table public.hall_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  submission_id uuid not null,
  recognition_tier public.hall_recognition_tier not null,
  consent_status public.hall_consent_status not null default 'pending',
  display_mode public.hall_display_mode not null default 'username',
  pseudonym text check (pseudonym is null or char_length(btrim(pseudonym)) between 1 and 80),
  include_story_file boolean not null default false,
  consent_updated_at timestamptz,
  withdrawn_at timestamptz,
  published_at timestamptz,
  published_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (submission_id, recognition_tier),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict,
  constraint hall_entries_pseudonym_required
    check (display_mode <> 'pseudonym' or pseudonym is not null),
  constraint hall_entries_published_requires_consent
    check (published_at is null or consent_status = 'granted')
);

-- Private member-to-admin messages
create table public.admin_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete restrict,
  subject text not null check (char_length(btrim(subject)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 6000),
  status public.admin_message_status not null default 'open',
  assigned_admin_id uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_message_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.admin_messages(id) on delete restrict,
  author_id uuid not null references public.profiles(id) on delete restrict,
  is_admin_reply boolean not null default false,
  body text not null check (char_length(btrim(body)) between 1 and 6000),
  created_at timestamptz not null default now()
);

-- Club announcements
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) > 0),
  pinned boolean not null default false,
  published_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only governance audit log
-- NOTE: Do NOT store revealed author/reviewer IDs in metadata for identity lookups.
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text not null,
  action text not null check (char_length(btrim(action)) between 2 and 80),
  target_type text not null,
  target_id uuid,
  event_id uuid references public.events(id) on delete restrict,
  reason text,
  metadata jsonb not null default '{}'::jsonb
);

-- Forensic log specifically for privileged identity lookups (never readable by regular API roles)
create table private.identity_lookup_logs (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  lookup_type text not null check (lookup_type in ('submission_owner', 'feedback_owner')),
  target_id uuid not null,
  event_id uuid not null references public.events(id) on delete restrict,
  revealed_profile_id uuid not null references public.profiles(id) on delete restrict,
  reason text not null check (char_length(btrim(reason)) >= 10)
);
```

---

## 3. Indexes

```sql
-- Migration 0007_indexes.sql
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
```

---

## 4. Event & Submission State Machines

### 4.1 Event Lifecycle (`events.status`)

Allowed forward transitions enforced by `admin_transition_event_status()` AND a trigger (`guard_event_invariants`):

| From | Allowed To | Database Guard Conditions |
|---|---|---|
| `draft` | `open` | All schedule dates set & chronological; `event_scoring` row exists with weights = 1; criteria sum = `rubric_total_points` (100); if `tie_break_mode = 'criteria_priority'`, rules exist. Automatically sets `scoring_frozen_at = now()`, writes `scoring_change_history` v1. |
| `draft` | `cancelled` | Requires reason. |
| `open` | `submission_closed` | Requires `now() >= deadline_at` (or explicit audited early-close override reason? Default: strictly requires `deadline_at <= now()`). |
| `open` | `cancelled` | Requires reason. |
| `submission_closed` | `judging` | At least 1 active judge assigned; all pending submissions reviewed (recommended check). |
| `submission_closed` | `voting` | Only if voting opens before judging (dates valid). |
| `submission_closed` | `cancelled` | Requires reason. |
| `judging` | `voting` | Allowed when voting window is active or ready. |
| `judging` | `results_pending` | Requires `judging_closes_at <= now()` AND `voting_closes_at <= now()`. |
| `voting` | `judging` | Allowed only if `judging_closes_at > now()`. |
| `voting` | `results_pending` | Requires `judging_closes_at <= now()` AND `voting_closes_at <= now()`. |
| `results_pending` | `results_published` | **Only via `admin_publish_results()`**: requires `event_results` calculated for every `approved` submission, every approved submission has ≥1 submitted evaluation, `results_approved_at is not null`. Still hidden until `results_at <= now()`! |
| `results_published` | `archived` | Requires `private.is_event_revealed(id)` = true. |
| `archived` / `cancelled` | *(terminal)* | No transitions out. |

### 4.2 Submission Lifecycle (`submissions.status`)

- **Author** (`submit_or_replace_submission`): creates `pending_review`; before `deadline_at`, replacing a `pending_review`, `rejected`, or **`approved`** entry increments `version`, snapshots the old version in `private.submission_revisions`, resets status to `pending_review`, and clears `approved_at`/`reviewed_by` (cannot swap unreviewed PDFs!).
- **Author** (`withdraw_submission`): `pending_review`/`approved`/`rejected` → `withdrawn` before `deadline_at`.
- **Admin** (`admin_review_submission`):
  - `pending_review` → `approved` (requires `pdf_path` & `metadata_stripped_at` present).
  - `pending_review` → `rejected` (requires `rejection_reason` ≥ 5 chars).
  - any non-withdrawn → `disqualified` (requires `disqualification_reason` ≥ 5 chars, audited).

---

## 5. Canonical Helper Functions

```sql
-- Migration 0008_helpers_and_triggers.sql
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

-- Active judge assignment right now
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

-- Defense in depth for C1: checks EVER assigned (even if soft-removed)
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

-- Canonical reveal predicate (fixes C2 globally)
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

-- Canonical submission readability predicate (reused by RLS, voting, feedback, Storage)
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
        -- 1. Admin (never a judge for this event under [DECISION #5])
        (private.is_admin() and not private.has_ever_been_judge(e.id, auth.uid()))
        -- 2. Submission owner can always view their own entry status/file
        or private.is_submission_owner(s.id)
        -- 3. Assigned judge can read approved entries during/after judging
        or (
          s.status = 'approved'
          and e.status in ('judging', 'voting', 'results_pending', 'results_published', 'archived')
          and private.is_assigned_judge(e.id)
          and not exists (
            select 1 from private.submission_owners o
            where o.submission_id = s.id and o.owner_id = auth.uid()
          )
        )
        -- 4. Authenticated member during voting window ([DECISION #1])
        or (
          s.status = 'approved'
          and e.members_can_read_during_voting
          and e.status in ('voting', 'judging')
          and e.voting_opens_at is not null and e.voting_opens_at <= now()
          and e.voting_closes_at is not null and now() < e.voting_closes_at
          and private.is_active()
        )
        -- 5. Everyone (including guests) after canonical reveal (fixes C2)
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
    and not private.is_admin() -- [DECISION #5] admins do not judge in MVP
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
    -- Fail closed: require owner mapping to exist AND not equal caller
    and exists (
      select 1 from private.submission_owners o
      where o.submission_id = p_submission_id
        and o.event_id = p_event_id
        and o.owner_id <> auth.uid()
    );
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

revoke all on function
  private.is_active(),
  private.is_admin(),
  private.is_assigned_judge(uuid),
  private.has_ever_been_judge(uuid, uuid),
  private.is_event_revealed(uuid),
  private.is_submission_owner(uuid),
  private.can_read_submission(uuid),
  private.can_evaluate_submission(uuid, uuid),
  private.write_audit_log(text, text, uuid, uuid, text, jsonb)
from public, anon, authenticated;

-- Minimum grants required for RLS evaluation
grant usage on schema private to anon, authenticated;
grant execute on function private.is_event_revealed(uuid) to anon, authenticated;
grant execute on function private.can_read_submission(uuid) to anon, authenticated;
grant execute on function
  private.is_active(),
  private.is_admin(),
  private.is_assigned_judge(uuid),
  private.has_ever_been_judge(uuid, uuid),
  private.is_submission_owner(uuid),
  private.can_evaluate_submission(uuid, uuid)
to authenticated;
```

---

## 6. Database Triggers (Invariant Enforcement)

```sql
-- Still inside Migration 0008_helpers_and_triggers.sql

-- 1. Auto-update updated_at
create function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 2. Lock scoring configuration once scoring_frozen_at is set (fixes C3 & H2)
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

-- 3. Guard event invariants: mode immutability, freeze one-way, no un-publish (fixes H5 & C3)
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

  if new.status is distinct from old.status then
    if old.status in ('archived', 'cancelled') then
      raise exception 'terminal_status: event is already in terminal state %', old.status
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

create trigger guard_event_invariants before update on public.events
  for each row execute function private.guard_event_invariants();

-- 4. Last-admin safety net trigger (concurrency-locked)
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

-- 5. Enforce max score per criterion & block editing submitted evaluations (fixes H7)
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

-- 6. Enforce feedback table matches event mode (public vs anonymous)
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

-- 7. Append-only audit logs & identity lookup logs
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

-- 8. Attach touch_updated_at triggers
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

revoke all on function
  private.touch_updated_at(),
  private.lock_scoring_config(),
  private.guard_event_invariants(),
  private.guard_last_admin(),
  private.check_evaluation_score(),
  private.check_feedback_mode(),
  private.prevent_log_mutation()
from public, anon, authenticated;
```

---

## 7. Explicit Workflow RPCs (`SECURITY DEFINER`)

Every privileged or multi-table write flows through one of these narrow functions — **never** through broad table grants.

### 7.1 Profiles, Roles, Deactivation & Anonymization

```sql
-- Migration 0009_rpcs.sql (Part A: Profiles & Admin Governance)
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

  -- [DECISION #5] Cannot promote an active judge of a non-archived event to admin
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
    raise exception 'account_anonymized: cannot reactivate an anonymized account' using errcode = 'P0001';
  end if;

  update public.profiles
  set deactivated_at = null, deactivated_reason = null
  where id = p_target_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('user_reactivated', 'profile', p_target_id, null, p_reason);
end;
$$;

-- Replaces hard DELETE of historical authors/judges (fixes H6)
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
```

### 7.2 Event Lifecycle, Scoring Freeze & Judge Assignments (Fixes C1, C3, H2, H4, H5)

```sql
-- Part B: Events, Scoring & Judges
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

  -- Block moving any start/close timestamp that has already passed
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

-- Forward-only deadline extension (matches UNWRITTEN rule: late entries blocked unless extension announced)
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
  -- lock_scoring_config trigger blocks updates once scoring_frozen_at is set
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

create function public.admin_replace_criteria(
  p_event_id uuid,
  p_criteria jsonb -- [{"name":"...","description":"...","max_points":25,"sort_order":1}, ...]
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  -- lock_scoring_config trigger blocks this once frozen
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

-- One-way freeze helper called explicitly OR by transition draft -> open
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

  -- Validate allowed state edges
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

  if v_ev.status = 'draft' and p_target = 'open' then
    if v_ev.scoring_frozen_at is null then
      perform public.admin_freeze_scoring(p_event_id, 'auto-freeze on opening event');
    end if;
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

-- Audited judge assignment (fixes C1)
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
    raise exception 'judge_ineligible: user not found or deactivated' using errcode = 'P0001';
  end if;
  -- [DECISION #5] Strict separation of duties: admins cannot judge
  if v_target.role = 'admin' then
    raise exception 'separation_of_duties: admins cannot be assigned as judges' using errcode = 'P0001';
  end if;
  select * into v_ev from public.events where id = p_event_id;
  if v_ev.id is null or v_ev.status in ('archived', 'cancelled', 'results_published') then
    raise exception 'event_not_assignable' using errcode = 'P0001';
  end if;
  -- [DECISION #2] Prevent assigning someone who already submitted to this event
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

  -- [DECISION #13] Soft removal preserves submitted evaluations & FK history
  update public.event_judges
  set removed_at = now(), removed_by = auth.uid(), remove_reason = p_reason
  where event_id = p_event_id and judge_id = p_judge_id and removed_at is null;
  if not found then raise exception 'assignment_not_found' using errcode = 'P0002'; end if;

  perform private.write_audit_log('judge_removed', 'profile', p_judge_id, p_event_id, p_reason);
end;
$$;
```

### 7.3 Submissions, Upload Sessions, Review, Evaluations & Voting (Fixes H1, H3, H7)

```sql
-- Part C: Submissions, Evaluations & Voting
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

-- Called ONLY by trusted server Route Handler (via service role OR authenticated caller passing validated metadata)
-- Here restricted to service_role so pdf_sha256 + metadata_stripped_at cannot be forged by a browser client!
create function private.finalize_submission_upload(
  p_uploader_id uuid,
  p_upload_token uuid,
  p_title text,
  p_synopsis text,
  p_word_count_reported int,
  p_canonical_pdf_path text,
  p_pdf_sha256 text,
  p_pdf_size_bytes bigint
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sess private.upload_sessions;
  v_ev public.events;
  v_existing public.submissions;
  v_sub_id uuid;
  v_code text;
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
    select 1 from public.event_judges
    where event_id = v_ev.id and judge_id = p_uploader_id and removed_at is null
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

    insert into public.submissions (
      id, event_id, entry_code, title, synopsis, status, version,
      pdf_path, pdf_sha256, pdf_size_bytes, metadata_stripped_at, word_count_reported
    ) values (
      v_sub_id, v_ev.id, v_code, btrim(p_title), coalesce(btrim(p_synopsis), ''),
      'pending_review', 1, p_canonical_pdf_path, p_pdf_sha256, p_pdf_size_bytes,
      now(), p_word_count_reported
    );

    insert into private.submission_owners (submission_id, event_id, owner_id)
    values (v_sub_id, v_ev.id, p_uploader_id);
  else
    if v_existing.status = 'disqualified' then
      raise exception 'submission_disqualified' using errcode = 'P0001';
    end if;

    -- Snapshot previous version before replacing
    insert into private.submission_revisions (
      submission_id, version, title, pdf_path, pdf_sha256, pdf_size_bytes
    ) values (
      v_existing.id, v_existing.version, v_existing.title,
      v_existing.pdf_path, v_existing.pdf_sha256, v_existing.pdf_size_bytes
    );

    -- Replacing resets approval so unreviewed PDFs can never reach judges!
    update public.submissions
    set title = btrim(p_title),
        synopsis = coalesce(btrim(p_synopsis), ''),
        status = 'pending_review',
        version = v_existing.version + 1,
        pdf_path = p_canonical_pdf_path,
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

    v_sub_id := v_existing.id;
  end if;

  update private.upload_sessions set consumed_at = now() where token = p_upload_token;
  return v_sub_id;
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

create function public.admin_review_submission(
  p_submission_id uuid,
  p_decision public.submission_status, -- 'approved', 'rejected', or 'disqualified'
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
  -- [DECISION #5] Defense in depth: admin cannot review an event they ever judged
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

-- Atomic save draft OR submit evaluation (fixes H7 & upsert privilege issue!)
create function public.save_evaluation(
  p_event_id uuid,
  p_submission_id uuid,
  p_comment text,
  p_scores jsonb, -- [{"criterion_id":"...","score":20}, ...]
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

  -- Replace scores atomically (trigger enforces event match & max_points)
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

-- Hardened reader vote RPC (fixes H3)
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

  -- Must be able to read the entry in order to vote on it!
  if not private.can_read_submission(p_submission_id) then
    raise exception 'submission_not_visible' using errcode = '42501';
  end if;

  -- [DECISION #2] Block assigned judges from voting
  if not v_ev.allow_judge_voting and private.is_assigned_judge(v_ev.id) then
    raise exception 'judge_cannot_vote' using errcode = 'P0001';
  end if;

  -- Fail closed: require owner mapping row to exist before checking self-vote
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
```

### 7.4 Results Calculation, Approval, Publication & Special Awards (Fixes C2 & Arbitrary Results)

```sql
-- Part D: Results & Special Awards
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

  -- Every approved submission MUST have at least 1 complete submitted evaluation
  select count(*) into v_missing_evals
  from public.submissions s
  where s.event_id = p_event_id
    and s.status = 'approved'
    and not exists (
      select 1 from public.evaluations ev
      join public.profiles p on p.id = ev.judge_id
      where ev.submission_id = s.id
        and ev.submitted_at is not null
        and (v_scoring.count_deactivated_judge_evals or p.deactivated_at is null) -- [DECISION #8]
    );
  if v_missing_evals > 0 then
    raise exception 'incomplete_judging: % approved submission(s) have zero submitted evaluations', v_missing_evals
      using errcode = 'P0001';
  end if;

  delete from public.event_results where event_id = p_event_id;

  -- Compute max votes across approved entries ([DECISION #4], [DECISION #8])
  select coalesce(max(vc), 0) into v_max_votes
  from (
    select count(rv.id) as vc
    from public.submissions s
    left join public.reader_votes rv on rv.submission_id = s.id
    left join public.profiles p on p.id = rv.voter_id
      and (v_scoring.count_deactivated_voter_votes or p.deactivated_at is null)
    where s.event_id = p_event_id and s.status = 'approved'
      and (rv.id is null or v_scoring.count_deactivated_voter_votes or p.deactivated_at is null)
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
  scored as (
    select
      ja.submission_id,
      ja.eval_count,
      ja.judge_avg,
      round(ja.judge_avg * v_scoring.judge_weight, 4) as judge_contrib,
      va.vote_count,
      case when v_max_votes > 0
           then round((va.vote_count::numeric / v_max_votes::numeric) * 100, 4) -- [DECISION #4]
           else 0::numeric(7,4)
      end as r_score
    from judge_agg ja
    join vote_agg va on va.submission_id = ja.submission_id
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
    -- Default shared-rank ranking ([DECISION #7]); criteria_priority can be ordered here once approved
    rank() over (order by f_score desc)::int,
    auth.uid()
  from finalized;

  get diagnostics v_count = row_count;

  -- Reset any prior approval whenever results are recalculated
  update public.events
  set results_approved_at = null, results_approved_by = null
  where id = p_event_id;

  -- Auto-assign People's Choice award (if configured and max_votes > 0)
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

  -- NOTE: Even if published_at is set before results_at, private.is_event_revealed()
  -- keeps everything hidden until BOTH published_at <= now() AND results_at <= now()!
  update public.events
  set status = 'results_published',
      published_at = now(),
      published_by = auth.uid()
  where id = p_event_id;

  perform private.write_audit_log('results_published', 'event', p_event_id, p_event_id, null,
    jsonb_build_object('results_at', v_ev.results_at));
end;
$$;
```

### 7.5 Audited Identity Lookup, Reveal, Feedback, Hall, Stories, Messages & Announcements

```sql
-- Part E: Identity Lookup (audited), Post-Reveal Authors, Feedback, Stories, Hall, Messages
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

  -- Record forensic mapping privately & emit non-leaking audit trail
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

-- Revealed authors ONLY after canonical is_event_revealed(event_id) is true (fixes C2!)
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

-- Atomic anonymous feedback write (no orphaned rows possible)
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
  -- [DECISION #10] self-feedback control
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

-- Post-reveal sanitized judge comments for the author (no judge identity)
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

-- Author's explicit Hall of Unwritten consent & withdrawal ([DECISION #15])
create function public.set_hall_consent(
  p_hall_entry_id uuid,
  p_consent public.hall_consent_status, -- 'granted', 'declined', or 'withdrawn'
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
```

*(Note: straightforward CRUD RPCs for `admin_manage_special_award`, `admin_assign_special_award_winner` [blocking non-People's Choice abuse and locking People's Choice to `admin_calculate_results`], `create_or_update_story_draft`, `submit_story_for_review`, `admin_moderate_story`, `post_public_feedback`, `admin_moderate_feedback`, `admin_publish_hall_entry`, `create_admin_message`, `reply_admin_message`, `admin_update_message_status`, `admin_upsert_announcement`, `get_my_submissions`, `get_my_votes`, and `judge_list_assignments` follow the exact same `SECURITY DEFINER` + `private.is_active()`/`is_admin()` + `write_audit_log()` pattern and will be included verbatim in Migration 0009 upon approval.)*

---

## 8. Views (`security_invoker = true`)

```sql
-- Migration 0010_rls_and_views.sql (Views portion)
-- Never leaks submitted_at / updated_at / review_notes to readers/judges pre-reveal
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

-- Public profile projection (excludes role, deactivated_at, anonymized_at)
create view public.v_public_profiles
with (security_invoker = true) as
select id, username, avatar_url
from public.profiles
where deactivated_at is null;
```

---

## 9. Grants & Row Level Security Policies

```sql
-- Migration 0010_rls_and_views.sql (RLS & Grants portion)
-- 1. Enable RLS on ALL tables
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

-- 2. Revoke everything by default
revoke all on all tables in schema public, private from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- 3. Narrow grants for SELECT
-- profiles: only non-sensitive columns ([DECISION #17]: anon may restrict further if approved)
grant select (id, username, avatar_url) on public.profiles to anon, authenticated;
grant select on public.v_public_profiles to anon, authenticated;
create policy profiles_read_public on public.profiles for select
  using (deactivated_at is null or private.is_admin() or id = auth.uid());

-- events: draft visible only to active admins; non-draft visible publicly
grant select on public.events to anon, authenticated;
create policy events_read on public.events for select
  using (status <> 'draft' or private.is_admin());

-- event_scoring & criteria & tie-break rules: readable when event is readable
grant select on public.event_scoring, public.evaluation_criteria, public.event_tie_break_rules
  to anon, authenticated;
create policy event_scoring_read on public.event_scoring for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy evaluation_criteria_read on public.evaluation_criteria for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy tie_break_rules_read on public.event_tie_break_rules for select
  using (exists (select 1 from public.events e where e.id = event_id));

-- scoring_change_history: admin-only audit read
grant select on public.scoring_change_history to authenticated;
create policy scoring_history_admin_read on public.scoring_change_history for select
  to authenticated using (private.is_admin());

-- event_judges: judge reads OWN active assignment (fixes H4!); admin reads all
grant select on public.event_judges to authenticated;
create policy event_judges_read on public.event_judges for select to authenticated
  using (private.is_admin() or (judge_id = auth.uid() and removed_at is null and private.is_active()));

-- submissions: column-restricted read to prevent timing side-channels pre-reveal
grant select (id, event_id, entry_code, random_sort_key, title, synopsis, status, cover_path, word_count_checked)
  on public.submissions to anon, authenticated;
grant select on public.v_event_submissions to anon, authenticated;
create policy submissions_read on public.submissions for select
  using (private.can_read_submission(id));

-- evaluations & evaluation_scores:
-- Judge reads ONLY their own evaluations.
-- Admin (who has NEVER judged this event) reads submitted evaluations (C1 defense-in-depth).
grant select on public.evaluations, public.evaluation_scores to authenticated;
create policy evaluations_read on public.evaluations for select to authenticated
  using (
    (judge_id = auth.uid() and private.is_assigned_judge(event_id))
    or (private.is_admin() and not private.has_ever_been_judge(event_id, auth.uid()))
  );
create policy evaluation_scores_read on public.evaluation_scores for select to authenticated
  using (exists (select 1 from public.evaluations ev where ev.id = evaluation_id));

-- reader_votes: voter reads ONLY their own votes (fixes H3!). No public raw ballot access.
grant select on public.reader_votes to authenticated;
create policy reader_votes_read_own on public.reader_votes for select to authenticated
  using (voter_id = auth.uid() and private.is_active());

-- event_results: public ONLY after canonical is_event_revealed(event_id) (fixes C2!); admin previews pre-publish
grant select on public.event_results to anon, authenticated;
create policy event_results_read on public.event_results for select
  using (private.is_event_revealed(event_id) or private.is_admin());

-- special_awards & winners
grant select on public.special_awards, public.special_award_winners to anon, authenticated;
create policy special_awards_read on public.special_awards for select
  using (exists (select 1 from public.events e where e.id = event_id));
create policy special_award_winners_read on public.special_award_winners for select
  using (private.is_event_revealed(event_id) or private.is_admin());

-- public_stories
grant select on public.public_stories to anon, authenticated;
create policy public_stories_read on public.public_stories for select
  using (
    (status = 'published' and deleted_at is null)
    or (author_id = auth.uid() and deleted_at is null and private.is_active())
    or private.is_admin()
  );

-- public_feedback: explicit published/visible guard (no draft-story leak)
grant select on public.public_feedback to anon, authenticated;
create policy public_feedback_read on public.public_feedback for select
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

-- anonymous_feedback: [DECISION #9] hidden from judges/admins during judging unless flag enabled
grant select on public.anonymous_feedback to anon, authenticated;
create policy anonymous_feedback_read on public.anonymous_feedback for select
  using (
    exists (
      select 1
      from public.submissions s
      join public.events e on e.id = s.event_id
      where s.id = anonymous_feedback.submission_id
        and (
          (private.is_admin() and (e.anon_feedback_visible_during_judging or e.status not in ('judging', 'voting')))
          or (
            status = 'visible'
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

-- hall_entries: public ONLY with explicit consent + revealed event
grant select on public.hall_entries to anon, authenticated;
create policy hall_entries_read on public.hall_entries for select
  using (
    (consent_status = 'granted' and published_at is not null and published_at <= now() and private.is_event_revealed(event_id))
    or private.is_submission_owner(submission_id)
    or private.is_admin()
  );

-- admin_messages & replies: strictly sender or active admin
grant select on public.admin_messages, public.admin_message_replies to authenticated;
create policy admin_messages_read on public.admin_messages for select to authenticated
  using ((sender_id = auth.uid() and private.is_active()) or private.is_admin());
create policy admin_message_replies_read on public.admin_message_replies for select to authenticated
  using (exists (select 1 from public.admin_messages m where m.id = message_id));

-- announcements
grant select on public.announcements to anon, authenticated;
create policy announcements_read on public.announcements for select
  using ((published_at is not null and published_at <= now() and deleted_at is null) or private.is_admin());

-- audit_logs: admin read-only (append via private.write_audit_log only)
grant select on public.audit_logs to authenticated;
create policy audit_logs_admin_read on public.audit_logs for select to authenticated
  using (private.is_admin());

-- 4. Grant EXECUTE on RPCs strictly to intended roles
grant execute on function public.get_revealed_submission_authors(uuid) to anon, authenticated;
grant execute on function
  public.get_my_profile(),
  public.create_submission_upload_session(uuid, bigint),
  public.withdraw_submission(uuid),
  public.save_evaluation(uuid, uuid, text, jsonb, boolean),
  public.cast_vote(uuid),
  public.post_anonymous_feedback(uuid, text),
  public.get_my_submission_judge_comments(uuid),
  public.set_hall_consent(uuid, public.hall_consent_status, public.hall_display_mode, text, boolean),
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
  public.admin_review_submission(uuid, public.submission_status, text, int, text),
  public.admin_calculate_results(uuid),
  public.admin_approve_results(uuid, text),
  public.admin_publish_results(uuid),
  public.admin_lookup_submission_owner(uuid, text),
  public.admin_lookup_feedback_owner(uuid, text)
to authenticated;
-- private.finalize_submission_upload is granted ONLY to service_role
grant usage on schema private to service_role;
grant execute on function private.finalize_submission_upload(uuid, uuid, text, text, int, text, text, bigint) to service_role;
```

---

## 10. Storage Buckets & Policies

```sql
-- Migration 0011_storage.sql
-- 1. Public cover images (images only, max 2 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-covers', 'story-covers', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Private quarantine bucket for direct signed PDF uploads (max 10 MB; never readable by judges/readers)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('submission-uploads', 'submission-uploads', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 3. Private canonical anonymized PDF bucket (writes via service_role ONLY -> owner_id is NULL!)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-submissions', 'event-submissions', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Policies on storage.objects
-- story-covers: public read; active user uploads strictly into '<auth.uid()>/<filename>'
create policy story_covers_public_read on storage.objects for select
  using (bucket_id = 'story-covers');

create policy story_covers_member_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'story-covers'
    and private.is_active()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy story_covers_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'story-covers'
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and private.is_active())
      or private.is_admin()
    )
  );

-- submission-uploads: NO SELECT/UPDATE/DELETE for anon or authenticated.
-- Uploads happen exclusively via server-minted createSignedUploadUrl() after create_submission_upload_session().
-- (No broad authenticated INSERT policy needed because signed upload URLs authorize the exact object path.)

-- event-submissions: NO INSERT/UPDATE/DELETE for anon or authenticated (service_role only).
-- SELECT enforces canonical private.can_read_submission(submission_id) from path '<event_id>/<submission_id>.pdf'.
create policy event_submissions_read on storage.objects for select
  using (
    bucket_id = 'event-submissions'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
    and private.can_read_submission(
      replace(split_part(name, '/', 2), '.pdf', '')::uuid
    )
  );
```

> [!NOTE]
> `split_part(name, '/', 2)` extracts `<submission_id>.pdf` from `<event_id>/<submission_id>.pdf` (whereas `storage.foldername(name)` returns folders only). Verify this policy directly against local Supabase Storage during Milestone 1/2 testing.

---

## 11. Decision Dependencies Summary

The following lines in this schema carry `-- [DECISION #N]` provisional defaults and **must not** be finalized until you approve or change them in `unpublished_architecture_and_plan.md` §6:
- `#1` — `events.members_can_read_during_voting` (default `true`)
- `#2` — `events.allow_judge_entry`, `events.allow_judge_voting` (default `false`)
- `#3` — Hard lock on `scoring_frozen_at` (no post-freeze correction RPC yet)
- `#4` — `event_scoring.reader_normalization = 'relative_max'`
- `#5` — Separation of duties: admins cannot judge (`admin_assign_judge`, `admin_set_user_role`, `can_evaluate_submission`)
- `#6` — `votes_per_member = 1`, `allow_multiple_votes_same_entry = false`
- `#7` — `tie_break_mode = 'shared_rank'`
- `#8` — `count_deactivated_voter_votes = true`, `count_deactivated_judge_evals = true`
- `#9` — `events.anon_feedback_visible_during_judging = false`
- `#10` — `events.allow_author_self_feedback = false`
- `#13` — `admin_remove_judge` soft-removes while preserving submitted evaluations
- `#15` — `hall_entries` consent/withdrawal semantics
- `#17` — `profiles` column grants to `anon`
- `#20` — `events.timezone` default `'UTC'`
