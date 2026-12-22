import "server-only";
import { redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

export async function requireActiveMember() {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at) {
    redirect("/");
  }
  return { supabase, user, profile };
}

export async function listJudgeAssignments() {
  const { supabase } = await requireActiveMember();
  const { data, error } = await supabase.rpc("judge_list_assignments");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getJudgeEventWorkspace(eventId: string) {
  const { supabase, user } = await requireActiveMember();

  const { data: assignment } = await supabase
    .from("event_judges")
    .select("event_id, assigned_at")
    .eq("event_id", eventId)
    .eq("judge_id", user.id)
    .is("removed_at", null)
    .maybeSingle();

  if (!assignment) return null;

  const [
    { data: event },
    { data: criteria },
    { data: submissions },
    { data: evaluations },
  ] = await Promise.all([
    supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
    supabase
      .from("evaluation_criteria")
      .select("id, name, description, max_points, sort_order")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("v_event_submissions")
      .select("id, entry_code, title, synopsis, status, word_count_checked")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .order("random_sort_key", { ascending: true }),
    supabase
      .from("evaluations")
      .select("id, submission_id, comment, submitted_at, total_score")
      .eq("event_id", eventId)
      .eq("judge_id", user.id),
  ]);

  if (!event) return null;

  const evalIds = (evaluations ?? []).map((e) => e.id);
  const { data: scores } =
    evalIds.length > 0
      ? await supabase
          .from("evaluation_scores")
          .select("evaluation_id, criterion_id, score")
          .in("evaluation_id", evalIds)
      : { data: [] };

  const nowMs = Date.now();
  const isJudgingOpen = Boolean(
    (event.status === "judging" || event.status === "voting") &&
      event.judging_opens_at &&
      event.judging_closes_at &&
      nowMs >= new Date(event.judging_opens_at).getTime() &&
      nowMs < new Date(event.judging_closes_at).getTime(),
  );

  return {
    event,
    isJudgingOpen,
    criteria: criteria ?? [],
    submissions: submissions ?? [],
    evaluations: evaluations ?? [],
    scores: scores ?? [],
  };
}
