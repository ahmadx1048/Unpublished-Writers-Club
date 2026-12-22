# Unpublished — Architecture Review, Remediation Matrix & Implementation Plan

> [!IMPORTANT]
> **Status:** Approved architecture, confirmed product decisions, and verified local database migrations (`0001`–`0011` + 52/52 pgTAP tests PASS on local Supabase `127.0.0.1:54322`).
> **Not yet done:** Next.js app scaffolding, live HTTP/Storage integration tests, hosted Supabase project, GitHub push, and deployment. Ready to resume coding on command.

---

## 0. Handoff Verification & Additional Findings

### Files read from workspace archives

From `unpublished_gemini_handoff.zip`:
- `README_FIRST.md`
- `docs/PROJECT_REQUIREMENTS.md`
- `docs/ARCHITECTURE_AND_SECURITY.md`
- `docs/INITIAL_AUDIT.md`
- `docs/UNWRITTEN_EVENT.md`
- `docs/OPEN_DECISIONS.md`
- `prompts/MASTER_PROMPT_FOR_GEMINI.md` (verified identical to `c:\Unpublished\MASTER_PROMPT_FOR_GEMINI.md`)

From `unpublished-milestone1.zip`:
- `README.md`, `.env.example`
- `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/schema.sql`
- `supabase/migrations/20261222000000_profiles.sql`
- `supabase/tests/profiles.test.sql`, `supabase/tests/access.local.sql`
- `src/proxy.ts`, `src/app/page.tsx`, `src/app/auth/callback/route.ts`, `src/features/auth/actions.ts`, `src/lib/env.ts`, `src/lib/supabase/server.ts`

**Missing files (cannot be independently verified):** `package.json`, `package-lock.json`, `next.config.*`, `tsconfig.json`, and `.gitignore` are **not present** inside `unpublished-milestone1.zip`. Audit items depending on those files (`cacheComponents` build error, unpinned deps, `.gitignore` excluding `.env.example`) are accepted from `INITIAL_AUDIT.md` and marked accordingly.

### Additional defects caught beyond `INITIAL_AUDIT.md`

Skeptical inspection of the actual SQL and TypeScript surfaced these extra gaps:

1. **Contradiction on PDF upload path between handoff docs:**
   - `PROJECT_REQUIREMENTS.md:70` & `ARCHITECTURE_AND_SECURITY.md:82-83` require **signed direct-to-Storage uploads** (avoiding proxying 10 MB PDFs through Vercel/Server Actions, which have a ~4.5 MB request-body cap).
   - `milestone1/docs/ARCHITECTURE.md:82` specifies **server-side upload with the secret key** so Storage does not record the author as `storage.objects.owner_id`.
   - **Resolution (§1.3):** Quarantine direct signed upload → server Route Handler reads from Storage (not a client request body!), validates magic bytes & strips metadata, re-uploads via service role to the private canonical bucket (`owner_id = NULL`), and deletes quarantine.
2. **Invalid `anon` test in `access.local.sql:41`:** `set role anon;` did **not** reset `test.uid` (left as admin UUID `...0003`), AND `access.local.sql:17` catches `when others` so syntax errors silently pass as "denied."
3. **Unprotected date columns in `lock_dates()` (`docs/schema.sql:88-96`):** Only `opens_at` and `judging_opens_at` were guarded — `deadline_at`, `judging_closes_at`, `voting_opens_at`, `voting_closes_at`, `results_at`, and `published_at` were completely unguarded.
4. **Silent cascade risk on `auth.users` deletion (`20261222000000_profiles.sql:5`):** `profiles.id references auth.users on delete cascade` risks either blocking Dashboard deletion unpredictably or cascading away historical records. Changed to `ON DELETE RESTRICT` + explicit `admin_anonymize_user()`.
5. **Draft events & rubrics leaked to guests (`docs/schema.sql:148-149`):** `events` and `evaluation_criteria` both had `using (true)` policies, exposing unannounced draft events.
6. **Own-profile visibility gap (`20261222000000_profiles.sql:15`):** Because PostgreSQL column grants apply table-wide, authenticated users could not read their own `role` or `deactivated_at` for UI routing. Fixed with `public.get_my_profile()` RPC.
7. **Post-approval PDF swap risk:** Without resetting `status` / `approved_at` when an author replaces a submission before deadline, an approved entry could be swapped for an unreviewed PDF. Fixed in `private.finalize_submission_upload()`.
8. **Timing & sequence side-channel on anonymous entries:** Exposing `created_at`/`submitted_at` or sequential IDs to judges/voters allows cross-referencing submission timing. Fixed with random `entry_code`, `random_sort_key`, and column-restricted SELECT grants/view.
9. **Audit log leakage on identity lookups:** Putting the revealed owner UUID inside general `audit_logs.metadata` would let *other* admins see who was unmasked while browsing logs. Fixed by keeping the mapping inside `private.identity_lookup_logs` and storing only target submission/feedback + reason in `public.audit_logs`.
10. **URL & Zod details in Milestone 1:** `src/app/auth/callback/route.ts:12` concatenates `${env.site}/?error=login` (use `new URL(...)`), `src/features/auth/actions.ts:8` doesn't pass explicit Discord `scopes` or guard `!data.url`, and `src/lib/env.ts:4` uses Zod v4 `z.url()` (must pin Zod v4).

