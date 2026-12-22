# Unpublished — Next Session Handoff

Give this folder (`c:\Unpublished`) to the next AI session.

## Read in this order
1. `docs/ARCHITECTURE_AND_PLAN.md` (architecture, confirmed decisions `#1–#22`, remediation matrix, migration & security test plans, readiness report)
2. `docs/REVISED_SCHEMA.md` (full PostgreSQL/Supabase schema reference)
3. `supabase/migrations/` (`20261223000001`–`20261223000011`) and `supabase/tests/01_security_and_rls.test.sql`

## Current Verified State (Dec 22, 2026)
- **Local Supabase (`supabase/`):** All 11 migrations (`0001`–`0011`) apply cleanly on `npx supabase start` / `npx supabase db reset`.
- **pgTAP tests:** `npx supabase test db` passed `52/52` subtests in `supabase/tests/01_security_and_rls.test.sql` against local Supabase (`127.0.0.1:54322`).
- **Confirmed decisions:** All defaults in `docs/ARCHITECTURE_AND_PLAN.md` §6 are approved, including **Decision #16 = Option B** (check Discord guild membership on login via `identify guilds` OAuth scope + `DISCORD_GUILD_ID` in `/auth/callback`, no bot token; Option C deferred post-MVP).
- **Original reference archives:** `unpublished-milestone1.zip` and `unpublished_gemini_handoff.zip` are untouched.
- **Not yet done:** Next.js app scaffolding, live HTTP/Storage integration tests (`pdf-lib` metadata stripping + `owner_id IS NULL` + parallel `cast_vote`), hosted Supabase project, GitHub push, and deployment.

## First step when coding begins
Scaffold the reproducible Next.js App Router + TypeScript + Tailwind + shadcn/ui + Zod v4 app (fixing Milestone 1 findings: pinned lockfile, `.gitignore` keeping `.env.example`, `<Suspense>` for `cacheComponents`, `?error=login` UI, `signOut({ scope: 'local' })`, `identify guilds` check), generate `src/types/database.ts` from local Supabase, and run live Auth/Storage integration tests.
