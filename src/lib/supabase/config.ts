export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

/**
 * Resolves public Supabase configuration for both browser and server contexts.
 * Uses static `process.env.NEXT_PUBLIC_*` reads so Next.js can inline values
 * into client bundles at build time.
 *
 * Prefers `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and falls back to
 * `NEXT_PUBLIC_SUPABASE_ANON_KEY` for backward compatibility.
 */
export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  const missing: string[] = [];
  if (!url) {
    missing.push("NEXT_PUBLIC_SUPABASE_URL");
  }
  if (!publishableKey) {
    missing.push(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or fallback NEXT_PUBLIC_SUPABASE_ANON_KEY)"
    );
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing Supabase configuration: ${missing.join(", ")}. Please configure these environment variables in .env.local or your deployment settings.`
    );
  }

  return {
    url: url!,
    publishableKey: publishableKey!,
  };
}