---

## 1. Corrected Architecture

### 1.1 Stack (unchanged — modular monolith, zero extra infra)

- **Framework:** Next.js App Router (React + TypeScript), pinned versions + committed lockfile.
- **UI:** Tailwind CSS + shadcn/ui + Lucide React.
- **Database / Auth / Storage:** Supabase PostgreSQL 15+, Supabase Auth (Discord OAuth, minimum scopes — verify `identify` only vs `email` in Supabase provider settings), Supabase Storage.
- **Validation:** Zod (v4, pinned) on every Server Action, Route Handler, and env config.
- **Authorization:** Defense-in-depth — server-side checks (`getUser()` + `get_my_profile()`) **plus** PostgreSQL RLS and `SECURITY DEFINER` RPCs.
- **Not added (deliberate):** No Prisma, Express, NestJS, MongoDB, Redis, external queues, or microservices. None have a concrete MVP requirement for a solo-developer club site.

### 1.2 Folder Structure

```text
src/
  app/
    (public)/          # stories, events, revealed results, hall, announcements
    (member)/          # profile, my submissions, voting, messages, hall consent
    (judge)/           # assigned events, blind reading, evaluation drafts/submit
    (admin)/           # events, review queue, users, results, awards, audit logs
    auth/callback/     # OAuth PKCE code exchange (Route Handler)
    api/
      submissions/upload-url/route.ts   # mints quarantine signed upload URL
      submissions/finalize/route.ts     # validates PDF, strips metadata, moves to canonical bucket
      submissions/[id]/pdf/route.ts     # checks authz, returns short-lived signed download URL
  features/
    auth/ events/ submissions/ evaluations/ voting/ results/
    stories/ feedback/ hall/ messages/ announcements/ admin/
  components/ui/       # shadcn/ui primitives
  lib/
    env.ts
    supabase/
      server.ts        # cookie-based anon/publishable-key client (RLS enforced)
      admin.ts         # server-only service-role client (Storage anonymization + finalize RPC ONLY)
    pdf/
      sanitize.ts      # magic bytes check, SHA-256, metadata strip (pdf-lib)
  types/database.ts    # generated via `supabase gen types typescript`
supabase/
  config.toml          # excludes `private` from [api].schemas
  migrations/          # ordered SQL migrations (0001..0011)
  tests/               # pgTAP + real local Supabase integration tests
```

### 1.3 Key Request & Data Flows

1. **Auth & Session Flow:**
   - `proxy.ts` refreshes cookies only (uses `getClaims()`).
   - Server Components/Actions performing authorization call `supabase.auth.getUser()` + `public.get_my_profile()` (checks live `deactivated_at` and `role`), **never** trusting client claims or `user_metadata`.
   - Deactivated accounts can complete OAuth sign-in, see a "deactivated account" notice, and are denied all writes/protected reads by RLS and RPCs.
   - Sign-out: verify `signOut({ scope: 'local' })` (current device) vs `'global'` (all devices).

2. **Anonymous PDF Submission Pipeline (resolving the doc contradiction):**
   ```mermaid
   sequenceDiagram
     participant B as Browser (Author)
     participant API as Next.js Route Handlers
     participant DB as Supabase Postgres (RPC)
     participant Q as Storage: submission-uploads (quarantine)
     participant C as Storage: event-submissions (canonical)

     B->>API: POST /api/submissions/upload-url (event_id, size)
     API->>DB: rpc create_submission_upload_session (user JWT)
     DB-->>API: token, quarantine_path, expires_at
     API->>Q: createSignedUploadUrl(quarantine_path) [service role]
     API-->>B: signedUploadUrl + token
     B->>Q: Direct PUT PDF (<= 10 MB, bypasses Vercel body limit!)
     B->>API: POST /api/submissions/finalize (token, title, synopsis, word_count)
     API->>Q: Download bytes (server-to-Storage, NOT client request body)
     API->>API: Verify %PDF- magic bytes, actual size, SHA-256, strip Info/XMP metadata
     API->>C: Upload sanitized bytes to <event_id>/<sub_id>.pdf [service role -> owner_id NULL]
     API->>DB: private.finalize_submission_upload [service role]
     API->>Q: Delete quarantine object
     API-->>B: 200 OK (entry_code, status: pending_review)
   ```
   - **Honest anonymity boundary:** Stripping PDF Info/XMP metadata reduces accidental leaks, **not** identifying text/watermarks inside the story. Admin pre-review inspects content before approving for judges. Database/project operators with service-role or DB owner access remain in the trust boundary.
   - **Operational check:** Benchmark `pdf-lib` memory & execution time on 10 MB PDFs before launch; schedule cleanup for abandoned quarantine objects > 24 h (Supabase scheduled function or manual admin cleanup initially).

