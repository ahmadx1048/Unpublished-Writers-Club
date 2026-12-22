# Master prompt for Gemini

You are acting as a senior software architect, PostgreSQL/Supabase security reviewer, and pragmatic technical lead for a solo developer.

Read every file in this handoff package before responding:
- `README_FIRST.md`
- `docs/PROJECT_REQUIREMENTS.md`
- `docs/ARCHITECTURE_AND_SECURITY.md`
- `docs/INITIAL_AUDIT.md`
- `docs/UNWRITTEN_EVENT.md`
- `docs/OPEN_DECISIONS.md`

## Your task

Continue the Unpublished website project from the current state. The previous Claude attempt ran out of tokens before producing the corrected deliverables. Do not assume that it completed anything.

The current state is:
- No Supabase project has been created.
- No migrations have been pushed to a hosted database.
- No GitHub repository exists.
- There is an earlier Milestone 1 login ZIP and a draft SQL schema, but the audit found significant defects.
- The initial audit is the technical baseline. Treat every reproduced issue as real until you can demonstrate a valid fix and regression test.

## Critical workflow constraint

Do NOT implement the entire website yet.
Do NOT create a hosted Supabase project.
Do NOT push anything to GitHub.
Do NOT deploy.
Do NOT write or apply production migrations.
Do NOT silently decide unresolved product rules.

First produce a review and plan. Wait for explicit approval before implementing the revised database.

## Required deliverables

### 1. Corrected architecture
Describe the application architecture and request/data flows. Keep the chosen stack:
- Next.js App Router
- React + TypeScript
- Tailwind + shadcn/ui
- Supabase PostgreSQL/Auth/Storage
- Discord OAuth
- RLS plus server-side authorization
- Zod
- Modular monolith

Avoid adding infrastructure without a concrete reason. Explain any deviation from this stack.

### 2. Complete revised database schema
Produce a coherent schema, not just a table list. Include:
- Tables, columns, primary/foreign keys, unique constraints, check constraints.
- Indexes.
- Schemas and grants.
- RLS policies.
- Functions and triggers.
- Event lifecycle and allowed state transitions.
- Anonymous identity separation.
- Feedback privacy separation.
- Submission create/replace/approve/reject workflows.
- Judge assignment and evaluation workflows.
- Evaluation draft/submitted state.
- Reader vote workflows and eligibility.
- Result calculation and publication workflow.
- Special awards and winners.
- Admin messages/replies.
- Announcements.
- Audit logs.
- Hall of Unwritten consent.
- Profile creation/backfill, role management, deactivation, and last-admin protection.
- Storage buckets and storage policies.
- Any necessary views or RPCs.

Make every privileged operation explicit. Do not use broad grants as a shortcut. Do not put author/reviewer identity into public-facing anonymous rows.

### 3. Audit remediation matrix
For every issue C1, C2, C3, H1–H7, and each other finding in `INITIAL_AUDIT.md`, provide:
- Root cause.
- Exact proposed fix.
- Database/application layer where enforced.
- Regression test proving the fix.
- Expected result for allowed and denied users.

Do not mark an issue fixed unless the test actually exists and passes.

### 4. Migration plan
Propose an ordered migration sequence. Include prerequisites and rollback strategy. Since nothing has been deployed, you may revise the initial migration design, but preserve the original ZIP as a reference. Explain what should be one-time bootstrap SQL versus normal migrations.

### 5. Security test plan
Use a real local Supabase environment, including local Auth/Postgres/Storage where applicable. Do not rely only on a PostgreSQL stand-in.
Test separate accounts and roles:
- Guest
- Member/author
- Judge
- Admin
- Admin who is also judge, if that combination remains possible

Include negative tests for:
- Anonymous identity leakage.
- Premature reveal.
- Unauthorized evaluation access.
- Self-evaluation and self-voting.
- Vote visibility and limits.
- Incomplete evaluations.
- Event mode mutation after activity.
- Scoring configuration mutation after freeze.
- Unauthorized result writes.
- Storage path and file access.
- Deactivated users.
- Last-admin removal.
- Identity lookup audit trail.
- Judge assignment changes.
- Result publication gate.

### 6. Remaining business decisions
List all unresolved decisions from `OPEN_DECISIONS.md`. For each:
- State the security/product impact.
- Recommend a default.
- Clearly label it as a recommendation.
- Ask me to approve or change it.

Do not convert recommendations into requirements.

### 7. Implementation readiness report
State what can be implemented safely after approval, what still blocks implementation, and what should remain outside the MVP.

## Quality requirements

- Be skeptical. Challenge assumptions in the handoff if they are inconsistent or insecure.
- Do not merely agree with the previous audit. Verify each issue against the actual files if those files are available.
- If a file is missing, say so. Do not invent its contents.
- Distinguish source requirements, confirmed user decisions, audit observations, and your own recommendations.
- Do not claim tests passed unless you ran them and can show the command and result.
- Do not claim the schema is production-ready without testing it against local Supabase.
- Use exact SQL and explain important policy/function behavior.
- Avoid vague phrases such as "secure this" or "handle permissions."
- Keep the result structured and concise enough to review, but complete enough to implement later.
- If output length is a problem, split the response into clearly numbered parts. Finish each part with a short continuation marker and wait for me to ask for the next part. Do not truncate critical sections.

Start by confirming which handoff files you could read. Then deliver the corrected architecture, revised schema, migration plan, security test plan, remediation matrix, open decisions, and readiness report. Stop before implementation and wait for my approval.
