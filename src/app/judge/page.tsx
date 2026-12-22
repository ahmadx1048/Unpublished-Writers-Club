import Link from "next/link";
import { Suspense } from "react";
import { listJudgeAssignments } from "@/features/judge/queries";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

async function JudgeAssignmentsList() {
  const assignments = await listJudgeAssignments();

  if (assignments.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-neutral-400">
          You have no active judging assignments.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      {assignments.map((a) => (
        <Link key={a.event_id} href={`/judge/${a.event_id}`} className="block group">
          <Card className="transition group-hover:border-neutral-600">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="group-hover:text-white">{a.title}</CardTitle>
                <Badge variant="secondary">{a.status.replaceAll("_", " ")}</Badge>
              </div>
              <CardDescription>
                Completed {a.submitted_eval_count} / {a.approved_entry_count} approved entries
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default function JudgePage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <div className="space-y-1">
        <h1 className="font-serif text-3xl tracking-tight">Judging Portal</h1>
        <p className="text-sm text-neutral-400">
          Evaluate approved entries blindly for events you are assigned to judge.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="h-40 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <JudgeAssignmentsList />
      </Suspense>
    </main>
  );
}
