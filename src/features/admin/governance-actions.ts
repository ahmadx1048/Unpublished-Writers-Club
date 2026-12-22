"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkAdminAction } from "@/features/admin/auth";
import type { Database } from "@/types/database";

type StoryStatus = Database["public"]["Enums"]["story_status"];
type FeedbackStatus = Database["public"]["Enums"]["feedback_status"];

export interface LookupState {
  ok: boolean;
  message: string | null;
  result?: { profile_id: string; username: string } | null;
}

export async function moderateStoryAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const storyId = z.uuid().safeParse(formData.get("storyId"));
  const decision = z.enum(["published", "rejected"]).safeParse(formData.get("decision"));
  if (!storyId.success || !decision.success) return;

  const reason = String(formData.get("reason") ?? "").trim() || undefined;
  await ctx.supabase.rpc("admin_moderate_story", {
    p_story_id: storyId.data,
    p_decision: decision.data as StoryStatus,
    p_reason: reason,
  });

  revalidatePath("/admin/governance");
  revalidatePath("/stories");
  revalidatePath("/my/stories");
}

export async function moderateFeedbackAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const feedbackId = z.uuid().safeParse(formData.get("feedbackId"));
  const isAnonymous = formData.get("isAnonymous") === "true";
  const status = z
    .enum(["visible", "flagged", "hidden", "deleted"])
    .safeParse(formData.get("status"));
  const reason = z.string().trim().min(5).safeParse(formData.get("reason"));
  if (!feedbackId.success || !status.success || !reason.success) return;

  await ctx.supabase.rpc("admin_moderate_feedback", {
    p_is_anonymous: isAnonymous,
    p_feedback_id: feedbackId.data,
    p_status: status.data as FeedbackStatus,
    p_reason: reason.data,
  });

  revalidatePath("/admin/governance");
}

export async function lookupIdentityAction(
  _prevState: LookupState,
  formData: FormData,
): Promise<LookupState> {
  const ctx = await checkAdminAction();
  if (!ctx) {
    return { ok: false, message: "Forbidden." };
  }

  const lookupType = z
    .enum(["submission_owner", "feedback_owner"])
    .safeParse(formData.get("lookupType"));
  const targetId = z.uuid().safeParse(formData.get("targetId"));
  const reason = z.string().trim().min(10).safeParse(formData.get("reason"));

  if (!lookupType.success || !targetId.success || !reason.success) {
    return {
      ok: false,
      message: "Valid target UUID and a reason (>=10 chars) are required.",
    };
  }

  const { data, error } =
    lookupType.data === "submission_owner"
      ? await ctx.supabase.rpc("admin_lookup_submission_owner", {
          p_submission_id: targetId.data,
          p_reason: reason.data,
        })
      : await ctx.supabase.rpc("admin_lookup_feedback_owner", {
          p_feedback_id: targetId.data,
          p_reason: reason.data,
        });

  if (error || !Array.isArray(data) || data.length === 0) {
    return { ok: false, message: error?.message ?? "Identity not found." };
  }

  revalidatePath("/admin/governance");
  return {
    ok: true,
    message: "Audited lookup completed and logged.",
    result: {
      profile_id: data[0].profile_id,
      username: data[0].username,
    },
  };
}
