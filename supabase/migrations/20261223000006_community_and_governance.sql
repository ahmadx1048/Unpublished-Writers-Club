-- Migration 0006: Stories, separated feedback, Hall of Unwritten, messages, announcements, and audit logs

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

-- Anonymous feedback contains NO reviewer_id column.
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

create table private.anonymous_feedback_owners (
  feedback_id uuid primary key references public.anonymous_feedback(id) on delete restrict,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.hall_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  submission_id uuid not null,
  recognition_tier public.hall_recognition_tier not null,
  consent_status public.hall_consent_status not null default 'pending', -- [DECISION #15]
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

-- Append-only governance log. Never store revealed anonymous owner IDs in metadata.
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

-- Strictly private forensic record of privileged identity lookups.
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
