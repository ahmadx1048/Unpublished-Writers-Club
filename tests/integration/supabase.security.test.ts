import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PDFDocument, PDFName } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sanitizePdf } from "@/lib/pdf/sanitize";

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    throw new Error(`Missing ${name} in environment/.env.local`);
  }
  return val;
}

const SUPABASE_URL = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
const PUBLISHABLE_KEY = requireEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const SECRET_KEY = requireEnv("SUPABASE_SECRET_KEY");

async function makePdfWithMetadata(authorName: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  page.drawText("Unpublished blind story sample.");
  doc.setTitle("Secret Draft Title");
  doc.setAuthor(authorName);
  doc.setCreator("Microsoft Word");
  doc.setProducer("macOS Quartz");
  doc.setSubject("Confidential");
  return doc.save();
}

describe("PDF sanitization", () => {
  it("rejects non-PDF bytes renamed to .pdf", async () => {
    const fakePdf = Buffer.from("<html><script>alert(1)</script></html>");
    await expect(sanitizePdf(fakePdf)).rejects.toThrow("INVALID_PDF_MAGIC");
  });

  it("rejects empty and >10 MiB payloads", async () => {
    await expect(sanitizePdf(new Uint8Array(0))).rejects.toThrow(
      "INVALID_PDF_SIZE",
    );
    const oversized = new Uint8Array(10 * 1024 * 1024 + 1);
    oversized.set(Buffer.from("%PDF-1.7\n"), 0);
    await expect(sanitizePdf(oversized)).rejects.toThrow("INVALID_PDF_SIZE");
  });

  it("strips Info metadata and XMP Metadata stream", async () => {
    const dirty = await makePdfWithMetadata("RealAuthorHandle#1234");
    const clean = await sanitizePdf(dirty);
    expect(clean.sha256).toMatch(/^[0-9a-f]{64}$/);

    const reloaded = await PDFDocument.load(clean.bytes);
    expect(reloaded.getTitle() ?? "").toBe("");
    expect(reloaded.getAuthor() ?? "").toBe("");
    expect(reloaded.getCreator() ?? "").toBe("");
    expect(reloaded.getProducer() ?? "").not.toContain("macOS Quartz");
    expect(reloaded.getSubject() ?? "").toBe("");
    expect(reloaded.catalog.has(PDFName.of("Metadata"))).toBe(false);
  });
});

