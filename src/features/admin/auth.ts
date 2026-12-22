import "server-only";
import { redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";

export async function requireAdmin() {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at || profile.role !== "admin") {
    redirect("/");
  }
  return { supabase, user, profile };
}

export async function checkAdminAction() {
  const { supabase, user, profile } = await getAuthenticatedProfile();
  if (!user || !profile || profile.deactivated_at || profile.role !== "admin") {
    return null;
  }
  return { supabase, user, profile };
}
