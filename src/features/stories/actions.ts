"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

const draftSchema = z.object({
  storyId: z.uuid().optional(),
  title: z.string().trim().min(1).max(160),
  synopsis: z.string().trim().max(1000).default(""),
  content: z.string().trim().min(1),
  tagsRaw: z.string().trim().max(300).default(""),
});

export async function saveStoryDraftAction(formData: FormData) {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  const rawId = String(formData.get("storyId") ?? "").trim();
  const parsed = draftSchema.safeParse({
    storyId: rawId || undefined,
    title: formData.get("title"),
    synopsis: formData.get("synopsis") ?? "",
    content: formData.get("content"),
    tagsRaw: formData.get("tags") ?? "",
  });
  if (!parsed.success) return;

  const tags = parsed.data.tagsRaw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 8);
  const wordCount = parsed.data.content.split(/\s+/).filter(Boolean).length;

  await supabase.rpc("upsert_story_draft", {
    p_story_id: parsed.data.storyId ?? (null as unknown as string),
    p_title: parsed.data.title,
    p_synopsis: parsed.data.synopsis,
    p_content: parsed.data.content,
    p_cover_path: null as unknown as string,
    p_tags: tags,
    p_word_count: wordCount,
  });

  revalidatePath("/my/stories");
}

export async function submitStoryAction(formData: FormData) {
  const storyId = z.uuid().safeParse(formData.get("storyId"));
  if (!storyId.success) return;

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  await supabase.rpc("submit_story_for_review", {
    p_story_id: storyId.data,
  });

  revalidatePath("/my/stories");
  revalidatePath("/admin/governance");
}

export async function postStoryFeedbackAction(formData: FormData) {
  const storyId = z.uuid().safeParse(formData.get("storyId"));
  const body = z.string().trim().min(1).max(4000).safeParse(formData.get("body"));
  if (!storyId.success || !body.success) return;

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  await supabase.rpc("post_public_feedback", {
    p_story_id: storyId.data,
    p_submission_id: null as unknown as string,
    p_body: body.data,
  });

  revalidatePath(`/stories/${storyId.data}`);
}
