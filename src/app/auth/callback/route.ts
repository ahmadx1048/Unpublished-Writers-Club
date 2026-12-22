import { NextResponse } from "next/server";
import { z } from "zod";
import { env, getServerEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

const discordGuildSchema = z.array(z.object({ id: z.string() }));

function redirectWithError(code: string) {
  const url = new URL("/", env.site);
  url.searchParams.set("error", code);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  if (!code) {
    return redirectWithError("login");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.session) {
    return redirectWithError("login");
  }

  // Decision #16 (Option B): verify Discord server membership when DISCORD_GUILD_ID is set.
  const { discordGuildId } = getServerEnv();
  if (discordGuildId) {
    const providerToken = data.session.provider_token;
    if (!providerToken) {
      await supabase.auth.signOut({ scope: "local" });
      return redirectWithError("guild_check_failed");
    }

    try {
      const res = await fetch("https://discord.com/api/v10/users/@me/guilds", {
        headers: { Authorization: `Bearer ${providerToken}` },
        cache: "no-store",
      });

      if (!res.ok) {
        await supabase.auth.signOut({ scope: "local" });
        return redirectWithError("guild_check_failed");
      }

      const parsed = discordGuildSchema.safeParse(await res.json());
      if (!parsed.success || !parsed.data.some((g) => g.id === discordGuildId)) {
        await supabase.auth.signOut({ scope: "local" });
        return redirectWithError("not_in_guild");
      }
    } catch {
      await supabase.auth.signOut({ scope: "local" });
      return redirectWithError("guild_check_failed");
    }
  }

  return NextResponse.redirect(new URL("/", env.site));
}