3. **Judging & Evaluation Flow:**
   - Judges list assignments via `event_judges` (RLS restricts to own active rows).
   - Blind PDF reads go through `GET /api/submissions/[id]/pdf`, which validates `can_read_submission(id)` and issues a short-lived signed download URL (e.g., 60 s) for `event-submissions`.
   - Drafts & final submissions go atomically through `public.save_evaluation(...)` RPC.

4. **Voting Flow:**
   - Members call `public.cast_vote(submission_id)` (advisory lock prevents parallel race over vote limit; checks visibility, active user, owner mapping exists, no self-vote, judge policy).
   - Members read only their own ballot via `reader_votes` RLS.

5. **Results & Reveal Flow:**
   - After judging & voting close → `admin_transition_event_status(..., 'results_pending')` → `admin_calculate_results` → admin reviews → `admin_approve_results` → `admin_publish_results`.
   - Nothing reveals to guests/non-admins until `private.is_event_revealed(event_id)` is **true** (`status in ('results_published','archived') AND published_at <= now() AND results_at <= now()`).

6. **Hosting & Cost Caveats:**
   - Verify Supabase Free-tier inactivity pausing, backup limits, and Storage egress before launch. Set up automated backups (`pg_dump` or Supabase Pro PITR) prior to real community events.
   - Verify Vercel Hobby non-commercial terms before collecting any money/sponsorships.

---

## 2. Complete Revised Database Schema

