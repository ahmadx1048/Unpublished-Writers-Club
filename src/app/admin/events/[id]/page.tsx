import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  approveResultsAction,
  assignJudgeAction,
  assignSpecialAwardWinnerAction,
  calculateResultsAction,
  createHallEntryAction,
  deleteSpecialAwardAction,
  freezeScoringAction,
  publishHallEntryAction,
  publishResultsAction,
  removeJudgeAction,
  replaceCriteriaAction,
  reviewSubmissionAction,
  transitionEventStatusAction,
  updateEventAction,
  updateScoringAction,
  upsertSpecialAwardAction,
} from "@/features/admin/actions";
import { getAdminEventDetail } from "@/features/admin/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ViewSubmissionPdfButton } from "@/components/view-submission-pdf-button";

function toDatetimeLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 16);
}

const DEFAULT_CRITERIA_JSON = JSON.stringify(
  [
    { name: "Creativity & Originality", max_points: 25, sort_order: 1 },
    { name: "Writing Style & Language", max_points: 15, sort_order: 2 },
    { name: "Plot & Storytelling", max_points: 20, sort_order: 3 },
    { name: "Character Development", max_points: 10, sort_order: 4 },
    { name: "Theme Interpretation", max_points: 30, sort_order: 5 },
  ],
  null,
  2,
);

