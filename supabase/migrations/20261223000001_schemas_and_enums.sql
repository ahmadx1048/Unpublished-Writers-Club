-- Migration 0001: Schemas and Enums
-- Reference baseline preserved in unpublished-milestone1.zip.

create schema if not exists private;

-- Defense in depth: private is also excluded from [api].schemas in supabase/config.toml.
revoke all on schema private from public, anon, authenticated;

create type public.user_role as enum ('member', 'admin');

create type public.event_mode as enum ('public', 'anonymous');

create type public.event_status as enum (
  'draft',
  'open',
  'submission_closed',
  'judging',
  'voting',
  'results_pending',
  'results_published',
  'archived',
  'cancelled'
);

create type public.submission_status as enum (
  'draft',
  'pending_review',
  'approved',
  'rejected',
  'withdrawn',
  'disqualified'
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
  'champion',
  'runner_up',
  'third',
  'top_10',
  'special_award'
);

create type public.hall_display_mode as enum ('username', 'pseudonym');

create type public.admin_message_status as enum ('open', 'in_progress', 'resolved', 'closed');