See the companion artifact **[unpublished_revised_schema.md](file:///C:/Users/ahmad/.gemini/antigravity/brain/4d8e0ec6-df72-46da-8a25-70f0e4e1b79f/artifacts/unpublished_revised_schema.md)** for the full, untruncated SQL covering schemas, enums, tables, constraints, indexes, state machines, helpers, triggers, workflow RPCs, `security_invoker` views, grants, RLS policies, Storage buckets/policies, and `-- [DECISION #N]` tags.

---

## 3. Audit Remediation Matrix

> [!NOTE]
> **Every row below is currently `DESIGNED — NOT YET IMPLEMENTED/TESTED`.** No issue will be marked fixed until the migration is applied to a local Supabase stack and its automated regression test passes.

| ID | Finding | Root Cause (Verified) | Exact Proposed Fix | Layer | Regression Test & Expected Result (Allowed / Denied) |
|---|---|---|---|---|---|
| **C1** | Admin/judge assignment bypass | `event_judges` had `admin_all` DML; `evaluations` read policy checked only current `is_judge()` (`schema.sql:139-142, 160-161`) | Revoke DML on `event_judges`; soft-remove via `admin_remove_judge`; block self-assign/self-remove; block admin+judge dual role (`[DECISION #5]`); defense-in-depth `not private.has_ever_been_judge()` on evaluations & submission review | DB (RLS, RPC, Trigger) | **Allowed:** Non-judge admin reads submitted evals; judge reads own evals. **Denied:** Admin calls `admin_assign_judge` on self (`P0001`), calls `admin_remove_judge` on self (`P0001`), direct `DELETE FROM event_judges` (`42501`), promoted former judge reading other judges' evals (`0 rows`). |
| **C2** | Results revealed too early | `event_results` & `submissions` checked `published_at <= now()` only, ignoring `results_at` (`schema.sql:150-151`) | Canonical `private.is_event_revealed(event_id)` requiring `status in ('results_published','archived') AND published_at <= now() AND results_at <= now()`; reused in results, submissions, authors RPC, awards, Hall, Storage | DB (Helper, RLS, RPC, Storage) | **Allowed:** Admin previews results pre-reveal; guest reads after BOTH `published_at <= now()` and `results_at <= now()`. **Denied:** Guest/member reads `event_results`, `special_award_winners`, or `get_revealed_submission_authors()` when `published_at <= now()` but `results_at > now()` (`0 rows`). |
| **C3** | Scoring config not reliably frozen | `least(opens_at, judging_opens_at) <= now()` returned `NULL`/`false` during voting or when dates null (`schema.sql:79-81`) | Explicit one-way `events.scoring_frozen_at`; `lock_scoring_config()` trigger on `event_scoring`, `evaluation_criteria`, `event_tie_break_rules`; `guard_event_invariants()` blocks clearing freeze; `admin_transition_event_status('draft'->'open')` auto-freezes | DB (Column, Trigger, RPC) | **Allowed:** Admin edits weights/criteria in `draft` before freeze. **Denied:** Admin edits weights/criteria/tie-break after `scoring_frozen_at` is set — including during open voting with past or null dates (`P0001`). |
| **H1** | Missing write paths | No grants/policies/RPCs for stories, submissions, owner mappings, feedback, approvals, etc. | Explicit `SECURITY DEFINER` RPCs for every workflow; `private.finalize_submission_upload` granted only to `service_role`; no broad table DML grants | DB (RPCs, Grants) + App (Route Handlers) | **Allowed:** Active member submits/replaces entry, creates story, posts feedback; admin approves/rejects. **Denied:** Direct `INSERT` on `submissions`, `private.submission_owners`, `event_results`, `audit_logs` (`42501`); calling `private.finalize_submission_upload` as `authenticated` (`42501`). |
| **H2** | Already-open event config blocked by dates | Date-based trigger locked setup before explicit ready state | `draft` allows unrestricted config regardless of calendar dates; lock activates only on explicit `scoring_frozen_at` / leaving `draft` | DB (Trigger, State Machine) | **Allowed:** Admin creates `draft` event with past start date and still edits rubric/weights. **Denied:** After freeze, edits rejected regardless of dates (`P0001`). |
| **H3** | Voting visibility, missing-owner fail-open, judge vote, no own-vote read | `cast_vote` didn't check `can_read_submission`, passed if owner row missing, didn't check judge status; `reader_votes` had zero SELECT grants (`schema.sql:107-125`) | `cast_vote` requires `can_read_submission()`, fails closed if `submission_owners` row absent, blocks judges (`[DECISION #2]`), checks `status = 'approved'`, advisory lock; `reader_votes_read_own` SELECT policy | DB (RPC, RLS) | **Allowed:** Eligible member reads visible entry, votes once, reads own vote. **Denied:** Vote on non-visible entry (`42501`), vote on entry missing owner row (`P0001`), self-vote (`P0001`), judge vote (`P0001`), parallel 2nd vote over limit (`P0001`), member reading another user's vote (`0 rows`). |
| **H4** | Judges cannot list assignments | `event_judges` only had `admin_all` policy (`schema.sql:139-142`) | `event_judges_read` policy allows `judge_id = auth.uid() and removed_at is null and private.is_active()` | DB (RLS) | **Allowed:** Active assigned judge lists own active event assignments. **Denied:** Judge sees another judge's row or own soft-removed row (`0 rows`); deactivated judge sees own rows (`0 rows`). |
| **H5** | Chronology, mode immutability, missing audit | Zero date `CHECK`s; `mode` freely editable; `lock_dates` missed 6 date columns; no `audit_logs` | Full chronology `CHECK`s; `guard_event_invariants()` locks `mode` after `draft`/activity; `admin_update_event` blocks moving passed dates; append-only `audit_logs` | DB (Constraints, Triggers, RPC) | **Allowed:** Admin edits `mode` in empty `draft`; forward-extends deadline via audited RPC. **Denied:** Invalid date order (`23514`), switching `anonymous`→`public` with submissions (`P0001`), moving passed `deadline_at` backward (`P0001`), `UPDATE/DELETE` on `audit_logs` (`42501`). |
| **H6** | Deleting judges blocked by FK | `event_judges` / `evaluations` FKs blocked hard `DELETE`; `profiles` cascaded from `auth.users` | `ON DELETE RESTRICT` everywhere; soft-removal (`removed_at`) on `event_judges`; `admin_deactivate_user` & `admin_anonymize_user` preserve history while scrubbing PII | DB (FKs, RPCs) | **Allowed:** Admin deactivates/anonymizes judge; past evaluations & results remain intact. **Denied:** Hard-deleting `auth.users` or `profiles` row referenced by evaluations/assignments (`23503`). |
| **H7** | Incomplete evaluations | No `submitted_at` / completion check; partial scores counted | `evaluations.submitted_at` + `total_score`; `save_evaluation(..., p_submit => true)` requires ALL criteria scored & locks row; `check_evaluation_score` blocks post-submit edits; `admin_calculate_results` ignores drafts | DB (Columns, Trigger, RPC) | **Allowed:** Judge saves partial draft, completes all criteria, submits. **Denied:** Submitting with missing criterion (`22023`), editing score/comment after submit (`P0001`), publishing with 0 submitted evals on an approved entry (`P0001`). |
| **O1** | Criteria total > 100 | Only `max_points > 0` checked | `admin_freeze_scoring()` verifies `sum(max_points) = rubric_total_points (100)` | DB (RPC) | **Allowed:** Criteria summing to 100 freeze cleanly. **Denied:** Criteria summing to 95 or 105 fail freeze & `draft`→`open` transition (`22023`). |
| **O2** | Guest exposure of profile fields | `anon` granted `select (id, username, avatar_url)` on `profiles` | Restricted to `v_public_profiles` / explicit columns; `role` & `deactivated_at` never exposed; scope open in `[DECISION #17]` | DB (Grants, RLS) | **Allowed:** Caller reads own full profile via `get_my_profile()`. **Denied:** `anon` reads `role`, `deactivated_at`, `discord_user_id` (`42501`). |
| **O3** | Arbitrary admin result writes | `event_results` had `admin_all` DML | Revoke all DML; derive strictly via `admin_calculate_results`; publish gated by `admin_approve_results` + `admin_publish_results` | DB (Grants, RPCs) | **Allowed:** Admin runs calculate → approve → publish. **Denied:** Direct `INSERT/UPDATE/DELETE` on `event_results` even as admin (`42501`); publish without approval (`P0001`). |
| **O4** | Judges/admins read anon feedback during judging | `anonymous_feedback` policy delegated blindly to `submissions` RLS | Explicit `anon_feedback_visible_during_judging` flag (default `false` per `[DECISION #9]`) enforced in `anonymous_feedback_read` policy | DB (RLS) | **Allowed:** Reading after reveal (or if flag enabled). **Denied:** Judge/admin reading anonymous feedback during judging/voting (`0 rows`). |
| **O5** | Missing indexes | Zero secondary indexes beyond PK/UNIQUE | Migration `0007_indexes.sql` adds targeted FK, partial, and query indexes | DB | Verified with `EXPLAIN` & schema inspection. |
| **O6** | Event mode change vs feedback privacy | Mode wasn't locked after activity | `guard_event_invariants()` locks `mode` once `status <> 'draft'` or submissions exist; `check_feedback_mode` enforces table-mode match | DB (Trigger) | **Denied:** Switching mode after activity (`P0001`); posting `public_feedback` on anonymous entry (`P0001`). |
| **O7** | `sync_discord_profile` revoke in wrong file | Placed in `schema.sql:2` instead of `profiles` migration | Moved into `0002_profiles.sql` immediately after `create function` | DB (Migration) | `has_function_privilege('authenticated', 'private.sync_discord_profile()', 'execute') = false`. |
| **O8** | Score update vs upsert conflict | `grant update (score)` broke PostgREST upsert | Replaced client table writes with atomic `save_evaluation()` RPC | DB (RPC) | **Allowed:** Judge saves draft twice updating existing criterion scores cleanly. **Denied:** Direct `UPDATE` on `evaluation_scores` (`42501`). |
| **O9** | Missing modules/columns/Storage/last-admin | Absent in draft | Added `special_awards*`, `hall_entries`, `admin_messages*`, `announcements`, `audit_logs`, `private.identity_lookup_logs`, `public_stories.content`, `submissions.pdf_path`, `guard_last_admin`, Storage buckets & policies | DB + Storage | Covered in §5 security test matrix. |
| **M1#1–9** | Milestone 1 code issues (`?error=login`, `cacheComponents`, lockfile, `.gitignore`, backfill, bootstrap by username, signOut scope) | Verified `#2, #5, #6, #8, #9`; `#1, #3, #4, #7` missing from archive | Pin deps + lockfile; fix `.gitignore` (`!.env.example`); read `searchParams` for `?error=login`; fix `cacheComponents` with `<Suspense>` around cookie reads; idempotent backfill in `0002_profiles.sql`; one-time bootstrap by **Supabase user UUID**; `signOut({ scope: 'local' })` | App + Repo + Bootstrap | Clean `npm ci && npm run build && npm run lint`; backfill test; bootstrap rejects username lookup; `?error=login` renders error banner. |
| **T1** | Invalid `access.local.sql` tests | Stand-in Postgres, `anon` reused admin `test.uid`, `when others` swallowed errors | Run against **real local Supabase CLI stack** (`supabase start`, `supabase test db`); reset `request.jwt.claims` cleanly for `anon`; assert exact `SQLSTATE` via pgTAP `throws_ok` | Tests | Zero `when others` catches; CI executes real local Auth/Postgres/Storage. |

---

## 4. Ordered Migration Plan

**Prerequisites:** Approval of this plan + open decisions in §6; local Docker Desktop + Supabase CLI (`supabase`) + Node.js LTS installed. Original `unpublished-milestone1.zip` and `unpublished_gemini_handoff.zip` remain archived untouched as historical references.

### Normal versioned migrations (`supabase/migrations/`)

| Order | File | Purpose |
|---|---|---|
| 1 | `0001_schemas_and_enums.sql` | `private` schema (revoked), all enums |
| 2 | `0002_profiles.sql` | `profiles`, `private.discord_accounts`, `sync_discord_profile()` + revoke + trigger + idempotent backfill |
| 3 | `0003_events_and_scoring.sql` | `events`, `event_scoring`, `evaluation_criteria`, `event_tie_break_rules`, `scoring_change_history` |
| 4 | `0004_judges_and_submissions.sql` | `event_judges`, `submissions`, `private.submission_owners`, `private.submission_revisions`, `private.upload_sessions` |
| 5 | `0005_evaluations_votes_results.sql` | `evaluations`, `evaluation_scores`, `reader_votes`, `event_results`, `special_awards`, `special_award_winners` |
| 6 | `0006_community_and_governance.sql` | `public_stories`, `public_feedback`, `anonymous_feedback`, `private.anonymous_feedback_owners`, `hall_entries`, `admin_messages*`, `announcements`, `audit_logs`, `private.identity_lookup_logs` |
| 7 | `0007_indexes.sql` | All secondary & partial indexes |
| 8 | `0008_helpers_and_triggers.sql` | Canonical predicates, audit helper, all invariant/lock/mode/score/last-admin/immutability triggers |
| 9 | `0009_rpcs.sql` | All workflow RPCs (incl. remaining stories/feedback/messages/announcements/awards CRUD RPCs) |
| 10 | `0010_rls_and_views.sql` | `v_event_submissions`, `v_public_profiles`, RLS enable, default-deny revokes, grants, policies, RPC execute grants |
| 11 | `0011_storage.sql` | Buckets (`story-covers`, `submission-uploads`, `event-submissions`) & `storage.objects` policies (using `split_part` fix) |

### One-time bootstrap SQL (NEVER in versioned migrations)

Run once manually in the Supabase SQL Editor (or local `supabase/seed.sql` for dev only) **after** the owner logs in via Discord for the first time:

```sql
-- Replace with the exact auth.users.id UUID from Supabase Auth dashboard — NEVER match by username!
update public.profiles
set role = 'admin'
where id = '<OWNER_SUPABASE_USER_UUID>'::uuid;

insert into public.audit_logs (actor_id, actor_role, action, target_type, target_id, reason)
values (null, 'bootstrap', 'initial_admin_bootstrap', 'profile', '<OWNER_SUPABASE_USER_UUID>'::uuid, 'one-time initial admin assignment');
```

### Rollback Strategy

- **Pre-launch (local):** `supabase db reset` cleanly wipes and replays `0001`–`0011` + `seed.sql` from scratch.
- **Post-launch (hosted, future):** Never edit already-pushed migrations. Use **forward-fix migrations** paired with a pre-migration logical backup (`pg_dump` / Supabase backup snapshot). For destructive changes, use expand-and-contract (add column → dual-write/backfill → switch reads → drop old column in a later migration).
- **Storage note:** Dropping migration rows does not automatically delete files in Storage buckets; back up Storage separately before any destructive change.

---

## 5. Security Test Plan (Real Local Supabase Stack)

**Environment:** `supabase start` (real PostgreSQL, GoTrue Auth, PostgREST, Storage).
**Tooling:**
- **pgTAP** (`supabase test db`) for database RLS, constraint, trigger, privilege, and RPC tests — using `throws_ok(sql, sqlstate, pattern)` (never catching `when others`!).
- **Vitest / Node integration script** against local Supabase HTTP APIs (`localhost:54321`) for Storage signed uploads/downloads, `owner_id` inspection on `storage.objects`, `pdf-lib` metadata stripping, parallel `cast_vote` concurrency tests, and full Route Handler checks.

### Test Identities (created via local Auth Admin API)
1. **Guest** (`anon` role, NO JWT claims at all)
2. **Member A / Author** (`role = 'member'`, submits entry A)
3. **Member B** (`role = 'member'`, submits entry B, votes, posts feedback)
4. **Judge 1** (`role = 'member'`, assigned to Event 1)
5. **Judge 2** (`role = 'member'`, assigned to Event 1)
6. **Admin 1** (`role = 'admin'`, never judged Event 1)
7. **Admin 2** (`role = 'admin'`, used to test last-admin protection & separation of duties)
8. **Deactivated Member / Judge / Admin** (fresh tokens still valid when `deactivated_at` is set!)
9. **Dual-role Admin-who-was-Judge** (if ever seeded via SQL, verifies C1 defense-in-depth fails closed)

### Mandatory Negative & Boundary Test Matrix

1. **Anonymous identity leakage:**
   - Guest, Member, Judge, and Admin querying `submissions`, `v_event_submissions`, `anonymous_feedback`, and PostgREST API cannot access `author_id`, `submitted_at` (pre-reveal), `reviewer_id`, or `private.*` tables.
   - `storage.objects` in `event-submissions` has `owner_id IS NULL` after finalize.
   - PDF metadata (`Author`, `Creator`, XMP) stripped by `sanitize.ts` and verified absent in downloaded canonical PDF bytes.
2. **Premature reveal (C2):**
   - `published_at = now() - 1h`, `results_at = now() + 1h` → Guest & Member get `0 rows` from `event_results`, `special_award_winners`, `submissions`, `get_revealed_submission_authors()`, and `event-submissions` Storage download.
   - Both past `now()` → Guest & Member can read.
3. **Unauthorized evaluation access (C1 & H4):**
   - Judge 1 cannot read Judge 2's draft or submitted evaluations.
   - Member cannot read any evaluations.
   - Admin 1 cannot assign/remove self (`P0001`), cannot `DELETE FROM event_judges` (`42501`), cannot assign Judge 2 if Judge 2 is `admin` (`P0001`).
   - Judge 1 lists only own active assignment (`H4`).
   - Author calls `get_my_submission_judge_comments()` pre-reveal → `0 rows`; post-reveal → comments without judge identity.
4. **Self-evaluation & self-voting (H3):**
   - Direct/RPC evaluation of own entry (even if `allow_judge_entry = true` seeded) fails closed (`42501`).
   - Vote on own entry fails (`P0001`).
   - Vote on entry with artificially deleted `private.submission_owners` row fails closed (`P0001`).
5. **Vote visibility, eligibility & limits (H3):**
   - Parallel HTTP calls to `cast_vote` for 2 different stories when `votes_per_member = 1` → exactly 1 succeeds, 1 fails (`P0001`).
   - Vote on unapproved/rejected/withdrawn or non-visible entry fails.
   - Member A cannot read Member B's row in `reader_votes`.
   - Judge cannot vote when `allow_judge_voting = false`.
6. **Incomplete evaluations (H7):**
   - Submitting evaluation with 4 of 5 criteria scored fails (`22023`).
   - Modifying score or comment after `submitted_at` is set fails (`P0001`).
   - `admin_calculate_results` fails if any approved entry has 0 submitted evaluations (`P0001`).
7. **Event mode mutation & chronology (H5):**
   - Switching `anonymous` → `public` after draft or submission fails (`P0001`).
   - Invalid date ordering rejected (`23514`); moving past deadline backward fails (`P0001`).
   - Public feedback on anonymous event / anonymous feedback on public event rejected (`P0001`).
8. **Scoring configuration freeze (C3 & H2):**
   - Editing weights/criteria in `draft` succeeds even with past dates.
   - Freezing with criteria sum ≠ 100 fails (`22023`).
   - Editing weights/criteria/tie-break after `scoring_frozen_at` (including during open voting) fails (`P0001`).
9. **Unauthorized result writes:**
   - Direct `INSERT/UPDATE/DELETE` on `event_results` fails for Guest, Member, Judge, **and** Admin (`42501`).
   - `admin_publish_results` without prior `admin_approve_results` fails (`P0001`).
   - Recalculating resets `results_approved_at`.
10. **Storage path & file access:**
    - Non-PDF renamed to `.pdf` rejected by `%PDF-` magic-byte check.
    - Over-10 MB upload rejected.
    - Member A cannot read Member B's quarantine object or another user's unrevealed canonical PDF.
    - `story-covers` rejects upload to another user's `<uid>/` folder.
11. **Deactivated users (H6):**
    - With valid pre-deactivation JWT, deactivated Member cannot vote/submit/message; deactivated Judge cannot evaluate/read assignments; deactivated Admin cannot review/assign/publish/lookup identity.
    - Hard-deleting referenced `auth.users` or `profiles` fails (`23503`); `admin_anonymize_user` scrubs PII while preserving evaluations/votes/results.
12. **Last-admin removal:**
    - Concurrent demotion/deactivation of the last 2 active admins leaves at least 1 active admin (`P0001`).
    - Admin cannot deactivate or anonymize self.
13. **Identity lookup audit trail:**
    - `admin_lookup_submission_owner` / `admin_lookup_feedback_owner` reject short reason (< 10 chars) and non-admins (`42501`).
    - Valid lookup creates immutable row in `audit_logs` (without leaking revealed ID to general logs) and private row in `private.identity_lookup_logs`.
    - `UPDATE/DELETE` on `audit_logs` fails (`42501`).
14. **Judge assignment changes:**
    - Soft-removed judge immediately loses read/write access to event entries and evaluations; submitted evaluations remain intact for results.
15. **Result publication gate & Hall consent:**
    - Replacing an approved PDF before deadline resets it to `pending_review` (cannot bypass admin review).
    - `hall_entries` stays hidden until `consent_status = 'granted'`, `published_at <= now()`, and `is_event_revealed(event_id)` = true; withdrawing consent immediately hides it again.
    - `admin_messages` & replies unreadable by non-sender members and judges.

---

## 6. Confirmed Business Decisions (Ready for Implementation)

All decisions below were confirmed on December 22, 2026:
- **#1–#15, #17–#22:** Approved with the recommended defaults in the table below (and already encoded into `supabase/migrations/20261223000001`–`20261223000011`).
- **#16 (Discord guild membership):** **Approved Option B for MVP** — request `identify guilds` OAuth scope and verify `DISCORD_GUILD_ID` via `GET https://discord.com/api/v10/users/@me/guilds` using `session.provider_token` inside `/auth/callback` (no Discord bot token required). **Option C** (real-time Bot API check) is deferred post-MVP.

| # | Decision | Security / Product Impact | **RECOMMENDATION (not approved)** |
|---|---|---|---|
| **1** | Who can read anonymous entries during voting? | Controls pre-reveal exposure & voting fairness (readers must read to vote fairly). | Authenticated active members can read *approved* entries during voting; guests see them only after reveal. |
| **2** | Can judges enter or vote in an event they judge? | Conflict of interest & anonymity risk. | **Prohibit both** entering and voting for assigned judges in that event. |
| **3** | Can frozen scoring config be corrected? | Fairness & integrity if a typo is caught after opening. | Hard-locked after judging/voting starts; allow corrections *only* before submissions/judging/voting activity via versioned audited RPC (or keep hard-locked for MVP). |
| **4** | Reader score normalization formula | Determines how heavily vote skew affects FinalScore (30% weight). | `ReaderScore = (votes / maxVotes) * 100`, `ReaderContrib = ReaderScore * 0.30`, `Final = JudgeAvg * 0.70 + ReaderContrib`; `0` if zero total votes. |
| **5** | Can an admin also be a judge? | Core C1 attack surface & separation of duties. | **No in MVP** — strictly separate admins and judges per account. |
| **6** | Voting limit per member per event | Prevents ballot stuffing vs allowing multi-favorite voting. | `1` vote per authenticated member per event, for `1` eligible entry, no self-voting, no ballot change after casting. |
| **7** | Tie-breaking rule | Determines Top 3/10 & Crown of Unwritten when final scores tie. | Shared rank (`1, 1, 3`) for MVP unless club pre-announces criteria priority (e.g. Theme → Creativity → shared). |
| **8** | Deactivated voters/judges: count existing votes/evals? | Affects historical results stability vs abuse response. | Preserve submitted evaluations for audit & count unless disqualified; decide votes per event (default: count unless account banned for vote abuse). |
| **9** | Anonymous feedback visibility during judging | Risk of biasing judges or leaking tone/hints. | Hide anonymous feedback from assigned judges during judging; show after reveal (admins see flagged items for moderation). |
| **10** | Can an author comment on their own anonymous entry? | Self-promotion / accidental self-doxing risk. | **No** (block self-feedback on anonymous entries). |
| **11** | Who approves/rejects entries & appeal process? | Gatekeeping fairness & metadata-review responsibility. | Non-judge admins review with mandatory rejection reason; author can revise/resubmit before deadline. Appeals go through private admin messages. |
| **12** | What if a judge fails to complete evaluations? | Delays results or skews averages. | Average complete submitted evaluations only; surface eval count per entry to admin; block publishing only if an entry has `0` complete evals. |
| **13** | Removing a judge after submitted evaluations | Preserves historical integrity vs handling misconduct. | Soft-remove (blocks further edits/access), preserve submitted evaluations unless admin explicitly disqualifies them with audit reason. |
| **14** | Who selects the 4 judged special awards (Mastermind, Visionary, Wordsmith, Soulwriter)? | Governance transparency. | Admins select from nominated/approved entries with written explanation (People's Choice stays strictly automated from reader votes). |
| **15** | Hall of Unwritten consent & withdrawal | Author copyright & privacy control. | Explicit opt-in per entry (default `pending`); author chooses username vs pseudonym & whether to archive PDF; withdrawal immediately unpublishes. |
| **16** | Discord guild membership check at launch? | Without it, *any* Discord user can sign up and vote/submit. | Defer automated guild check to post-MVP **only if** invite/trust model suffices; otherwise require Discord bot/OAuth `guilds` verification before public voting opens. |
| **17** | Which profile fields are visible to guests? | Member privacy / scraping risk. | Public: `username` & `avatar_url` only (no Discord user ID, email, `role`, or `deactivated_at`). Consider hiding full member directory from guests. |
| **18** | Exact event statuses & transitions | Drives workflow complexity & UI states. | Adopt the 9 statuses in `unpublished_revised_schema.md` §4.1 (`draft`, `open`, `submission_closed`, `judging`, `voting`, `results_pending`, `results_published`, `archived`, `cancelled`). |
| **19** | Word-count min/max rules | Source event gave no numbers. | Keep `min_words` and `max_words` **nullable per event**; never hardcode limits. |
| **20** | Official timezone & time of day for deadlines/results | Prevents premature/late cutoffs. | Store `timestamptz` in DB and explicit IANA `timezone` per event; require club to confirm exact cutoff clock time for every edition. |
| **21 (new)** | Do authors see judge comments after reveal? | Writer value vs judge privacy. | Yes, post-reveal only, **without judge names** (already modeled in `get_my_submission_judge_comments`). |
| **22 (new)** | First-edition writing window (30 days vs 7) | Historical record accuracy for UNWRITTEN #1. | Does not affect schema; confirm before archiving Edition #1 results later. |

---

## 7. Implementation Readiness Report

### Safe to implement immediately *after* approval
1. Reproducible Next.js + Tailwind + shadcn/ui + Zod v4 + Supabase CLI repo scaffold (pinned versions, committed lockfile, fixed `.gitignore` with `!.env.example`, fixed `cacheComponents` Suspense boundary, `?error=login` UI).
2. Local Supabase setup (`supabase init` + `config.toml` excluding `private` from `[api].schemas`).
3. Migrations `0001`–`0011` (fixing `split_part` in `0011_storage.sql` and completing the remaining simple CRUD RPCs in `0009_rpcs.sql`).
4. Full pgTAP + local Supabase Storage/Auth/concurrency security test suite (§5).
5. End-to-end Milestone 1 (Discord OAuth) + Milestone 2 (Events, Admin review, Anonymous PDF pipeline) vertical slices.

### Still blocking implementation / launch
- **Blocking migration approval:** Owner sign-off on Decisions **#1–#5** (and ideally #6–#10, #15, #17, #18).
- **Blocking production launch (not local dev):**
  - Decision **#16** (Discord guild membership verification — without it, any Discord account can vote!).
  - PDF metadata-stripping benchmark on 10 MB files (`pdf-lib` inside Node Route Handler / memory limits).
  - Automated backup plan & Supabase/Vercel plan-terms check.
  - Real Discord OAuth app & redirect URL configuration + confirming whether Supabase requests `email` scope.
  - Malware scanning decision for user-uploaded PDFs (even basic size/magic-byte/parse validation reduces risk, doesn't guarantee malware-free PDFs).

### Explicitly outside MVP
- Running the **first UNWRITTEN edition** (keep on existing Discord submission process & external judging — deadline Dec 26, 2026 / results Dec 30, 2026).
- Automated Discord bot integration / role assignment / stage announcements.
- Real-time collaborative editing or in-browser PDF annotation/viewer beyond signed download/embed.
- Automated plagiarism or AI-detection scoring.
- Multi-club / multi-tenant support.
- Cryptographic blind-key escrow against malicious DB owners (disclosed trust boundary instead).
- Post-freeze exceptional scoring correction UI (unless Decision #3 explicitly requires it).
