"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface SubmissionUploadFormProps {
  eventId: string;
  maxPdfBytes: number;
  existingSubmission?: {
    title: string;
    synopsis: string;
    version: number;
    status: string;
  } | null;
}

export function SubmissionUploadForm({
  eventId,
  maxPdfBytes,
  existingSubmission,
}: SubmissionUploadFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(existingSubmission?.title ?? "");
  const [synopsis, setSynopsis] = useState(existingSubmission?.synopsis ?? "");
  const [wordCount, setWordCount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const maxMb = Math.round((maxPdfBytes / (1024 * 1024)) * 10) / 10;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!file) {
      setError("Please select a PDF file.");
      return;
    }
    if (file.size === 0 || file.size > maxPdfBytes) {
      setError(`PDF size must be between 1 byte and ${maxMb} MB.`);
      return;
    }
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }

    setSubmitting(true);
    try {
      const sessionRes = await fetch("/api/submissions/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          expectedSizeBytes: file.size,
        }),
      });
      const sessionJson = await sessionRes.json();
      if (!sessionRes.ok) {
        throw new Error(sessionJson.error ?? "Failed to start upload.");
      }

      const supabase = createBrowserSupabaseClient();
      const { error: uploadError } = await supabase.storage
        .from("submission-uploads")
        .uploadToSignedUrl(
          sessionJson.quarantinePath,
          sessionJson.uploadToken,
          file,
          { contentType: "application/pdf" },
        );

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      const parsedWords = wordCount.trim() ? Number.parseInt(wordCount, 10) : 0;
      const finalizeRes = await fetch("/api/submissions/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: sessionJson.token,
          title: title.trim(),
          synopsis: synopsis.trim(),
          wordCountReported: Number.isFinite(parsedWords) ? parsedWords : 0,
        }),
      });
      const finalizeJson = await finalizeRes.json();
      if (!finalizeRes.ok) {
        throw new Error(finalizeJson.error ?? "Failed to finalize submission.");
      }

      setSuccess(
        existingSubmission
          ? "Replacement PDF uploaded and queued for admin review."
          : "Submission uploaded and queued for admin review.",
      );
      setFile(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {existingSubmission ? (
        <div className="rounded-md border border-neutral-800 bg-neutral-950/70 px-3 py-2 text-xs text-neutral-300">
          Current entry: <span className="font-medium text-white">v{existingSubmission.version}</span> ({existingSubmission.status}). Replacing before the deadline resets approval and queues the new PDF for review.
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="rounded-md border border-red-500/40 bg-red-950/50 px-3 py-2 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      {success ? (
        <div role="status" className="rounded-md border border-emerald-500/40 bg-emerald-950/50 px-3 py-2 text-sm text-emerald-200">
          {success}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="sub-title">Story Title</Label>
        <Input
          id="sub-title"
          required
          maxLength={160}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Enter your story title"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="sub-synopsis">Synopsis (optional)</Label>
        <Textarea
          id="sub-synopsis"
          maxLength={1000}
          value={synopsis}
          onChange={(e) => setSynopsis(e.target.value)}
          placeholder="Brief summary without identifying details"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sub-words">Reported Word Count (optional)</Label>
          <Input
            id="sub-words"
            type="number"
            min={0}
            value={wordCount}
            onChange={(e) => setWordCount(e.target.value)}
            placeholder="e.g. 2400"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sub-file">Story PDF (max {maxMb} MB)</Label>
          <Input
            id="sub-file"
            type="file"
            accept="application/pdf,.pdf"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>
      </div>

      <p className="text-xs text-neutral-400">
        PDF metadata is stripped automatically on upload, and an administrator
        reviews entries before judging. Do not put your real name or Discord
        username inside the document.
      </p>

      <Button type="submit" disabled={submitting}>
        {submitting
          ? "Uploading & Sanitizing..."
          : existingSubmission
            ? "Replace Submission PDF"
            : "Submit Anonymous Entry"}
      </Button>
    </form>
  );
}
