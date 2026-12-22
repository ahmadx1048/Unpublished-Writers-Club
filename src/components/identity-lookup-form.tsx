"use client";

import { useActionState } from "react";
import {
  lookupIdentityAction,
  type LookupState,
} from "@/features/admin/governance-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const INITIAL: LookupState = { ok: false, message: null, result: null };

export function IdentityLookupForm() {
  const [state, formAction, isPending] = useActionState(
    lookupIdentityAction,
    INITIAL,
  );

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="lk-type">Target Type</Label>
          <select
            id="lk-type"
            name="lookupType"
            className="flex h-9 w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100"
          >
            <option value="submission_owner">Submission Author</option>
            <option value="feedback_owner">Anonymous Feedback Reviewer</option>
          </select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="lk-id">Submission or Feedback UUID</Label>
          <Input
            id="lk-id"
            name="targetId"
            required
            placeholder="00000000-0000-0000-0000-000000000000"
            className="font-mono text-xs"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="lk-reason">
          Moderation / Abuse Justification (min 10 chars, permanently audited)
        </Label>
        <Input
          id="lk-reason"
          name="reason"
          required
          minLength={10}
          placeholder="e.g. Investigating plagiarism / harassment report"
        />
      </div>

      {state.message ? (
        <div
          role={state.ok ? "status" : "alert"}
          className={
            state.ok
              ? "rounded border border-amber-700/50 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"
              : "rounded border border-red-700/50 bg-red-950/40 px-3 py-2 text-xs text-red-200"
          }
        >
          {state.message}
          {state.result ? (
            <div className="mt-1 font-mono text-white">
              Revealed: {state.result.username} ({state.result.profile_id})
            </div>
          ) : null}
        </div>
      ) : null}

      <Button type="submit" variant="destructive" size="sm" disabled={isPending}>
        {isPending ? "Looking up..." : "Perform Audited Identity Lookup"}
      </Button>
    </form>
  );
}
