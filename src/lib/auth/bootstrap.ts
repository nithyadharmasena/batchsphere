import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export type BootstrapResult =
  | { status: "bootstrapped"; initialized: true }
  | { status: "already_initialized"; initialized: true }
  | { status: "not_configured"; initialized: boolean }
  | { status: "email_not_verified"; initialized: boolean }
  | { status: "google_identity_required"; initialized: boolean }
  | { status: "unauthorized_email"; initialized: boolean }
  | { status: "error"; message: string };

export function getConfiguredInitialSuperAdminEmail(): string | null {
  const raw = process.env.BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!raw || !raw.includes("@")) {
    return null;
  }
  return raw;
}

export function hasVerifiedGoogleIdentity(
  user: Pick<User, "email" | "email_confirmed_at" | "identities"> | null | undefined
): boolean {
  if (!user || !user.email || !user.email_confirmed_at) {
    return false;
  }

  const normalizedUserEmail = user.email.trim().toLowerCase();
  const googleIdentity = user.identities?.find(
    (identity) => identity.provider === "google"
  );

  if (!googleIdentity) {
    return false;
  }

  const identityData = googleIdentity.identity_data as
    | Record<string, unknown>
    | undefined;
  if (!identityData) {
    return false;
  }

  const isIdentityEmailVerified = identityData.email_verified === true;
  const identityEmail =
    typeof identityData.email === "string"
      ? identityData.email.trim().toLowerCase()
      : null;

  return (
    isIdentityEmailVerified &&
    identityEmail !== null &&
    identityEmail === normalizedUserEmail
  );
}

export function isEligibleBootstrapUser(
  user: Pick<User, "id" | "email" | "email_confirmed_at" | "identities"> | null | undefined,
  configuredEmail: string | null
):
  | { eligible: true; email: string }
  | {
      eligible: false;
      reason:
        | "unauthenticated"
        | "not_configured"
        | "email_not_verified"
        | "google_identity_required"
        | "unauthorized_email";
    } {
  if (!user || !user.id || !user.email) {
    return { eligible: false, reason: "unauthenticated" };
  }
  if (!configuredEmail) {
    return { eligible: false, reason: "not_configured" };
  }
  const normalizedUserEmail = user.email.trim().toLowerCase();
  if (normalizedUserEmail !== configuredEmail.trim().toLowerCase()) {
    return { eligible: false, reason: "unauthorized_email" };
  }
  if (!user.email_confirmed_at) {
    return { eligible: false, reason: "email_not_verified" };
  }
  if (!hasVerifiedGoogleIdentity(user)) {
    return { eligible: false, reason: "google_identity_required" };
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
 * - Checks configured email and verified Google OAuth identity BEFORE touching
 *   the service-role admin client so ordinary student logins incur zero
 *   privileged DB calls.
 * - Verifies actual `user.identities` Google provider + `identity_data.email_verified === true`.
 * - Delegates to the atomic `bootstrap_initial_super_admin` PostgreSQL RPC.
 */
export async function attemptInitialSuperAdminBootstrap(
  user: Pick<User, "id" | "email" | "email_confirmed_at" | "identities">
): Promise<BootstrapResult> {
  const configuredEmail = getConfiguredInitialSuperAdminEmail();
  const check = isEligibleBootstrapUser(user, configuredEmail);

  if (!check.eligible) {
    if (check.reason === "unauthenticated") {
      return { status: "error", message: "Authenticated user is required." };
    }
    return { status: check.reason, initialized: false };
  }

  const initialized = await isBootstrapInitialized();
  if (initialized) {
    return { status: "already_initialized", initialized: true };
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
