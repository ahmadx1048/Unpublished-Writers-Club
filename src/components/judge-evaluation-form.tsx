"use client";

import { useActionState } from "react";
import {
  saveEvaluationAction,
  type EvaluationActionState,
} from "@/features/judge/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Criterion {
  id: string;
  name: string;
  description: string;
  max_points: number;
}

interface JudgeEvaluationFormProps {
  eventId: string;
  submissionId: string;
  criteria: Criterion[];
  initialComment: string;
  initialScores: Record<string, number>;
  submittedAt: string | null;
  totalScore: number | null;
  isJudgingOpen: boolean;
}

const INITIAL_STATE: EvaluationActionState = { ok: false, message: null };

export function JudgeEvaluationForm({
  eventId,
  submissionId,
  criteria,
  initialComment,
  initialScores,
  submittedAt,
  totalScore,
  isJudgingOpen,
}: JudgeEvaluationFormProps) {
  const [state, formAction, isPending] = useActionState(
    saveEvaluationAction,
    INITIAL_STATE,
  );

  const isLocked = Boolean(submittedAt) || !isJudgingOpen;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="submissionId" value={submissionId} />

      {submittedAt ? (
        <div className="rounded-md border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
          Submitted &amp; locked (Total: {totalScore ?? 0} / 100) on{" "}
          {new Date(submittedAt).toLocaleString()}
        </div>
      ) : null}

      {state.message ? (
        <div
          role={state.ok ? "status" : "alert"}
          className={
            state.ok
              ? "rounded-md border border-emerald-700/50 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200"
              : "rounded-md border border-red-700/50 bg-red-950/40 px-3 py-2 text-xs text-red-200"
          }
        >
          {state.message}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {criteria.map((c) => (
          <div key={c.id} className="space-y-1">
            <Label htmlFor={`score_${submissionId}_${c.id}`} className="text-xs">
              {c.name} (0–{c.max_points})
            </Label>
            <Input
              id={`score_${submissionId}_${c.id}`}
              name={`score_${c.id}`}
              type="number"
              min={0}
              max={c.max_points}
              disabled={isLocked}
              defaultValue={initialScores[c.id] ?? ""}
              placeholder={`max ${c.max_points}`}
              className="h-8 text-sm"
            />
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`comment_${submissionId}`} className="text-xs">
          Written Evaluation Comments
        </Label>
        <Textarea
          id={`comment_${submissionId}`}
          name="comment"
          disabled={isLocked}
          defaultValue={initialComment}
          placeholder="Constructive feedback for the author (shown post-reveal without your name)..."
          rows={3}
        />
      </div>

      {!isLocked ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            name="intent"
            value="draft"
            variant="outline"
            size="sm"
            disabled={isPending}
          >
            {isPending ? "Saving..." : "Save Draft"}
          </Button>
          <Button
            type="submit"
            name="intent"
            value="submit"
            size="sm"
            disabled={isPending}
          >
            {isPending ? "Submitting..." : "Submit Final Evaluation"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
