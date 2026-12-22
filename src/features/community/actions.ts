"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkAdminAction } from "@/features/admin/auth";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type AdminMessageStatus = Database["public"]["Enums"]["admin_message_status"];

export async function createAdminMessageAction(formData: FormData) {
  const subject = z.string().trim().min(1).max(160).safeParse(formData.get("subject"));
  const body = z.string().trim().min(1).max(6000).safeParse(formData.get("body"));
  if (!subject.success || !body.success) return;

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  await supabase.rpc("create_admin_message", {
    p_subject: subject.data,
    p_body: body.data,
  });

  revalidatePath("/messages");
  revalidatePath("/admin/messages");
}

export async function replyAdminMessageAction(formData: FormData) {
  const messageId = z.uuid().safeParse(formData.get("messageId"));
  const body = z.string().trim().min(1).max(6000).safeParse(formData.get("body"));
  if (!messageId.success || !body.success) return;

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  await supabase.rpc("reply_admin_message", {
    p_message_id: messageId.data,
    p_body: body.data,
  });

  revalidatePath("/messages");
  revalidatePath("/admin/messages");
}

export async function updateMessageStatusAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const messageId = z.uuid().safeParse(formData.get("messageId"));
  const status = z
    .enum(["open", "in_progress", "resolved", "closed"])
    .safeParse(formData.get("status"));
  if (!messageId.success || !status.success) return;

  await ctx.supabase.rpc("admin_update_message_status", {
    p_message_id: messageId.data,
    p_status: status.data as AdminMessageStatus,
  });

  revalidatePath("/admin/messages");
  revalidatePath("/messages");
}

export async function upsertAnnouncementAction(formData: FormData) {
  const ctx = await checkAdminAction();
  if (!ctx) return;

  const rawId = String(formData.get("id") ?? "").trim();
  const id = rawId ? z.uuid().safeParse(rawId).data : undefined;
  const title = z.string().trim().min(1).max(160).safeParse(formData.get("title"));
  const body = z.string().trim().min(1).safeParse(formData.get("body"));
  if (!title.success || !body.success) return;

  await ctx.supabase.rpc("admin_upsert_announcement", {
    p_id: id ?? (null as unknown as string),
    p_title: title.data,
    p_body: body.data,
    p_pinned: formData.get("pinned") === "on",
    p_publish: formData.get("publish") === "on",
  });

  revalidatePath("/");
  revalidatePath("/admin/announcements");
}
