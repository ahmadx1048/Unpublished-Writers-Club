import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

const requestSchema = z.object({
  eventId: z.uuid(),
  expectedSizeBytes: z.number().int().positive().max(26_214_400),
});

export async function POST(request: Request) {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (profile.deactivated_at) {
    return NextResponse.json({ error: "Account deactivated" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { data: sessionRows, error: rpcError } = await supabase.rpc(
    "create_submission_upload_session",
    {
      p_event_id: parsed.data.eventId,
      p_expected_size_bytes: parsed.data.expectedSizeBytes,
    },
  );

  if (rpcError || !Array.isArray(sessionRows) || sessionRows.length === 0) {
    return NextResponse.json(
      { error: rpcError?.message ?? "Could not create upload session" },
      { status: 400 },
    );
  }

  const session = sessionRows[0];
  const admin = createAdminClient();
  const { data: signed, error: signError } = await admin.storage
    .from("submission-uploads")
    .createSignedUploadUrl(session.quarantine_path);

  if (signError || !signed) {
    return NextResponse.json(
      { error: "Could not mint signed upload URL" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    token: session.token,
    quarantinePath: session.quarantine_path,
    signedUrl: signed.signedUrl,
    uploadToken: signed.token,
    expiresAt: session.expires_at,
  });
}