async function AdminEventContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getAdminEventDetail(id);
  if (!detail) notFound();

  const {
    event,
    scoring,
    criteria,
    judges,
    eligibleMembers,
    submissions,
    results,
    specialAwards,
    awardWinners,
    hallEntries,
  } = detail;

  const subById = new Map(
    submissions.map((s) => [s.id ?? "", s]),
  );
  const awardById = new Map(specialAwards.map((a) => [a.id, a]));
  const approvedSubmissions = submissions.filter((s) => s.status === "approved");

  const criteriaJson =
    criteria.length > 0
      ? JSON.stringify(
          criteria.map((c) => ({
            name: c.name,
            description: c.description,
            max_points: c.max_points,
            sort_order: c.sort_order,
          })),
          null,
          2,
        )
      : DEFAULT_CRITERIA_JSON;

  const isFrozen = Boolean(event.scoring_frozen_at);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{event.mode}</Badge>
            <Badge variant={event.status === "open" ? "success" : "secondary"}>
              {event.status.replaceAll("_", " ")}
            </Badge>
            {isFrozen ? <Badge variant="warning">scoring frozen</Badge> : null}
          </div>
          <h1 className="mt-2 font-serif text-3xl tracking-tight">
            {event.title}
          </h1>
          <p className="text-xs text-neutral-400">
            Public URL: /events/{event.slug}
          </p>
        </div>

        <Link href={`/events/${event.slug}`}>
          <Button variant="outline" size="sm">
            View Public Page
          </Button>
        </Link>
      </div>

      {/* Lifecycle Transitions */}
      <Card>
        <CardHeader>
          <CardTitle>Lifecycle Transition</CardTitle>
          <CardDescription>
            Database enforces valid state edges, date gates, and auto-freezes scoring on open.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={transitionEventStatusAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="eventId" value={event.id} />
            <div className="space-y-1.5">
              <Label htmlFor="targetStatus">Target Status</Label>
              <select
                id="targetStatus"
                name="targetStatus"
                defaultValue={event.status}
                className="flex h-9 rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100"
              >
                <option value="open">open</option>
                <option value="submission_closed">submission_closed</option>
                <option value="judging">judging</option>
                <option value="voting">voting</option>
                <option value="results_pending">results_pending</option>
                <option value="archived">archived</option>
                <option value="cancelled">cancelled</option>
              </select>
            </div>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="tr-reason">Reason (required for cancel)</Label>
              <Input id="tr-reason" name="reason" placeholder="Optional audit note" />
            </div>
            <Button type="submit">Transition Status</Button>
          </form>
        </CardContent>
      </Card>

      {/* Schedule & Metadata */}
      <Card>
        <CardHeader>
          <CardTitle>Event Details & Schedule (UTC)</CardTitle>
          <CardDescription>
            Event mode ({event.mode}) is immutable after draft/activity. Passed dates cannot be moved backward.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateEventAction} className="space-y-4">
            <input type="hidden" name="eventId" value={event.id} />
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="u-title">Title</Label>
                <Input id="u-title" name="title" defaultValue={event.title} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-theme">Theme</Label>
                <Input id="u-theme" name="theme" defaultValue={event.theme ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-tz">Timezone</Label>
                <Input id="u-tz" name="timezone" defaultValue={event.timezone} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="u-minw">Min Words (optional)</Label>
                <Input id="u-minw" name="minWords" type="number" defaultValue={event.min_words ?? ""} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-maxw">Max Words (optional)</Label>
                <Input id="u-maxw" name="maxWords" type="number" defaultValue={event.max_words ?? ""} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="u-opens">Opens At</Label>
                <Input id="u-opens" name="opensAt" type="datetime-local" defaultValue={toDatetimeLocal(event.opens_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-deadline">Deadline At</Label>
                <Input id="u-deadline" name="deadlineAt" type="datetime-local" defaultValue={toDatetimeLocal(event.deadline_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-jopen">Judging Opens</Label>
                <Input id="u-jopen" name="judgingOpensAt" type="datetime-local" defaultValue={toDatetimeLocal(event.judging_opens_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-jclose">Judging Closes</Label>
                <Input id="u-jclose" name="judgingClosesAt" type="datetime-local" defaultValue={toDatetimeLocal(event.judging_closes_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-vopen">Voting Opens</Label>
                <Input id="u-vopen" name="votingOpensAt" type="datetime-local" defaultValue={toDatetimeLocal(event.voting_opens_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-vclose">Voting Closes</Label>
                <Input id="u-vclose" name="votingClosesAt" type="datetime-local" defaultValue={toDatetimeLocal(event.voting_closes_at)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="u-res">Results Reveal At</Label>
                <Input id="u-res" name="resultsAt" type="datetime-local" defaultValue={toDatetimeLocal(event.results_at)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="u-desc">Description</Label>
              <Textarea id="u-desc" name="description" defaultValue={event.description} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="u-rules">Rules (Markdown)</Label>
              <Textarea id="u-rules" name="rulesMarkdown" defaultValue={event.rules_markdown} />
            </div>

            <Button type="submit">Save Event Details</Button>
          </form>
        </CardContent>
      </Card>

      {/* Scoring & Rubric */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Scoring Weights</CardTitle>
            <CardDescription>
              {isFrozen ? "Locked (frozen)." : "Editable while in draft."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form action={updateScoringAction} className="space-y-3">
              <input type="hidden" name="eventId" value={event.id} />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="s-jw">Judge Weight</Label>
                  <Input
                    id="s-jw"
                    name="judgeWeight"
                    type="number"
                    step="0.05"
                    disabled={isFrozen}
                    defaultValue={scoring?.judge_weight ?? 0.7}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-rw">Reader Weight</Label>
                  <Input
                    id="s-rw"
                    name="readerWeight"
                    type="number"
                    step="0.05"
                    disabled={isFrozen}
                    defaultValue={scoring?.reader_weight ?? 0.3}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="s-vpm">Votes / Member</Label>
                  <Input
                    id="s-vpm"
                    name="votesPerMember"
                    type="number"
                    min={1}
                    disabled={isFrozen}
                    defaultValue={scoring?.votes_per_member ?? 1}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-tb">Tie-Break Mode</Label>
                  <select
                    id="s-tb"
                    name="tieBreakMode"
                    disabled={isFrozen}
                    defaultValue={scoring?.tie_break_mode ?? "shared_rank"}
                    className="flex h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100 disabled:opacity-50"
                  >
                    <option value="shared_rank">shared_rank</option>
                    <option value="criteria_priority">criteria_priority</option>
                  </select>
                </div>
              </div>
              {!isFrozen ? <Button type="submit" size="sm">Save Scoring</Button> : null}
            </form>

            {!isFrozen ? (
              <form action={freezeScoringAction}>
                <input type="hidden" name="eventId" value={event.id} />
                <Button type="submit" variant="outline" size="sm">
                  Freeze Scoring Config Now
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Evaluation Criteria (must sum to 100)</CardTitle>
            <CardDescription>
              {isFrozen ? "Locked (frozen)." : "JSON array of criteria."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={replaceCriteriaAction} className="space-y-3">
              <input type="hidden" name="eventId" value={event.id} />
              <Textarea
                name="criteriaJson"
                rows={8}
                disabled={isFrozen}
                defaultValue={criteriaJson}
                className="font-mono text-xs"
              />
              {!isFrozen ? <Button type="submit" size="sm">Save Criteria</Button> : null}
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Judges */}
      <Card>
        <CardHeader>
          <CardTitle>Event Judges ({judges.filter((j) => !j.removed_at).length} active)</CardTitle>
          <CardDescription>
            Admins cannot be assigned as judges. Self-assignment and self-removal are blocked.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={assignJudgeAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="eventId" value={event.id} />
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label htmlFor="j-select">Assign Active Member</Label>
              <select
                id="j-select"
                name="judgeId"
                className="flex h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100"
              >
                {eligibleMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.username}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" size="sm">Assign Judge</Button>
          </form>

          {judges.length > 0 ? (
            <div className="space-y-2">
              {judges.map((j) => (
                <div
                  key={j.judge_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-neutral-800 p-3 text-sm"
                >
                  <div>
                    <span className="font-medium">{j.username}</span>
                    {j.removed_at ? (
                      <span className="ml-2 text-xs text-red-300">
                        Removed ({j.remove_reason})
                      </span>
                    ) : null}
                  </div>
                  {!j.removed_at ? (
                    <form action={removeJudgeAction} className="flex items-center gap-2">
                      <input type="hidden" name="eventId" value={event.id} />
                      <input type="hidden" name="judgeId" value={j.judge_id} />
                      <Input
                        name="reason"
                        required
                        minLength={5}
                        placeholder="Removal reason (>=5 chars)"
                        className="h-8 w-full text-xs sm:w-48"
                      />
                      <Button type="submit" variant="destructive" size="sm">
                        Remove
                      </Button>
                    </form>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Anonymous PDF Review Queue */}
      <Card>
        <CardHeader>
          <CardTitle>Submission Review Queue ({submissions.length})</CardTitle>
          <CardDescription>
            Inspect sanitized PDFs for rule/anonymity compliance before approving for judges. Author identities are never shown here.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {submissions.length === 0 ? (
            <p className="text-sm text-neutral-400">No submissions yet.</p>
          ) : (
            submissions.map((s) => (
              <div
                key={s.id}
                className="space-y-3 rounded-md border border-neutral-800 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="mr-2 font-mono text-xs text-neutral-400">
                      {s.entry_code}
                    </span>
                    <span className="font-medium">{s.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        s.status === "approved"
                          ? "success"
                          : s.status === "rejected" || s.status === "disqualified"
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {s.status}
                    </Badge>
                    <ViewSubmissionPdfButton submissionId={s.id} />
                  </div>
                </div>

                {s.synopsis ? (
                  <p className="text-xs text-neutral-400">{s.synopsis}</p>
                ) : null}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <form action={reviewSubmissionAction} className="flex items-center gap-2">
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="submissionId" value={s.id} />
                    <input type="hidden" name="decision" value="approved" />
                    <Input
                      name="wordCountChecked"
                      type="number"
                      min={0}
                      placeholder="Checked words"
                      defaultValue={s.word_count_checked ?? ""}
                      className="h-8 w-32 text-xs"
                    />
                    <Button type="submit" size="sm">Approve</Button>
                  </form>

                  <form action={reviewSubmissionAction} className="flex items-center gap-2">
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="submissionId" value={s.id} />
                    <input type="hidden" name="decision" value="rejected" />
                    <Input
                      name="reason"
                      required
                      minLength={5}
                      placeholder="Rejection reason (>=5 chars)"
                      className="h-8 w-full text-xs sm:w-56"
                    />
                    <Button type="submit" variant="outline" size="sm">
                      Reject
                    </Button>
                  </form>

                  <form action={reviewSubmissionAction} className="flex items-center gap-2">
                    <input type="hidden" name="eventId" value={event.id} />
                    <input type="hidden" name="submissionId" value={s.id} />
                    <input type="hidden" name="decision" value="disqualified" />
                    <Input
                      name="reason"
                      required
                      minLength={5}
                      placeholder="DQ reason (>=5 chars)"
                      className="h-8 w-full text-xs sm:w-48"
                    />
                    <Button type="submit" variant="destructive" size="sm">
                      Disqualify
                    </Button>
                  </form>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Results Calculation, Approval & Publication */}
      <Card>
        <CardHeader>
          <CardTitle>Results &amp; Publication Gate</CardTitle>
          <CardDescription>
            Transition event to results_pending after judging &amp; voting close, then calculate, review/approve, and publish. Guests still cannot see results until results_at has passed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <form action={calculateResultsAction}>
              <input type="hidden" name="eventId" value={event.id} />
              <Button type="submit" variant="outline" size="sm">
                1. Calculate Results
              </Button>
            </form>
            <form action={approveResultsAction}>
              <input type="hidden" name="eventId" value={event.id} />
              <Button type="submit" variant="outline" size="sm">
                2. Approve Results
              </Button>
            </form>
            <form action={publishResultsAction}>
              <input type="hidden" name="eventId" value={event.id} />
              <Button type="submit" size="sm">
                3. Publish Results
              </Button>
            </form>
          </div>

          <div className="text-xs text-neutral-400">
            Approved: {event.results_approved_at ? new Date(event.results_approved_at).toLocaleString() : "No"} · Published: {event.published_at ? new Date(event.published_at).toLocaleString() : "No"}
          </div>

          {results.length > 0 ? (
            <div className="space-y-2">
              {results.map((r) => {
                const sub = subById.get(r.submission_id);
                return (
                  <div
                    key={r.submission_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-800 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="mr-2 font-bold text-white">#{r.rank}</span>
                      <span className="mr-2 font-mono text-neutral-400">{sub?.entry_code}</span>
                      <span>{sub?.title ?? r.submission_id}</span>
                    </div>
                    <div className="text-neutral-300">
                      Judge {r.judge_average} ({r.judge_eval_count} evals) · Votes {r.reader_vote_count} ·{" "}
                      <span className="font-semibold text-white">Final {r.final_score}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Special Awards & Hall of Unwritten */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Special Awards</CardTitle>
            <CardDescription>
              People&apos;s Choice is calculated automatically; judged awards are assigned by admins.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form action={upsertSpecialAwardAction} className="space-y-2">
              <input type="hidden" name="eventId" value={event.id} />
              <div className="grid grid-cols-2 gap-2">
                <Input name="name" required placeholder="The Mastermind" className="h-8 text-xs" />
                <Input name="slug" required placeholder="mastermind" pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$" className="h-8 text-xs" />
              </div>
              <Input name="description" placeholder="Best Plot Twist" className="h-8 text-xs" />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-neutral-300">
                  <input type="checkbox" name="isPeoplesChoice" /> People&apos;s Choice (auto)
                </label>
                <Button type="submit" size="sm" variant="outline">Add Award</Button>
              </div>
            </form>

            {specialAwards.length > 0 ? (
              <div className="space-y-2 border-t border-border pt-3">
                <div className="text-xs font-medium text-muted-foreground">
                  Configured Awards ({specialAwards.length})
                </div>
                {specialAwards.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-foreground">{a.name}</span>{" "}
                      <span className="font-mono text-muted-foreground">({a.slug})</span>
                      {a.is_peoples_choice ? (
                        <Badge variant="warning" className="ml-2">
                          auto
                        </Badge>
                      ) : null}
                      {a.description ? (
                        <div className="mt-0.5 text-muted-foreground">
                          {a.description}
                        </div>
                      ) : null}
                    </div>
                    <form action={deleteSpecialAwardAction}>
                      <input type="hidden" name="eventId" value={event.id} />
                      <input type="hidden" name="awardId" value={a.id} />
                      <Button type="submit" variant="destructive" size="sm">
                        Remove
                      </Button>
                    </form>
                  </div>
                ))}
              </div>
            ) : null}

            {specialAwards.filter((a) => !a.is_peoples_choice).length > 0 && approvedSubmissions.length > 0 ? (
              <form action={assignSpecialAwardWinnerAction} className="space-y-2 border-t border-neutral-800 pt-3">
                <input type="hidden" name="eventId" value={event.id} />
                <div className="grid grid-cols-2 gap-2">
                  <select name="awardId" className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs">
                    {specialAwards.filter((a) => !a.is_peoples_choice).map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                  <select name="submissionId" className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs">
                    {approvedSubmissions.map((s) => (
                      <option key={s.id} value={s.id ?? ""}>{s.entry_code} — {s.title}</option>
                    ))}
                  </select>
                </div>
                <Input name="explanation" placeholder="Reason / citation" className="h-8 text-xs" />
                <Button type="submit" size="sm">Assign Winner</Button>
              </form>
            ) : null}

            {awardWinners.length > 0 ? (
              <div className="space-y-1.5 border-t border-neutral-800 pt-3 text-xs">
                {awardWinners.map((w) => (
                  <div key={w.id} className="flex justify-between text-neutral-300">
                    <span>{awardById.get(w.award_id)?.name}</span>
                    <span className="font-mono">{subById.get(w.submission_id)?.entry_code}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hall of Unwritten Nominations</CardTitle>
            <CardDescription>
              Nominate winners/Top 10. Authors must grant consent before publication.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {approvedSubmissions.length > 0 ? (
              <form action={createHallEntryAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="eventId" value={event.id} />
                <select name="submissionId" className="h-8 flex-1 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs">
                  {approvedSubmissions.map((s) => (
                    <option key={s.id} value={s.id ?? ""}>{s.entry_code} — {s.title}</option>
                  ))}
                </select>
                <select name="tier" className="h-8 rounded border border-neutral-700 bg-neutral-950 px-2 text-xs">
                  <option value="champion">champion</option>
                  <option value="runner_up">runner_up</option>
                  <option value="third">third</option>
                  <option value="top_10">top_10</option>
                  <option value="special_award">special_award</option>
                </select>
                <Button type="submit" size="sm" variant="outline">Nominate</Button>
              </form>
            ) : null}

            {hallEntries.length > 0 ? (
              <div className="space-y-2 border-t border-neutral-800 pt-3">
                {hallEntries.map((he) => (
                  <div key={he.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-800 px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono text-neutral-400">{subById.get(he.submission_id)?.entry_code}</span>{" "}
                      <span>({he.recognition_tier})</span> ·{" "}
                      <Badge variant={he.consent_status === "granted" ? "success" : "secondary"}>
                        {he.consent_status}
                      </Badge>
                    </div>
                    {he.consent_status === "granted" && !he.published_at ? (
                      <form action={publishHallEntryAction}>
                        <input type="hidden" name="eventId" value={event.id} />
                        <input type="hidden" name="hallEntryId" value={he.id} />
                        <Button type="submit" size="sm">Publish to Hall</Button>
                      </form>
                    ) : he.published_at ? (
                      <Badge variant="success">Published</Badge>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AdminEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="mb-6">
        <Link href="/admin" className="text-sm text-neutral-400 hover:text-white">
          ← Admin Dashboard
        </Link>
      </div>
      <Suspense
        fallback={
          <div className="h-64 w-full animate-pulse rounded-lg bg-neutral-900" />
        }
      >
        <AdminEventContent params={params} />
      </Suspense>
    </main>
  );
}
