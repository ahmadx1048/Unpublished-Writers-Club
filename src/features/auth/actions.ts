"use server";

import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function signIn() {
  const supabase = await createClient();
  const redirectTo = new URL("/auth/callback", env.site).toString();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "discord",
    options: {
      redirectTo,
      // Decision #16 (Option B): request 'guilds' to verify club server membership.
      scopes: "identify guilds",
    },
  });

  if (error || !data?.url) {
    redirect("/?error=login");
  }

  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  // Sign out only the current device session.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
