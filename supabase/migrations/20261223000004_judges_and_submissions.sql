-- Migration 0004: Judge assignments, anonymous submissions, owners, revisions, and upload sessions

create table public.event_judges (
  event_id uuid not null references public.events(id) on delete restrict,
  judge_id uuid not null references public.profiles(id) on delete restrict,
  assigned_by uuid not null references public.profiles(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id) on delete restrict,
  remove_reason text,
  primary key (event_id, judge_id),
  constraint event_judges_removal_metadata
    check (removed_at is null or (removed_by is not null and char_length(btrim(coalesce(remove_reason, ''))) >= 5))
);

-- Public-facing submission record: intentionally contains NO author_id column.
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  entry_code text not null,
  random_sort_key double precision not null default random(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  synopsis text not null default '' check (char_length(synopsis) <= 1000),
  status public.submission_status not null default 'pending_review',
  version int not null default 1 check (version >= 1),

  pdf_path text unique,
  pdf_sha256 text check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_size_bytes bigint check (pdf_size_bytes is null or pdf_size_bytes > 0),
  metadata_stripped_at timestamptz,
  cover_path text,

  word_count_reported int check (word_count_reported is null or word_count_reported >= 0),
  word_count_checked int check (word_count_checked is null or word_count_checked >= 0),

  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  review_notes text,
  rejection_reason text,
  approved_at timestamptz,
  rejected_at timestamptz,
  withdrawn_at timestamptz,
  disqualified_at timestamptz,
  disqualification_reason text,

  -- Restricted by column grants / v_event_submissions to avoid timing leaks pre-reveal.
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

create table private.submission_owners (
  submission_id uuid primary key,
  event_id uuid not null,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (event_id, submission_id) references public.submissions(event_id, id) on delete restrict,
  unique (event_id, owner_id)
);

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
