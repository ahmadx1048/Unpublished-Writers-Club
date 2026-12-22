"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

export interface EvaluationActionState {
  ok: boolean;
  message: string | null;
}

const baseSchema = z.object({
  eventId: z.uuid(),
  submissionId: z.uuid(),
  comment: z.string().max(8000).default(""),
  submit: z.boolean(),
});

export async function saveEvaluationAction(
  _prevState: EvaluationActionState,
  formData: FormData,
): Promise<EvaluationActionState> {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) {
    return { ok: false, message: "You must be signed in with an active account." };
  }

  const parsed = baseSchema.safeParse({
    eventId: formData.get("eventId"),
    submissionId: formData.get("submissionId"),
    comment: String(formData.get("comment") ?? ""),
    submit: formData.get("intent") === "submit",
  });
  if (!parsed.success) {
    return { ok: false, message: "Invalid evaluation payload." };
  }

  const scores: { criterion_id: string; score: number }[] = [];
  for (const [key, val] of formData.entries()) {
    if (!key.startsWith("score_")) continue;
    const criterionId = key.slice("score_".length);
    if (!z.uuid().safeParse(criterionId).success) continue;
    const raw = String(val).trim();
    if (raw === "") continue;
    const num = Number.parseInt(raw, 10);
    if (!Number.isFinite(num) || num < 0) {
      return { ok: false, message: "Scores must be non-negative integers." };
    }
    scores.push({ criterion_id: criterionId, score: num });
  }

  const { error } = await supabase.rpc("save_evaluation", {
    p_event_id: parsed.data.eventId,
    p_submission_id: parsed.data.submissionId,
    p_comment: parsed.data.comment,
    p_scores: scores,
    p_submit: parsed.data.submit,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/judge/${parsed.data.eventId}`);
  revalidatePath("/judge");
  return {
    ok: true,
    message: parsed.data.submit
      ? "Evaluation submitted and locked."
      : "Draft saved.",
  };
}
