"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function ViewSubmissionPdfButton({
  submissionId,
}: {
  submissionId: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleOpen() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/pdf`);
      const json = await res.json();
      if (!res.ok || !json.signedUrl) {
        throw new Error(json.error ?? "PDF unavailable");
      }
      window.open(json.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load PDF");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleOpen}
        disabled={loading}
      >
        {loading ? "Opening..." : "Inspect PDF"}
      </Button>
      {error ? <span className="text-xs text-red-400">{error}</span> : null}
    </div>
  );
}
