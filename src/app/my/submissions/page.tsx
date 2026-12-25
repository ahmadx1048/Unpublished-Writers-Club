import Link from "next/link";
import { Suspense } from "react";
import { setHallConsentAction } from "@/features/hall/actions";
import { withdrawSubmissionAction } from "@/features/submissions/actions";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

async function MySubmissionsList() {
  const { supabase, user, profile } = await getAuthenticatedProfile();

  if (!user || !profile) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          Please{" "}
          <Link href="/" className="underline text-white">
            log in with Discord
          </Link>{" "}
          to view your submissions.
        </CardContent>
      </Card>
    );
  }

  if (profile.deactivated_at) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-amber-300">
          Your account is deactivated.
        </CardContent>
      </Card>
    );
  }

  const { data: rows, error } = await supabase.rpc("get_my_submissions");
  if (error) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-red-300">
          Could not load submissions: {error.message}
        </CardContent>
      </Card>
    );
  }

  const submissions = rows ?? [];
  if (submissions.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          You have not submitted to any events yet.{" "}
          <Link href="/events" className="underline text-white">
            Browse events
          </Link>
          .
        </CardContent>
      </Card>
    );
  }

  const subIds = submissions.map((s) => s.submission_id);
  const [{ data: hallRows }, commentResults] = await Promise.all([
    supabase
      .from("hall_entries")
      .select("id, submission_id, recognition_tier, consent_status, display_mode, pseudonym, include_story_file")
      .in("submission_id", subIds),
    Promise.all(
      subIds.map(async (sid) => {
        const { data } = await supabase.rpc("get_my_submission_judge_comments", {
          p_submission_id: sid,
        });
        return [sid, data ?? []] as const;
      }),
    ),
  ]);

  const hallBySub = new Map((hallRows ?? []).map((h) => [h.submission_id, h]));
  const commentsBySub = new Map(commentResults);

  return (
    <div className="space-y-4">
      {submissions.map((s) => {
        const hall = hallBySub.get(s.submission_id);
        const judgeComments = commentsBySub.get(s.submission_id) ?? [];
        return (
          <Card key={s.submission_id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{s.title}</CardTitle>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{s.entry_code}</Badge>
                  <Badge variant="outline">v{s.version}</Badge>
                  <Badge
                    variant={
                      s.status === "approved"
                        ? "success"
                        : s.status === "rejected" || s.status === "disqualified"
                          ? "destructive"
                          : "warning"
                    }
                  >
                    {s.status.replaceAll("_", " ")}
                  </Badge>
                </div>
              </div>
              {s.synopsis ? (
                <CardDescription>{s.synopsis}</CardDescription>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {s.rejection_reason ? (
                <div className="rounded-md border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                  Rejection reason: {s.rejection_reason}
                </div>
              ) : null}

              {judgeComments.length > 0 ? (
                <div className="space-y-2 rounded-md border border-neutral-800 bg-neutral-950/60 p-3">
                  <div className="text-xs font-medium text-neutral-300">
                    Judge Evaluations (Anonymous)
                  </div>
                  {judgeComments.map((jc, idx) => (
                    <div key={idx} className="border-t border-neutral-800/70 pt-2 text-xs text-neutral-300 first:border-0 first:pt-0">
                      <span className="font-mono text-amber-300">
                        Score: {jc.total_score}/100
                      </span>
                      {jc.comment ? (
                        <p className="mt-1 whitespace-pre-wrap text-neutral-400">
                          {jc.comment}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {hall ? (
                <div className="space-y-3 rounded-md border border-amber-700/40 bg-amber-950/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-amber-200">
                      Hall of Unwritten Nomination ({hall.recognition_tier})
                    </span>
                    <Badge variant={hall.consent_status === "granted" ? "success" : "secondary"}>
                      consent: {hall.consent_status}
                    </Badge>
                  </div>
                  <form action={setHallConsentAction} className="space-y-2 text-xs">
                    <input type="hidden" name="hallEntryId" value={hall.id} />
                    <div className="flex flex-wrap gap-2">
                      <select
                        name="consent"
                        defaultValue={hall.consent_status === "granted" ? "granted" : "granted"}
                        className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2"
                      >
                        <option value="granted">Grant Consent</option>
                        <option value="declined">Decline</option>
                        <option value="withdrawn">Withdraw Consent</option>
                      </select>
                      <select
                        name="displayMode"
                        defaultValue={hall.display_mode}
                        className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2"
                      >
                        <option value="username">Show Discord Username</option>
                        <option value="pseudonym">Use Pseudonym</option>
                      </select>
                      <Input
                        name="pseudonym"
                        defaultValue={hall.pseudonym ?? ""}
                        placeholder="Pseudonym (if selected)"
                        className="h-8 w-full text-xs sm:w-44"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-neutral-300">
                      <input
                        type="checkbox"
                        name="includeStoryFile"
                        defaultChecked={hall.include_story_file}
                      />
                      Archive my story PDF in the Hall
                    </label>
                    <Button type="submit" size="sm" variant="outline">
                      Save Hall Preference
                    </Button>
                  </form>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-400">
                <span>Submitted: {new Date(s.submitted_at).toLocaleString()}</span>
                {s.status !== "withdrawn" && s.status !== "disqualified" ? (
                  <form action={withdrawSubmissionAction}>
                    <input
                      type="hidden"
                      name="submissionId"
                      value={s.submission_id}
                    />
                    <Button type="submit" variant="ghost" size="sm">
                      Withdraw
                    </Button>
                  </form>
                ) : null}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default function MySubmissionsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">My Submissions</h1>
        <p className="text-sm text-neutral-400">
          Track review status, replacements, and withdrawals for your event entries.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-40 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <MySubmissionsList />
      </Suspense>
    </main>
  );
}
