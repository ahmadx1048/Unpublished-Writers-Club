"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type HallConsentStatus = Database["public"]["Enums"]["hall_consent_status"];
type HallDisplayMode = Database["public"]["Enums"]["hall_display_mode"];

const consentSchema = z.object({
  hallEntryId: z.uuid(),
  consent: z.enum(["granted", "declined", "withdrawn"]),
  displayMode: z.enum(["username", "pseudonym"]).default("username"),
  pseudonym: z.string().trim().max(80).optional(),
  includeStoryFile: z.boolean(),
});

export async function setHallConsentAction(formData: FormData) {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) return;

  const parsed = consentSchema.safeParse({
    hallEntryId: formData.get("hallEntryId"),
    consent: formData.get("consent"),
    displayMode: formData.get("displayMode") || "username",
    pseudonym: String(formData.get("pseudonym") ?? "").trim() || undefined,
    includeStoryFile: formData.get("includeStoryFile") === "on",
  });
  if (!parsed.success) return;

  await supabase.rpc("set_hall_consent", {
    p_hall_entry_id: parsed.data.hallEntryId,
    p_consent: parsed.data.consent as HallConsentStatus,
    p_display_mode: parsed.data.displayMode as HallDisplayMode,
    p_pseudonym: parsed.data.pseudonym,
    p_include_story_file: parsed.data.includeStoryFile,
  });

  revalidatePath("/my/submissions");
  revalidatePath("/hall");
}
