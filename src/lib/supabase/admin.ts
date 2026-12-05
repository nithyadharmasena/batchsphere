import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

export function validateAdminEnv(env: {
  url?: string;
  serviceKey?: string;
  publishableKey?: string;
  anonKey?: string;
}): { url: string; serviceKey: string } {
  const url = env.url?.trim();
  const serviceKey = env.serviceKey?.trim();
  const publishableKey = env.publishableKey?.trim();
  const anonKey = env.anonKey?.trim();

  const missing: string[] = [];
  if (!url) {
    missing.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  if (!serviceKey) {
    missing.push("SUPABASE_SERVICE_ROLE_KEY");
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing server Supabase admin configuration: ${missing.join(", ")}. Please configure these environment variables on the server.`
    );
  }

  if (
    serviceKey!.startsWith("sb_publishable_") ||
    (publishableKey && serviceKey === publishableKey) ||
    (anonKey && serviceKey === anonKey)
  ) {
    throw new Error(
      "Invalid SUPABASE_SERVICE_ROLE_KEY: received a public publishable or anon key instead of a server-side service_role/secret key."
    );
  }

  return { url: url!, serviceKey: serviceKey! };
}

export function createAdminClient() {
  const { url, serviceKey } = validateAdminEnv({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  return createClient<Database>(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
