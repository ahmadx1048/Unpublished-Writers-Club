import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env, getServerEnv } from "@/lib/env";
import type { Database } from "@/types/database";

/**
 * Privileged service-role client. Bypasses RLS.
 * ONLY use after verifying caller identity/permissions, and ONLY for
 * operations that genuinely require service_role (e.g., Storage anonymization
 * and private.finalize_submission_upload).
 */
export function createAdminClient() {
  const { secretKey } = getServerEnv();
  return createClient<Database>(env.url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
