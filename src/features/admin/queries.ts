import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/features/admin/auth";

export async function getAdminEvents() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("events")
    .select("id, slug, title, theme, mode, status, opens_at, deadline_at, results_at, scoring_frozen_at, timezone")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getAdminEventDetail(eventId: string) {
  const { supabase } = await requireAdmin();
  const [
    { data: event, error: evErr },
    { data: scoring },
    { data: criteria },
    { data: judges },
    { data: submissions },
    { data: results },
    { data: specialAwards },
    { data: awardWinners },
    { data: hallEntries },
  ] = await Promise.all([
    supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
    supabase.from("event_scoring").select("*").eq("event_id", eventId).maybeSingle(),
    supabase
      .from("evaluation_criteria")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("event_judges")
      .select("judge_id, assigned_at, removed_at, remove_reason")
      .eq("event_id", eventId)
      .order("assigned_at", { ascending: false }),
    supabase
      .from("v_event_submissions")
      .select("id, entry_code, title, synopsis, status, word_count_checked")
      .eq("event_id", eventId)
      .order("entry_code", { ascending: true }),
    supabase
      .from("event_results")
      .select("*")
      .eq("event_id", eventId)
      .order("rank", { ascending: true }),
    supabase
      .from("special_awards")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("special_award_winners")
      .select("*")
      .eq("event_id", eventId),
    supabase
      .from("hall_entries")
      .select("*")
      .eq("event_id", eventId)
      .order("created_at", { ascending: false }),
  ]);

  if (evErr) throw new Error(evErr.message);
  if (!event) return null;

  // Fetch active member usernames for judge dropdown (only non-admin active profiles)
  const admin = createAdminClient();
  const { data: allProfiles } = await admin
    .from("profiles")
    .select("id, username, role, deactivated_at")
    .order("username", { ascending: true });

  const profileMap = new Map(
    (allProfiles ?? []).map((p) => [p.id, p]),
  );

  const enrichedJudges = (judges ?? []).map((j) => ({
    ...j,
    username: profileMap.get(j.judge_id)?.username ?? j.judge_id,
  }));

  const eligibleMembers = (allProfiles ?? []).filter(
    (p) => p.role === "member" && !p.deactivated_at,
  );

  return {
    event,
    scoring: scoring ?? null,
    criteria: criteria ?? [],
    judges: enrichedJudges,
    eligibleMembers,
    submissions: submissions ?? [],
    results: results ?? [],
    specialAwards: specialAwards ?? [],
    awardWinners: awardWinners ?? [],
    hallEntries: hallEntries ?? [],
  };
}

export async function listAdminUsers() {
  await requireAdmin();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select("id, username, role, deactivated_at, deactivated_reason, anonymized_at, created_at")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return data ?? [];
}
