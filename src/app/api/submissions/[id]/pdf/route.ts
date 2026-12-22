import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const uuidSchema = z.uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid submission ID" }, { status: 400 });
  }

  // Query via caller's RLS-enforced client: returns row ONLY if can_read_submission(id) is true.
  const supabase = await createClient();
  const { data: sub, error } = await supabase
    .from("v_event_submissions")
    .select("id, event_id")
    .eq("id", id)
    .maybeSingle();

  if (error || !sub || !sub.id || !sub.event_id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Issue short-lived signed download URL for canonical anonymized Storage path.
  const admin = createAdminClient();
  const canonicalPath = `${sub.event_id}/${sub.id}.pdf`;
  const { data: signed, error: signError } = await admin.storage
    .from("event-submissions")
    .createSignedUrl(canonicalPath, 60);

  if (signError || !signed) {
    return NextResponse.json(
      { error: "PDF unavailable" },
      { status: 404 },
    );
  }

  return NextResponse.json({ signedUrl: signed.signedUrl, expiresIn: 60 });
}
