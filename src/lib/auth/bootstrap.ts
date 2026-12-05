import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export type BootstrapResult =
  | { status: "bootstrapped"; initialized: true }
  | { status: "already_initialized"; initialized: true }
  | { status: "not_configured"; initialized: boolean }
  | { status: "email_not_verified"; initialized: boolean }
  | { status: "unauthorized_email"; initialized: boolean }
  | { status: "error"; message: string };

export function getConfiguredInitialSuperAdminEmail(): string | null {
  const raw = process.env.BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!raw || !raw.includes("@")) {
    return null;
  }
  return raw;
}

export function isEligibleBootstrapUser(
  user: Pick<User, "id" | "email" | "email_confirmed_at"> | null | undefined,
  configuredEmail: string | null
): { eligible: true; email: string } | { eligible: false; reason: "unauthenticated" | "not_configured" | "email_not_verified" | "unauthorized_email" } {
  if (!user || !user.id || !user.email) {
    return { eligible: false, reason: "unauthenticated" };
  }
  if (!configuredEmail) {
    return { eligible: false, reason: "not_configured" };
  }
  if (!user.email_confirmed_at) {
    return { eligible: false, reason: "email_not_verified" };
  }
  const normalizedUserEmail = user.email.trim().toLowerCase();
  if (normalizedUserEmail !== configuredEmail.trim().toLowerCase()) {
    return { eligible: false, reason: "unauthorized_email" };
  }
  return { eligible: true, email: normalizedUserEmail };
}

export async function isBootstrapInitialized(): Promise<boolean> {
  const admin = createAdminClient();
  const { data: stateRow } = await admin
    .from("system_bootstrap_state")
    .select("is_initialized")
    .eq("id", true)
    .maybeSingle();

  if (stateRow?.is_initialized) {
    return true;
  }

  const { data: ownerRole } = await admin
    .from("user_roles")
    .select("id, role:roles!inner(slug)")
    .eq("role.slug", "batch_owner")
    .limit(1)
    .maybeSingle();

  return Boolean(ownerRole);
}

/**
 * Attempts a one-time, atomic bootstrap of the initial Super Admin (`batch_owner`).
 * - Verifies email confirmation via Supabase Auth `User` object (never trusts client input).
 * - Matches against server-only `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL`.
 * - Delegates to the atomic `bootstrap_initial_super_admin` PostgreSQL RPC which
 *   locks `system_bootstrap_state` (`FOR UPDATE`), assigns `batch_owner`, and
 *   writes an audit log entry.
 */
export async function attemptInitialSuperAdminBootstrap(
  user: Pick<User, "id" | "email" | "email_confirmed_at">
): Promise<BootstrapResult> {
  const initialized = await isBootstrapInitialized();
  if (initialized) {
    return { status: "already_initialized", initialized: true };
  }

  const configuredEmail = getConfiguredInitialSuperAdminEmail();
  const check = isEligibleBootstrapUser(user, configuredEmail);

  if (!check.eligible) {
    if (check.reason === "unauthenticated") {
      return { status: "error", message: "Authenticated user is required." };
    }
    return { status: check.reason, initialized: false };
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("bootstrap_initial_super_admin", {
    target_profile_id: user.id,
    target_email: check.email,
  });

  if (error) {
    return { status: "error", message: error.message };
  }

  const payload = data as { status?: string; initialized?: boolean } | null;
  if (payload?.status === "bootstrapped") {
    return { status: "bootstrapped", initialized: true };
  }
  if (payload?.status === "already_initialized") {
    return { status: "already_initialized", initialized: true };
  }

  return {
    status: "error",
    message: `Unexpected bootstrap state: ${payload?.status ?? "unknown"}`,
  };
}
