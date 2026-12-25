import Link from "next/link";
import { Suspense } from "react";
import {
  moderateFeedbackAction,
  moderateStoryAction,
} from "@/features/admin/governance-actions";
import { requireAdmin } from "@/features/admin/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { IdentityLookupForm } from "@/components/identity-lookup-form";

async function GovernanceContent() {
  const { supabase } = await requireAdmin();

  const [{ data: pendingStories }, { data: recentAnonFb }, { data: auditLogs }] =
    await Promise.all([
      supabase
        .from("public_stories")
        .select("id, title, synopsis, word_count, status, created_at")
        .eq("status", "pending")
        .is("deleted_at", null)
        .order("created_at", { ascending: true }),
      supabase
        .from("anonymous_feedback")
        .select("id, submission_id, body, status, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("audit_logs")
        .select("*")
        .order("occurred_at", { ascending: false })
        .limit(40),
    ]);

  return (
    <div className="space-y-8">
      {/* Pending Stories Queue */}
      <Card>
        <CardHeader>
          <CardTitle>Pending Public Stories ({(pendingStories ?? []).length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {(pendingStories ?? []).length === 0 ? (
            <p className="text-sm text-neutral-400">No stories awaiting review.</p>
          ) : (
            (pendingStories ?? []).map((s) => (
              <div key={s.id} className="space-y-2 rounded border border-neutral-800 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/stories/${s.id}`} className="font-medium hover:underline">
                    {s.title}
                  </Link>
                  <span className="text-xs text-neutral-400">{s.word_count} words</span>
                </div>
                {s.synopsis ? (
                  <p className="text-xs text-neutral-400">{s.synopsis}</p>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  <form action={moderateStoryAction}>
                    <input type="hidden" name="storyId" value={s.id} />
                    <input type="hidden" name="decision" value="published" />
                    <Button type="submit" size="sm">Publish</Button>
                  </form>
                  <form action={moderateStoryAction} className="flex items-center gap-2">
                    <input type="hidden" name="storyId" value={s.id} />
                    <input type="hidden" name="decision" value="rejected" />
                    <Input
                      name="reason"
                      required
                      minLength={5}
                      placeholder="Rejection reason (>=5 chars)"
                      className="h-8 w-full text-xs sm:w-56"
                    />
                    <Button type="submit" variant="destructive" size="sm">
                      Reject
                    </Button>
                  </form>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Anonymous Feedback Moderation */}
      <Card>
        <CardHeader>
          <CardTitle>Recent Anonymous Feedback</CardTitle>
          <CardDescription>
            Hide or flag abusive feedback without exposing reviewer identity.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {(recentAnonFb ?? []).length === 0 ? (
            <p className="text-sm text-neutral-400">No anonymous feedback yet.</p>
          ) : (
            (recentAnonFb ?? []).map((f) => (
              <div key={f.id} className="space-y-2 rounded border border-neutral-800 p-3 text-xs">
                <div className="flex items-center justify-between text-neutral-400">
                  <span className="font-mono">{f.id}</span>
                  <Badge variant="outline">{f.status}</Badge>
                </div>
                <p className="text-neutral-200">{f.body}</p>
                <form action={moderateFeedbackAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="feedbackId" value={f.id} />
                  <input type="hidden" name="isAnonymous" value="true" />
                  <select
                    name="status"
                    defaultValue={f.status}
                    className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs"
                  >
                    <option value="visible">visible</option>
                    <option value="flagged">flagged</option>
                    <option value="hidden">hidden</option>
                    <option value="deleted">deleted</option>
                  </select>
                  <Input
                    name="reason"
                    required
                    minLength={5}
                    placeholder="Moderation reason (>=5 chars)"
                    className="h-8 w-full text-xs sm:w-56"
                  />
                  <Button type="submit" size="sm" variant="outline">
                    Apply
                  </Button>
                </form>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Audited Identity Lookup */}
      <Card>
        <CardHeader>
          <CardTitle>Privileged Identity Lookup (Audited)</CardTitle>
          <CardDescription>
            Only use for abuse/plagiarism moderation. Admins who ever judged an event are blocked from looking up its submissions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <IdentityLookupForm />
        </CardContent>
      </Card>

      {/* Audit Logs */}
      <Card>
        <CardHeader>
          <CardTitle>Immutable Audit Log (Latest 40)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {(auditLogs ?? []).map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-800/80 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-mono text-amber-300">{log.action}</span>{" "}
                <span className="text-neutral-400">
                  ({log.target_type} {log.target_id ?? ""})
                </span>
                {log.reason ? (
                  <span className="ml-2 text-neutral-300">— {log.reason}</span>
                ) : null}
              </div>
              <span className="text-neutral-500">
                {new Date(log.occurred_at).toLocaleString()}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminGovernancePage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <Link href="/admin" className="text-sm text-neutral-400 hover:text-white">
          ← Admin Dashboard
        </Link>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">
          Governance, Moderation &amp; Audit
        </h1>
      </div>
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <GovernanceContent />
      </Suspense>
    </main>
  );
}
