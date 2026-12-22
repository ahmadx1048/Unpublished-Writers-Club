"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkAdminAction } from "@/features/admin/auth";
import type { Database } from "@/types/database";

type EventStatus = Database["public"]["Enums"]["event_status"];
type SubmissionStatus = Database["public"]["Enums"]["submission_status"];
type TieBreakMode = Database["public"]["Enums"]["tie_break_mode"];
type UserRole = Database["public"]["Enums"]["user_role"];
type HallRecognitionTier = Database["public"]["Enums"]["hall_recognition_tier"];

const createEventSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(3).max(160),
  mode: z.enum(["anonymous", "public"]),
  theme: z.string().trim().max(160).optional(),
  description: z.string().trim().max(4000).optional(),
  rulesMarkdown: z.string().trim().max(16000).optional(),
  timezone: z.string().trim().min(1).max(64).default("UTC"),
});

export async function createEventAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const parsed = createEventSchema.safeParse({
    slug: formData.get("slug"),
    title: formData.get("title"),
    mode: formData.get("mode"),
    theme: formData.get("theme") || undefined,
    description: formData.get("description") || undefined,
    rulesMarkdown: formData.get("rulesMarkdown") || undefined,
    timezone: formData.get("timezone") || "UTC",
  });
  if (!parsed.success) return;

  const { data: eventId, error } = await ctx.supabase.rpc("admin_create_event", {
    p_slug: parsed.data.slug,
    p_title: parsed.data.title,
    p_mode: parsed.data.mode,
    p_theme: parsed.data.theme,
    p_description: parsed.data.description ?? "",
    p_rules_markdown: parsed.data.rulesMarkdown ?? "",
    p_timezone: parsed.data.timezone,
  });

  if (error || !eventId) return;

  revalidatePath("/admin");
  revalidatePath("/events");
  redirect(`/admin/events/${eventId}`);
}

function toIsoOrNull(val: FormDataEntryValue | null): string {
  if (typeof val !== "string" || !val.trim()) return null as unknown as string;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? (null as unknown as string) : d.toISOString();
}

