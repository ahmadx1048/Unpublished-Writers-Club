import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getJudgeEventWorkspace } from "@/features/judge/queries";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { JudgeEvaluationForm } from "@/components/judge-evaluation-form";
import { ViewSubmissionPdfButton } from "@/components/view-submission-pdf-button";

async function JudgeWorkspaceContent({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const workspace = await getJudgeEventWorkspace(eventId);
  if (!workspace) notFound();

  const { event, isJudgingOpen, criteria, submissions, evaluations, scores } =
    workspace;

  const evalBySub = new Map(evaluations.map((e) => [e.submission_id, e]));
  const scoresByEval = new Map<string, Record<string, number>>();
  for (const s of scores) {
    const map = scoresByEval.get(s.evaluation_id) ?? {};
    map[s.criterion_id] = s.score;
    scoresByEval.set(s.evaluation_id, map);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline">{event.mode}</Badge>
          <Badge variant={isJudgingOpen ? "success" : "secondary"}>
            {isJudgingOpen ? "judging open" : event.status.replaceAll("_", " ")}
          </Badge>
        </div>
        <h1 className="font-serif text-3xl tracking-tight">{event.title}</h1>
        <p className="text-sm text-neutral-400">
          Score every criterion before submitting. Submitted evaluations are final and cannot be edited.
        </p>
      </div>

      {submissions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-neutral-400">
            No approved entries available to evaluate yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {submissions.map((sub) => {
            const ev = evalBySub.get(sub.id);
            const initialScores = ev ? (scoresByEval.get(ev.id) ?? {}) : {};
            return (
              <Card key={sub.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>
                        <span className="mr-2 font-mono text-xs text-neutral-400">
                          {sub.entry_code}
                        </span>
                        {sub.title}
                      </CardTitle>
                      {sub.synopsis ? (
                        <CardDescription className="mt-1">
                          {sub.synopsis}
                        </CardDescription>
                      ) : null}
                    </div>
                    <ViewSubmissionPdfButton submissionId={sub.id} />
                  </div>
                </CardHeader>
                <CardContent>
                  <JudgeEvaluationForm
                    eventId={event.id}
                    submissionId={sub.id}
                    criteria={criteria}
                    initialComment={ev?.comment ?? ""}
                    initialScores={initialScores}
                    submittedAt={ev?.submitted_at ?? null}
                    totalScore={ev?.total_score ?? null}
                    isJudgingOpen={isJudgingOpen}
                  />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function JudgeEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-6">
        <Link href="/judge" className="text-sm text-neutral-400 hover:text-white">
          ← Judging Portal
        </Link>
      </div>
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <JudgeWorkspaceContent params={params} />
      </Suspense>
    </main>
  );
}
