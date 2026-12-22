"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

const withdrawSchema = z.object({
  submissionId: z.uuid(),
});

export async function withdrawSubmissionAction(formData: FormData) {
  const parsed = withdrawSchema.safeParse({
    submissionId: formData.get("submissionId"),
  });
  if (!parsed.success) {
    return;
  }

  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) {
    return;
  }

  await supabase.rpc("withdraw_submission", {
    p_submission_id: parsed.data.submissionId,
  });

  revalidatePath("/my/submissions");
  revalidatePath("/events");
}
