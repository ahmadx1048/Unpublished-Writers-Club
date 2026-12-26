"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

export interface VoteFeedbackState {
  ok: boolean;
  message: string | null;
}

export async function castVoteAction(
  _prevState: VoteFeedbackState,
  formData: FormData,
): Promise<VoteFeedbackState> {
  const submissionId = z.uuid().safeParse(formData.get("submissionId"));
  const slug = z.string().trim().min(1).safeParse(formData.get("slug"));
  const ratingRaw = Number.parseFloat(String(formData.get("rating") ?? ""));
  if (
    !submissionId.success ||
    !slug.success ||
    !Number.isFinite(ratingRaw) ||
    ratingRaw < 0 ||
    ratingRaw > 10
  ) {
    return { ok: false, message: "Enter a rating between 0 and 10." };
  }

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) {
    return { ok: false, message: "You must be signed in with an active account." };
  }

  const { error } = await supabase.rpc(
    "rate_submission" as never,
    {
      p_submission_id: submissionId.data,
      p_rating: Math.round(ratingRaw * 100) / 100,
    } as never,
  );

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/events/${slug.data}`);
  return { ok: true, message: "Rating saved!" };
}

export async function postEventFeedbackAction(
  _prevState: VoteFeedbackState,
  formData: FormData,
): Promise<VoteFeedbackState> {
  const submissionId = z.uuid().safeParse(formData.get("submissionId"));
  const mode = z.enum(["anonymous", "public"]).safeParse(formData.get("mode"));
  const body = z.string().trim().min(1).max(4000).safeParse(formData.get("body"));
  const slug = z.string().trim().min(1).safeParse(formData.get("slug"));

  if (!submissionId.success || !mode.success || !body.success || !slug.success) {
    return { ok: false, message: "Please enter feedback (1–4000 characters)." };
  }

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) {
    return { ok: false, message: "You must be signed in with an active account." };
  }

  const { error } =
    mode.data === "anonymous"
      ? await supabase.rpc("post_anonymous_feedback", {
          p_submission_id: submissionId.data,
          p_body: body.data,
        })
      : await supabase.rpc("post_public_feedback", {
          p_story_id: null as unknown as string,
          p_submission_id: submissionId.data,
          p_body: body.data,
        });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath(`/events/${slug.data}`);
  return { ok: true, message: "Feedback posted." };
}
