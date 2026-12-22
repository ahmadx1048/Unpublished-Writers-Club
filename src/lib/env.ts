import { z } from "zod";

const publicEnvSchema = z.object({
  url: z.url(),
  key: z.string().min(1),
  site: z.url(),
});

export const env = publicEnvSchema.parse({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  site: process.env.NEXT_PUBLIC_SITE_URL,
});

const serverEnvSchema = z.object({
  secretKey: z.string().min(1),
  discordGuildId: z.string().regex(/^\d{17,20}$/).optional(),
});

export function getServerEnv() {
  return serverEnvSchema.parse({
    secretKey: process.env.SUPABASE_SECRET_KEY,
    discordGuildId: process.env.DISCORD_GUILD_ID || undefined,
  });
}