export async function updateEventAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const title = z.string().trim().min(3).max(160).safeParse(formData.get("title"));
  if (!eventId.success || !title.success) return;

  const minWordsRaw = formData.get("minWords");
  const maxWordsRaw = formData.get("maxWords");
  const minWords =
    typeof minWordsRaw === "string" && minWordsRaw.trim()
      ? Number.parseInt(minWordsRaw, 10)
      : (null as unknown as number);
  const maxWords =
    typeof maxWordsRaw === "string" && maxWordsRaw.trim()
      ? Number.parseInt(maxWordsRaw, 10)
      : (null as unknown as number);

  await ctx.supabase.rpc("admin_update_event", {
    p_event_id: eventId.data,
    p_title: title.data,
    p_theme: String(formData.get("theme") ?? ""),
    p_description: String(formData.get("description") ?? ""),
    p_rules_markdown: String(formData.get("rulesMarkdown") ?? ""),
    p_min_words: minWords,
    p_max_words: maxWords,
    p_timezone: String(formData.get("timezone") || "UTC"),
    p_opens_at: toIsoOrNull(formData.get("opensAt")),
    p_deadline_at: toIsoOrNull(formData.get("deadlineAt")),
    p_judging_opens_at: toIsoOrNull(formData.get("judgingOpensAt")),
    p_judging_closes_at: toIsoOrNull(formData.get("judgingClosesAt")),
    p_voting_opens_at: toIsoOrNull(formData.get("votingOpensAt")),
    p_voting_closes_at: toIsoOrNull(formData.get("votingClosesAt")),
    p_results_at: toIsoOrNull(formData.get("resultsAt")),
    p_reason: String(formData.get("reason") || "") || undefined,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/events");
}

export async function updateScoringAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const judgeWeight = Number.parseFloat(String(formData.get("judgeWeight") ?? "0.7"));
  const readerWeight = Number.parseFloat(String(formData.get("readerWeight") ?? "0.3"));
  const votesPerMember = Number.parseInt(String(formData.get("votesPerMember") ?? "1"), 10);
  const tieBreakMode = String(formData.get("tieBreakMode") ?? "shared_rank") as TieBreakMode;

  if (!eventId.success) return;

  await ctx.supabase.rpc("admin_set_event_scoring", {
    p_event_id: eventId.data,
    p_judge_weight: judgeWeight,
    p_reader_weight: readerWeight,
    p_votes_per_member: votesPerMember,
    p_tie_break_mode: tieBreakMode,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function replaceCriteriaAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const rawJson = String(formData.get("criteriaJson") ?? "[]");
  if (!eventId.success) return;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    return;
  }

  const criteriaSchema = z.array(
    z.object({
      name: z.string().trim().min(1).max(80),
      description: z.string().trim().max(500).optional(),
      max_points: z.number().int().min(1).max(100),
      sort_order: z.number().int().min(0),
    }),
  );
  const criteria = criteriaSchema.safeParse(parsedJson);
  if (!criteria.success) return;

  await ctx.supabase.rpc("admin_replace_criteria", {
    p_event_id: eventId.data,
    p_criteria: criteria.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function freezeScoringAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  if (!eventId.success) return;

  await ctx.supabase.rpc("admin_freeze_scoring", {
    p_event_id: eventId.data,
    p_reason: "Frozen by admin",
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function transitionEventStatusAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const target = z
    .enum([
      "draft",
      "open",
      "submission_closed",
      "judging",
      "voting",
      "results_pending",
      "archived",
      "cancelled",
    ])
    .safeParse(formData.get("targetStatus"));

  if (!eventId.success || !target.success) return;

  await ctx.supabase.rpc("admin_transition_event_status", {
    p_event_id: eventId.data,
    p_target: target.data as EventStatus,
    p_reason: String(formData.get("reason") || "") || undefined,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/events");
}

export async function assignJudgeAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const judgeId = z.uuid().safeParse(formData.get("judgeId"));
  if (!eventId.success || !judgeId.success) return;

  await ctx.supabase.rpc("admin_assign_judge", {
    p_event_id: eventId.data,
    p_judge_id: judgeId.data,
    p_reason: String(formData.get("reason") || "Assigned via admin console"),
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function removeJudgeAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const judgeId = z.uuid().safeParse(formData.get("judgeId"));
  const reason = z.string().trim().min(5).safeParse(formData.get("reason"));
  if (!eventId.success || !judgeId.success || !reason.success) return;

  await ctx.supabase.rpc("admin_remove_judge", {
    p_event_id: eventId.data,
    p_judge_id: judgeId.data,
    p_reason: reason.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function reviewSubmissionAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const submissionId = z.uuid().safeParse(formData.get("submissionId"));
  const decision = z
    .enum(["approved", "rejected", "disqualified"])
    .safeParse(formData.get("decision"));
  if (!eventId.success || !submissionId.success || !decision.success) return;

  const reason = String(formData.get("reason") ?? "").trim() || undefined;
  const wordCountRaw = String(formData.get("wordCountChecked") ?? "").trim();
  const wordCountChecked = wordCountRaw
    ? Number.parseInt(wordCountRaw, 10)
    : undefined;

  await ctx.supabase.rpc("admin_review_submission", {
    p_submission_id: submissionId.data,
    p_decision: decision.data as SubmissionStatus,
    p_reason: reason,
    p_word_count_checked: Number.isFinite(wordCountChecked)
      ? wordCountChecked
      : undefined,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/my/submissions");
  revalidatePath("/events");
}

export async function setUserRoleAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const targetId = z.uuid().safeParse(formData.get("targetId"));
  const newRole = z.enum(["member", "admin"]).safeParse(formData.get("newRole"));
  const reason = z.string().trim().min(5).safeParse(formData.get("reason"));
  if (!targetId.success || !newRole.success || !reason.success) return;

  await ctx.supabase.rpc("admin_set_user_role", {
    p_target_id: targetId.data,
    p_new_role: newRole.data as UserRole,
    p_reason: reason.data,
  });

  revalidatePath("/admin/users");
}

export async function toggleUserActiveAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const targetId = z.uuid().safeParse(formData.get("targetId"));
  const mode = z.enum(["deactivate", "reactivate"]).safeParse(formData.get("mode"));
  const reason = z.string().trim().min(5).safeParse(formData.get("reason"));
  if (!targetId.success || !mode.success || !reason.success) return;

  if (mode.data === "deactivate") {
    await ctx.supabase.rpc("admin_deactivate_user", {
      p_target_id: targetId.data,
      p_reason: reason.data,
    });
  } else {
    await ctx.supabase.rpc("admin_reactivate_user", {
      p_target_id: targetId.data,
      p_reason: reason.data,
    });
  }

  revalidatePath("/admin/users");
}

export async function calculateResultsAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  if (!eventId.success) return;

  await ctx.supabase.rpc("admin_calculate_results", {
    p_event_id: eventId.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function approveResultsAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  if (!eventId.success) return;

  await ctx.supabase.rpc("admin_approve_results", {
    p_event_id: eventId.data,
    p_reason: String(formData.get("reason") || "Approved by admin"),
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function publishResultsAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  if (!eventId.success) return;

  await ctx.supabase.rpc("admin_publish_results", {
    p_event_id: eventId.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/events");
}

export async function upsertSpecialAwardAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const slug = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).safeParse(formData.get("slug"));
  const name = z.string().trim().min(1).max(100).safeParse(formData.get("name"));
  if (!eventId.success || !slug.success || !name.success) return;

  await ctx.supabase.rpc("admin_upsert_special_award", {
    p_event_id: eventId.data,
    p_slug: slug.data,
    p_name: name.data,
    p_description: String(formData.get("description") ?? ""),
    p_is_peoples_choice: formData.get("isPeoplesChoice") === "on",
    p_sort_order: Number.parseInt(String(formData.get("sortOrder") ?? "0"), 10) || 0,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
}

export async function assignSpecialAwardWinnerAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const awardId = z.uuid().safeParse(formData.get("awardId"));
  const submissionId = z.uuid().safeParse(formData.get("submissionId"));
  if (!eventId.success || !awardId.success || !submissionId.success) return;

  await ctx.supabase.rpc("admin_assign_special_award_winner", {
    p_event_id: eventId.data,
    p_award_id: awardId.data,
    p_submission_id: submissionId.data,
    p_explanation: String(formData.get("explanation") ?? ""),
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/events");
}

export async function createHallEntryAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const submissionId = z.uuid().safeParse(formData.get("submissionId"));
  const tier = z
    .enum(["champion", "runner_up", "third", "top_10", "special_award"])
    .safeParse(formData.get("tier"));
  if (!eventId.success || !submissionId.success || !tier.success) return;

  await ctx.supabase.rpc("admin_create_hall_entry", {
    p_event_id: eventId.data,
    p_submission_id: submissionId.data,
    p_tier: tier.data as HallRecognitionTier,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/my/submissions");
}

export async function publishHallEntryAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const hallEntryId = z.uuid().safeParse(formData.get("hallEntryId"));
  if (!eventId.success || !hallEntryId.success) return;

  await ctx.supabase.rpc("admin_publish_hall_entry", {
    p_hall_entry_id: hallEntryId.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/hall");
}

export async function deleteSpecialAwardAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const eventId = z.uuid().safeParse(formData.get("eventId"));
  const awardId = z.uuid().safeParse(formData.get("awardId"));
  if (!eventId.success || !awardId.success) return;

  await ctx.supabase.rpc("admin_delete_special_award", {
    p_event_id: eventId.data,
    p_award_id: awardId.data,
  });

  revalidatePath(`/admin/events/${eventId.data}`);
  revalidatePath("/events");
}
