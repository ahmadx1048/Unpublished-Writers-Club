import { NextResponse } from "next/server";
import { z } from "zod";
import { sanitizePdf } from "@/lib/pdf/sanitize";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

const finalizeSchema = z.object({
  token: z.uuid(),
  title: z.string().trim().min(1).max(160),
  synopsis: z.string().trim().max(1000).default(""),
  wordCountReported: z.number().int().min(0).max(500_000).optional(),
});

export async function POST(request: Request) {
  const { user, profile } = await getAuthenticatedProfile();
  if (!user || !profile) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (profile.deactivated_at) {
    return NextResponse.json({ error: "Account deactivated" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = finalizeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const quarantinePath = `${parsed.data.token}.pdf`;
  const admin = createAdminClient();

  // Download from quarantine Storage bucket (never proxying 10 MB through request body).
  const { data: blob, error: downloadError } = await admin.storage
    .from("submission-uploads")
    .download(quarantinePath);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Uploaded PDF not found in quarantine" },
      { status: 404 },
    );
  }

  let sanitized;
  try {
    const rawBytes = new Uint8Array(await blob.arrayBuffer());
    sanitized = await sanitizePdf(rawBytes);
  } catch (err) {
    await admin.storage.from("submission-uploads").remove([quarantinePath]);
    const code = err instanceof Error ? err.message : "INVALID_PDF";
    return NextResponse.json(
      { error: `Invalid PDF file (${code})` },
      { status: 400 },
    );
  }

  const { data: rows, error: rpcError } = await admin.rpc(
    "service_finalize_submission_upload",
    {
      p_uploader_id: user.id,
      p_upload_token: parsed.data.token,
      p_title: parsed.data.title,
      p_synopsis: parsed.data.synopsis,
      p_word_count_reported: parsed.data.wordCountReported ?? 0,
      p_pdf_sha256: sanitized.sha256,
      p_pdf_size_bytes: sanitized.sizeBytes,
    },
  );

  if (rpcError || !Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json(
      { error: rpcError?.message ?? "Failed to finalize submission" },
      { status: 400 },
    );
  }

  const result = rows[0];
  const { error: uploadError } = await admin.storage
    .from("event-submissions")
    .upload(result.pdf_path, sanitized.bytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadError) {
    return NextResponse.json(
      { error: "Could not store sanitized submission PDF" },
      { status: 500 },
    );
  }

  await admin.storage.from("submission-uploads").remove([quarantinePath]);

  return NextResponse.json({
    submissionId: result.submission_id,
    eventId: result.event_id,
    status: "pending_review",
  });
}
