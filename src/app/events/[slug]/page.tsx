import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getEventBySlug } from "@/features/events/queries";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EventEntryInteractions } from "@/components/event-entry-interactions";
import { MarkdownText } from "@/components/markdown-text";
import { SubmissionUploadForm } from "@/components/submission-upload-form";

function formatDate(iso: string | null, tz: string) {
  if (!iso) return "TBD";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: tz,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toUTCString();
  }
}

async function EventDetail({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [data, { supabase, user, profile }] = await Promise.all([
    getEventBySlug(slug),
    getAuthenticatedProfile(),
  ]);

  if (!data) {
    notFound();
  }

  const {
    event,
    isOpenWindow,
    isVotingWindow,
    scoring,
    criteria,
    submissions,
    feedbackBySubmission,
    results,
    specialAwards,
    awardWinners,
    revealedAuthors,
  } = data;

  const subById = new Map(submissions.map((s) => [s.id ?? "", s]));
  const authorBySub = new Map(
    revealedAuthors.map((a) => [a.submission_id, a.username]),
  );
  const awardById = new Map(specialAwards.map((a) => [a.id, a]));
  const isRevealed = revealedAuthors.length > 0 || results.length > 0;

  let myExisting: {
    title: string;
    synopsis: string;
    version: number;
    status: string;
  } | null = null;
  const myRatingBySub = new Map<string, number>();

  if (user && profile && !profile.deactivated_at) {
    const [{ data: mySubs }, { data: myVotes }] = await Promise.all([
      supabase.rpc("get_my_submissions"),
      supabase
        .from("reader_votes")
        .select("*")
        .eq("event_id", event.id),
    ]);
    const match = (mySubs ?? []).find((s) => s.event_id === event.id);
    if (match) {
      myExisting = {
        title: match.title,
        synopsis: match.synopsis,
        version: match.version,
        status: match.status,
      };
    }
    for (const v of (myVotes ?? []) as { submission_id: string; rating?: number }[]) {
      if (typeof v.rating === "number") {
        myRatingBySub.set(v.submission_id, v.rating);
      }
    }
  }

  const isActiveUser = Boolean(user && profile && !profile.deactivated_at);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{event.mode}</Badge>
          <Badge variant={event.status === "open" ? "success" : "secondary"}>
            {event.status.replaceAll("_", " ")}
          </Badge>
        </div>
        <h1 className="font-serif text-3xl tracking-tight sm:text-4xl">
          {event.title}
        </h1>
        {event.theme ? (
          <p className="text-neutral-300">Theme: {event.theme}</p>
        ) : null}
        {event.description ? (
          <p className="text-sm text-neutral-400">{event.description}</p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Schedule ({event.timezone})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-neutral-300">
            <div>Opens: {formatDate(event.opens_at, event.timezone)}</div>
            <div>Deadline: {formatDate(event.deadline_at, event.timezone)}</div>
            <div>Judging: {formatDate(event.judging_opens_at, event.timezone)} – {formatDate(event.judging_closes_at, event.timezone)}</div>
            <div>Voting: {formatDate(event.voting_opens_at, event.timezone)} – {formatDate(event.voting_closes_at, event.timezone)}</div>
            <div>Results: {formatDate(event.results_at, event.timezone)}</div>
            {event.min_words || event.max_words ? (
              <div className="pt-2 text-xs text-neutral-400">
                Word limits: {event.min_words ?? "None"} min / {event.max_words ?? "None"} max
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Judging Rubric</CardTitle>
            {scoring ? (
              <CardDescription>
                Judges {Math.round(Number(scoring.judge_weight) * 100)}% · Readers{" "}
                {Math.round(Number(scoring.reader_weight) * 100)}% ·{" "}
                {scoring.votes_per_member} vote(s) per member
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            {criteria.length === 0 ? (
              <p className="text-sm text-neutral-400">Criteria not configured yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {criteria.map((c) => (
                  <li key={c.id} className="flex items-center justify-between border-b border-neutral-800/70 pb-1.5 last:border-0">
                    <span>{c.name}</span>
                    <span className="font-mono text-neutral-300">{c.max_points} pts</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {specialAwards.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Special Awards ({specialAwards.length})</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {specialAwards.map((a) => (
              <div
                key={a.id}
                className="rounded-md border border-border px-3 py-2 text-sm"
              >
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span>{a.name}</span>
                  {a.is_peoples_choice ? (
                    <Badge variant="warning">Reader Vote</Badge>
                  ) : null}
                </div>
                {a.description ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {a.description}
                  </p>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {event.rules_markdown ? (
        <Card>
          <CardHeader>
            <CardTitle>Rules</CardTitle>
          </CardHeader>
          <CardContent>
            <MarkdownText content={event.rules_markdown} />
          </CardContent>
        </Card>
      ) : null}

      {isRevealed ? (
        <div className="space-y-4">
          {results.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Official Results</CardTitle>
                <CardDescription>
                  Derived from submitted judge evaluations and eligible reader votes.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {results.map((r) => {
                  const sub = subById.get(r.submission_id);
                  const author = authorBySub.get(r.submission_id);
                  return (
                    <div
                      key={r.submission_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-800 px-3 py-2.5 text-sm"
                    >
                      <div>
                        <span className="mr-2 font-bold text-amber-300">#{r.rank}</span>
                        <span className="font-medium text-white">
                          {sub?.title ?? r.submission_id}
                        </span>
                        {author ? (
                          <span className="ml-2 text-xs text-neutral-400">
                            by {author}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-neutral-300">
                        Judge {r.judge_contribution} · Reader {r.reader_contribution} ({r.reader_vote_count} votes) ·{" "}
                        <span className="font-semibold text-white">{r.final_score}</span>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          {awardWinners.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Special Awards</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {awardWinners.map((w) => {
                  const award = awardById.get(w.award_id);
                  const sub = subById.get(w.submission_id);
                  const author = authorBySub.get(w.submission_id);
                  return (
                    <div
                      key={w.id}
                      className="rounded-md border border-neutral-800 px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-amber-200">
                          {award?.name ?? "Special Award"}
                        </span>
                        <span>
                          {sub?.title ?? w.submission_id}
                          {author ? ` — ${author}` : ""}
                        </span>
                      </div>
                      {w.explanation ? (
                        <p className="mt-1 text-xs text-neutral-400">
                          {w.explanation}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {isOpenWindow ? (
        <Card>
          <CardHeader>
            <CardTitle>Submit Your Entry</CardTitle>
            <CardDescription>
              One entry per author. You may replace your PDF until the deadline.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!user || !profile ? (
              <p className="text-sm text-neutral-400">
                Please{" "}
                <Link href="/" className="underline text-white">
                  log in with Discord
                </Link>{" "}
                to submit an entry.
              </p>
            ) : profile.deactivated_at ? (
              <p className="text-sm text-amber-300">
                Your account is deactivated and cannot submit entries.
              </p>
            ) : (
              <SubmissionUploadForm
                eventId={event.id}
                maxPdfBytes={event.max_pdf_bytes}
                existingSubmission={myExisting}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {submissions.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Visible Entries ({submissions.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {submissions.map((s) =>
              s.id ? (
                <EventEntryInteractions
                  key={s.id}
                  slug={event.slug}
                  eventMode={event.mode}
                  submission={{
                    id: s.id,
                    entry_code: s.entry_code ?? "",
                    title: s.title ?? "",
                    synopsis: s.synopsis ?? "",
                    status: s.status ?? "approved",
                  }}
                  canVote={isActiveUser && isVotingWindow && s.status === "approved"}
                  myRating={myRatingBySub.get(s.id) ?? null}
                  canComment={isActiveUser}
                  feedback={feedbackBySubmission[s.id] ?? []}
                />
              ) : null,
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export default function EventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-6">
        <Link href="/events" className="text-sm text-neutral-400 hover:text-white">
          ← All Events
        </Link>
      </div>
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <EventDetail params={params} />
      </Suspense>
    </main>
  );
}