describe("Live local Supabase Auth, Storage & concurrency", () => {
  const runId = Date.now().toString(36);
  const adminClient = createClient(SUPABASE_URL, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anonClient = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userIds: string[] = [];
  let authorClient: SupabaseClient;
  let memberBClient: SupabaseClient;
  let judgeClient: SupabaseClient;
  let adminUserClient: SupabaseClient;
  let authorId: string;
  let judgeId: string;
  let adminUserId: string;
  let eventId: string;
  let sub1Id: string;
  let sub2Id: string;

  async function createSignedInUser(label: string) {
    const email = `${label}-${runId}@example.test`;
    const password = `Pass-${runId}-!99`;
    const { data: created, error: createErr } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: `${label}_${runId}` },
      });
    if (createErr || !created.user) {
      throw new Error(`createUser failed: ${createErr?.message}`);
    }
    userIds.push(created.user.id);

    // Ensure profile row exists (non-Discord test users don't trigger sync_discord_profile)
    await adminClient.from("profiles").upsert({
      id: created.user.id,
      username: `${label}_${runId}`,
    });

    const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signErr } = await client.auth.signInWithPassword({
      email,
      password,
    });
    if (signErr) {
      throw new Error(`signInWithPassword failed: ${signErr.message}`);
    }
    return { id: created.user.id, client };
  }

  beforeAll(async () => {
    const author = await createSignedInUser("author");
    const memberB = await createSignedInUser("memberb");
    const judge = await createSignedInUser("judge");
    const adminUser = await createSignedInUser("admin");

    authorId = author.id;
    authorClient = author.client;
    memberBClient = memberB.client;
    judgeId = judge.id;
    judgeClient = judge.client;
    adminUserId = adminUser.id;
    adminUserClient = adminUser.client;

    await adminClient
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", adminUserId);

    const { data: evId, error: evErr } = await adminUserClient.rpc(
      "admin_create_event",
      {
        p_slug: `integ-${runId}`,
        p_title: "Integration Event",
        p_mode: "anonymous",
      },
    );
    if (evErr || !evId) throw new Error(`admin_create_event: ${evErr?.message}`);
    eventId = evId;

    const now = Date.now();
    const iso = (offsetHours: number) =>
      new Date(now + offsetHours * 3600_000).toISOString();

    await adminUserClient.rpc("admin_update_event", {
      p_event_id: eventId,
      p_title: "Integration Event",
      p_theme: "NO-MC",
      p_description: "Test",
      p_rules_markdown: "Rules",
      p_min_words: null,
      p_max_words: null,
      p_timezone: "UTC",
      p_opens_at: iso(-2),
      p_deadline_at: iso(12),
      p_judging_opens_at: iso(13),
      p_judging_closes_at: iso(24),
      p_voting_opens_at: iso(13),
      p_voting_closes_at: iso(24),
      p_results_at: iso(48),
    });

    await adminUserClient.rpc("admin_replace_criteria", {
      p_event_id: eventId,
      p_criteria: [{ name: "Overall", max_points: 100, sort_order: 1 }],
    });

    await adminUserClient.rpc("admin_transition_event_status", {
      p_event_id: eventId,
      p_target: "open",
    });

    await adminUserClient.rpc("admin_assign_judge", {
      p_event_id: eventId,
      p_judge_id: judgeId,
      p_reason: "integration test",
    });
  });

  afterAll(async () => {
    // Keep cleanup minimal; test DB can be reset via `supabase db reset` if needed.
    for (const id of userIds) {
      await adminClient.auth.admin.deleteUser(id).catch(() => {});
    }
  });

  it("completes quarantine -> sanitize -> canonical Storage with owner_id NULL and enforces Storage RLS", async () => {
    const rawPdf = await makePdfWithMetadata("SecretAuthor");

    const { data: sessRows, error: sessErr } = await authorClient.rpc(
      "create_submission_upload_session",
      {
        p_event_id: eventId,
        p_expected_size_bytes: rawPdf.byteLength,
      },
    );
    expect(sessErr).toBeNull();
    const sess = sessRows![0];

    // Direct upload to quarantine bucket via signed upload URL
    const { data: signedUp, error: signUpErr } = await adminClient.storage
      .from("submission-uploads")
      .createSignedUploadUrl(sess.quarantine_path);
    expect(signUpErr).toBeNull();

    const { error: putErr } = await authorClient.storage
      .from("submission-uploads")
      .uploadToSignedUrl(sess.quarantine_path, signedUp!.token, rawPdf, {
        contentType: "application/pdf",
      });
    expect(putErr).toBeNull();

    // Server-side download, sanitize, finalize RPC, canonical upload, remove quarantine
    const { data: downloaded } = await adminClient.storage
      .from("submission-uploads")
      .download(sess.quarantine_path);
    const clean = await sanitizePdf(new Uint8Array(await downloaded!.arrayBuffer()));

    const { data: finRows, error: finErr } = await adminClient.rpc(
      "service_finalize_submission_upload",
      {
        p_uploader_id: authorId,
        p_upload_token: sess.token,
        p_title: "Blind Entry One",
        p_synopsis: "Synopsis",
        p_word_count_reported: 1200,
        p_pdf_sha256: clean.sha256,
        p_pdf_size_bytes: clean.sizeBytes,
      },
    );
    expect(finErr).toBeNull();
    const fin = finRows![0];
    sub1Id = fin.submission_id;

    const { error: canonErr } = await adminClient.storage
      .from("event-submissions")
      .upload(fin.pdf_path, clean.bytes, {
        contentType: "application/pdf",
        upsert: true,
      });
    expect(canonErr).toBeNull();
    await adminClient.storage
      .from("submission-uploads")
      .remove([sess.quarantine_path]);

    // Verify owner_id is NULL on canonical Storage object (anonymized upload)
    const { data: objList } = await adminClient.storage
      .from("event-submissions")
      .list(eventId);
    const storedObj = objList?.find((o) => o.name === `${sub1Id}.pdf`);
    expect(storedObj).toBeDefined();
    expect((storedObj as { owner?: string | null }).owner ?? null).toBeNull();

    // Unapproved entry cannot be downloaded by anon or memberB
    const { error: anonDlErr } = await anonClient.storage
      .from("event-submissions")
      .download(fin.pdf_path);
    expect(anonDlErr).not.toBeNull();

    const { error: memberDlErr } = await memberBClient.storage
      .from("event-submissions")
      .download(fin.pdf_path);
    expect(memberDlErr).not.toBeNull();

    // Also verify authenticated caller CANNOT invoke service_finalize_submission_upload via HTTP
    const { error: authFinErr } = await authorClient.rpc(
      "service_finalize_submission_upload",
      {
        p_uploader_id: authorId,
        p_upload_token: sess.token,
        p_title: "Hack",
        p_synopsis: "",
        p_word_count_reported: 0,
        p_pdf_sha256: clean.sha256,
        p_pdf_size_bytes: clean.sizeBytes,
      },
    );
    expect(authFinErr).not.toBeNull();

    // Seed a second entry for memberB? memberB is a voter, so create a 3rd author
    const author2 = await createSignedInUser("author2");
    const { data: sess2 } = await author2.client.rpc(
      "create_submission_upload_session",
      {
        p_event_id: eventId,
        p_expected_size_bytes: clean.sizeBytes,
      },
    );
    const { data: fin2 } = await adminClient.rpc(
      "service_finalize_submission_upload",
      {
        p_uploader_id: author2.id,
        p_upload_token: sess2![0].token,
        p_title: "Blind Entry Two",
        p_synopsis: "Synopsis",
        p_word_count_reported: 1000,
        p_pdf_sha256: clean.sha256,
        p_pdf_size_bytes: clean.sizeBytes,
      },
    );
    sub2Id = fin2![0].submission_id;

    // Approve both entries as admin
    await adminUserClient.rpc("admin_review_submission", {
      p_submission_id: sub1Id,
      p_decision: "approved",
    });
    await adminUserClient.rpc("admin_review_submission", {
      p_submission_id: sub2Id,
      p_decision: "approved",
    });

    // Move event to active voting/judging window
    const now = Date.now();
    await adminClient
      .from("events")
      .update({
        status: "voting",
        deadline_at: new Date(now - 3600_000).toISOString(),
        judging_opens_at: new Date(now - 1800_000).toISOString(),
        voting_opens_at: new Date(now - 1800_000).toISOString(),
      })
      .eq("id", eventId);

    // Assigned judge CAN download canonical PDF via Storage RLS
    const { data: judgeBlob, error: judgeDlErr } = await judgeClient.storage
      .from("event-submissions")
      .download(fin.pdf_path);
    expect(judgeDlErr).toBeNull();
    expect(judgeBlob).not.toBeNull();
  });

  it("enforces votes_per_member = 1 under parallel concurrent cast_vote calls", async () => {
    const [r1, r2] = await Promise.all([
      memberBClient.rpc("cast_vote", { p_submission_id: sub1Id }),
      memberBClient.rpc("cast_vote", { p_submission_id: sub2Id }),
    ]);

    const successes = [r1, r2].filter((r) => r.error === null);
    const failures = [r1, r2].filter((r) => r.error !== null);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
  });
});
