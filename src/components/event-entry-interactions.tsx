"use client";

import { useActionState } from "react";
import {
  castVoteAction,
  postEventFeedbackAction,
  type VoteFeedbackState,
} from "@/features/voting/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ViewSubmissionPdfButton } from "@/components/view-submission-pdf-button";

export interface EntryFeedbackItem {
  id: string;
  body: string;
  createdAt: string;
  reviewerName: string | null;
}

interface EventEntryInteractionsProps {
  slug: string;
  eventMode: "anonymous" | "public";
  submission: {
    id: string;
    entry_code: string;
    title: string;
    synopsis: string;
    status: string;
  };
  canVote: boolean;
  myRating: number | null;
  canComment: boolean;
  feedback: EntryFeedbackItem[];
}

const INITIAL: VoteFeedbackState = { ok: false, message: null };

export function EventEntryInteractions({
  slug,
  eventMode,
  submission,
  canVote,
  myRating,
  canComment,
  feedback,
}: EventEntryInteractionsProps) {
  const [voteState, voteAction, votePending] = useActionState(
    castVoteAction,
    INITIAL,
  );
  const [fbState, fbAction, fbPending] = useActionState(
    postEventFeedbackAction,
    INITIAL,
  );

  return (
    <div className="space-y-4 rounded-md border border-neutral-800 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-medium text-neutral-100">
            <span className="mr-2 font-mono text-xs text-neutral-400">
              {submission.entry_code}
            </span>
            {submission.title}
          </div>
          {submission.synopsis ? (
            <p className="mt-1 text-xs text-neutral-400">
              {submission.synopsis}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{submission.status}</Badge>
          <ViewSubmissionPdfButton submissionId={submission.id} />

          {myRating !== null ? (
            <Badge variant="success">Rated {myRating}/10</Badge>
          ) : null}
          {canVote ? (
            <form action={voteAction} className="flex items-center gap-1.5">
              <input type="hidden" name="submissionId" value={submission.id} />
              <input type="hidden" name="slug" value={slug} />
              <Input
                name="rating"
                type="number"
                step="0.1"
                min="0"
                max="10"
                required
                defaultValue={myRating ?? ""}
                placeholder="0–10"
                className="h-8 w-20 text-xs"
              />
              <Button type="submit" size="sm" disabled={votePending}>
                {votePending ? "Saving..." : myRating !== null ? "Update" : "Rate"}
              </Button>
            </form>
          ) : null}
        </div>
      </div>

      {voteState.message ? (
        <div
          role={voteState.ok ? "status" : "alert"}
          className={
            voteState.ok
              ? "text-xs text-emerald-300"
              : "text-xs text-red-300"
          }
        >
          {voteState.message}
        </div>
      ) : null}

      {/* Feedback list */}
      {feedback.length > 0 ? (
        <div className="space-y-2 border-t border-neutral-800/80 pt-3">
          <div className="text-xs font-medium text-neutral-400">
            Feedback ({feedback.length})
          </div>
          {feedback.map((f) => (
            <div
              key={f.id}
              className="rounded border border-neutral-800/70 bg-neutral-950/60 px-3 py-2 text-xs text-neutral-300"
            >
              <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-500">
                <span>{f.reviewerName ?? "Anonymous Reader"}</span>
                <span>{new Date(f.createdAt).toLocaleDateString()}</span>
              </div>
              <p className="whitespace-pre-wrap">{f.body}</p>
            </div>
          ))}
        </div>
      ) : null}

      {canComment ? (
        <form action={fbAction} className="space-y-2 border-t border-neutral-800/80 pt-3">
          <input type="hidden" name="submissionId" value={submission.id} />
          <input type="hidden" name="mode" value={eventMode} />
          <input type="hidden" name="slug" value={slug} />
          <Textarea
            name="body"
            required
            maxLength={4000}
            rows={2}
            placeholder={
              eventMode === "anonymous"
                ? "Leave anonymous feedback (your identity is hidden from participants)..."
                : "Leave feedback on this entry..."
            }
            className="text-xs"
          />
          {fbState.message ? (
            <div
              role={fbState.ok ? "status" : "alert"}
              className={
                fbState.ok
                  ? "text-xs text-emerald-300"
                  : "text-xs text-red-300"
              }
            >
              {fbState.message}
            </div>
          ) : null}
          <Button type="submit" variant="outline" size="sm" disabled={fbPending}>
            {fbPending ? "Posting..." : "Post Feedback"}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
