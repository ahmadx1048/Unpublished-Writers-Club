import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ViewSubmissionPdfButton } from "@/components/view-submission-pdf-button";

const TIER_LABELS: Record<string, string> = {
  champion: "Author King/Queen (1st Place)",
  runner_up: "Author Knight/Dame (2nd Place)",
  third: "Author Captain (3rd Place)",
  top_10: "The Unforgotten (Top 10)",
  special_award: "Special Award",
};

async function HallArchive() {
  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("hall_entries")
    .select(
      "id, event_id, submission_id, recognition_tier, display_mode, pseudonym, include_story_file, published_at",
    )
    .eq("consent_status", "granted")
    .not("published_at", "is", null)
    .order("published_at", { ascending: false });

  if (error) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-red-300">
          Could not load Hall of Unwritten: {error.message}
        </CardContent>
      </Card>
    );
  }

  const list = entries ?? [];
  if (list.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          No entries have been commemorated in the Hall of Unwritten yet.
        </CardContent>
      </Card>
    );
  }

  const eventIds = Array.from(new Set(list.map((e) => e.event_id)));
  const subIds = Array.from(new Set(list.map((e) => e.submission_id)));

  const [{ data: events }, { data: submissions }, authorResults] =
    await Promise.all([
      supabase.from("events").select("id, title, slug").in("id", eventIds),
      supabase
        .from("v_event_submissions")
        .select("id, title, synopsis")
        .in("id", subIds),
      Promise.all(
        eventIds.map((eid) =>
          supabase.rpc("get_revealed_submission_authors", { p_event_id: eid }),
        ),
      ),
    ]);

  const eventMap = new Map((events ?? []).map((e) => [e.id, e]));
  const subMap = new Map((submissions ?? []).map((s) => [s.id ?? "", s]));
  const authorMap = new Map<string, string>();
  for (const res of authorResults) {
    for (const a of res.data ?? []) {
      authorMap.set(a.submission_id, a.username);
    }
  }

  return (
    <div className="grid gap-4">
      {list.map((entry) => {
        const ev = eventMap.get(entry.event_id);
        const sub = subMap.get(entry.submission_id);
        const authorDisplay =
          entry.display_mode === "pseudonym"
            ? (entry.pseudonym ?? "Pseudonym")
            : (authorMap.get(entry.submission_id) ?? "Author");

        return (
          <Card key={entry.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{sub?.title ?? "Untitled"}</CardTitle>
                <Badge variant="warning">
                  {TIER_LABELS[entry.recognition_tier] ?? entry.recognition_tier}
                </Badge>
              </div>
              <CardDescription>
                {authorDisplay} · {ev?.title ?? "Unpublished Event"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3">
              {sub?.synopsis ? (
                <p className="text-sm text-neutral-300">{sub.synopsis}</p>
              ) : (
                <span />
              )}
              {entry.include_story_file ? (
                <ViewSubmissionPdfButton submissionId={entry.submission_id} />
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export default function HallPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">Hall of Unwritten</h1>
        <p className="text-sm text-neutral-400">
          Permanent recognition and archived stories published strictly with explicit author consent.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-40 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <HallArchive />
      </Suspense>
    </main>
  );
}
