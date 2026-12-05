import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(base64, "base64").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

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

  // 1. New Supabase Secret API key format (opaque sb_secret_... string, not a JWT)
  if (serviceKey!.startsWith("sb_secret_")) {
    if (serviceKey!.length <= "sb_secret_".length) {
      throw new Error("Invalid SUPABASE_SERVICE_ROLE_KEY: incomplete sb_secret_ key.");
    }
    return { url: url!, serviceKey: serviceKey! };
  }

  // 2. Legacy Supabase service_role JWT format (eyJ...)
  if (serviceKey!.split(".").length === 3) {
    const jwtPayload = decodeJwtPayload(serviceKey!);
    if (!jwtPayload) {
      throw new Error("Invalid SUPABASE_SERVICE_ROLE_KEY: malformed JWT payload.");
    }

    if (jwtPayload.role !== "service_role") {
      throw new Error(
        `Invalid SUPABASE_SERVICE_ROLE_KEY: JWT role is "${String(jwtPayload.role ?? "unknown")}", expected "service_role".`
      );
    }

    if (typeof jwtPayload.ref === "string" && jwtPayload.ref.length > 0) {
      let urlRef: string;
      try {
        const hostname = new URL(url!).hostname;
        urlRef = hostname.endsWith(".supabase.co") ? hostname.split(".")[0] : "";
      } catch {
        throw new Error("Invalid NEXT_PUBLIC_SUPABASE_URL format.");
      }

      if (urlRef && urlRef !== jwtPayload.ref) {
        throw new Error(
          `SUPABASE_SERVICE_ROLE_KEY project ref ("${jwtPayload.ref}") does not match NEXT_PUBLIC_SUPABASE_URL ("${urlRef}").`
        );
      }
    }

    return { url: url!, serviceKey: serviceKey! };
  }

  throw new Error(
    'Invalid SUPABASE_SERVICE_ROLE_KEY: expected a legacy "service_role" JWT or a Supabase "sb_secret_..." key.'
  );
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
