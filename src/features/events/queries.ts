import "server-only";
import { createClient } from "@/lib/supabase/server";

export async function listVisibleEvents() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(
      "id, slug, title, theme, mode, status, opens_at, deadline_at, results_at, timezone",
    )
    .order("opens_at", { ascending: false, nullsFirst: false });

  if (error) {
    throw new Error(`Failed to load events: ${error.message}`);
  }
  return data ?? [];
}

export async function getEventBySlug(slug: string) {
  const supabase = await createClient();
  const { data: event, error } = await supabase
    .from("events")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load event: ${error.message}`);
  }
  if (!event) return null;

  const [
    { data: scoring },
    { data: criteria },
    { data: submissions },
    { data: results },
    { data: specialAwards },
    { data: awardWinners },
    { data: revealedAuthors },
  ] = await Promise.all([
    supabase
      .from("event_scoring")
      .select("*")
      .eq("event_id", event.id)
      .maybeSingle(),
    supabase
      .from("evaluation_criteria")
      .select("id, name, description, max_points, sort_order")
      .eq("event_id", event.id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("v_event_submissions")
      .select("id, entry_code, title, synopsis, status, word_count_checked")
      .eq("event_id", event.id)
      .eq("status", "approved")
      .order("random_sort_key", { ascending: true }),
    supabase
      .from("event_results")
      .select("*")
      .eq("event_id", event.id)
      .order("rank", { ascending: true }),
    supabase
      .from("special_awards")
      .select("*")
      .eq("event_id", event.id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("special_award_winners")
      .select("*")
      .eq("event_id", event.id),
    supabase.rpc("get_revealed_submission_authors", {
      p_event_id: event.id,
    }),
  ]);

  const nowMs = Date.now();
  const isOpenWindow = Boolean(
    event.status === "open" &&
      event.opens_at &&
      event.deadline_at &&
      nowMs >= new Date(event.opens_at).getTime() &&
      nowMs < new Date(event.deadline_at).getTime(),
  );

  const isVotingWindow = Boolean(
    (event.status === "voting" || event.status === "judging") &&
      event.voting_opens_at &&
      event.voting_closes_at &&
      nowMs >= new Date(event.voting_opens_at).getTime() &&
      nowMs < new Date(event.voting_closes_at).getTime(),
  );

  const subIds = (submissions ?? []).map((s) => s.id).filter(Boolean) as string[];

  const feedbackBySubmission: Record<
    string,
    { id: string; body: string; createdAt: string; reviewerName: string | null }[]
  > = {};

  if (subIds.length > 0) {
    if (event.mode === "anonymous") {
      const { data: anonFb } = await supabase
        .from("anonymous_feedback")
        .select("id, submission_id, body, created_at")
        .in("submission_id", subIds)
        .order("created_at", { ascending: true });

      for (const f of anonFb ?? []) {
        (feedbackBySubmission[f.submission_id] ??= []).push({
          id: f.id,
          body: f.body,
          createdAt: f.created_at,
          reviewerName: null,
        });
      }
    } else {
      const { data: pubFb } = await supabase
        .from("public_feedback")
        .select("id, submission_id, body, created_at, reviewer_id")
        .in("submission_id", subIds)
        .order("created_at", { ascending: true });

      const reviewerIds = Array.from(
        new Set((pubFb ?? []).map((f) => f.reviewer_id)),
      );
      const { data: reviewers } =
        reviewerIds.length > 0
          ? await supabase
              .from("v_public_profiles")
              .select("id, username")
              .in("id", reviewerIds)
          : { data: [] };
      const nameMap = new Map(
        (reviewers ?? []).map((r) => [r.id, r.username]),
      );

      for (const f of pubFb ?? []) {
        if (!f.submission_id) continue;
        (feedbackBySubmission[f.submission_id] ??= []).push({
          id: f.id,
          body: f.body,
          createdAt: f.created_at,
          reviewerName: nameMap.get(f.reviewer_id) ?? "Member",
        });
      }
    }
  }

  return {
    event,
    isOpenWindow,
    isVotingWindow,
    scoring: scoring ?? null,
    criteria: criteria ?? [],
    submissions: submissions ?? [],
    feedbackBySubmission,
    results: results ?? [],
    specialAwards: specialAwards ?? [],
    awardWinners: awardWinners ?? [],
    revealedAuthors: revealedAuthors ?? [],
  };
}
