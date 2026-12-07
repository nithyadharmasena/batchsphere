import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeLikePattern } from "@/lib/auth/redirects";

export type BootstrapUser = Pick<
  User,
  "id" | "email" | "email_confirmed_at" | "identities"
> & {
  user_metadata?: User["user_metadata"];
};

export type BootstrapResult =
  | { status: "bootstrapped"; initialized: true }
  | { status: "already_initialized"; initialized: true }
  | { status: "not_configured"; initialized: boolean }
  | { status: "email_not_verified"; initialized: boolean }
  | { status: "google_identity_required"; initialized: boolean }
  | { status: "unauthorized_email"; initialized: boolean }
  | { status: "profile_mismatch"; initialized: boolean; message: string }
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
  const { data: stateRow, error: stateError } = await admin
    .from("system_bootstrap_state")
    .select("is_initialized")
    .eq("id", true)
    .maybeSingle();

  if (stateError) {
    throw new Error(`Failed to query system_bootstrap_state: ${stateError.message}`);
  }

  if (stateRow?.is_initialized) {
    return true;
  }

  const { data: ownerRole, error: ownerError } = await admin
    .from("user_roles")
    .select("id, role:roles!inner(slug)")
    .eq("role.slug", "batch_owner")
    .limit(1)
    .maybeSingle();

  if (ownerError) {
    throw new Error(`Failed to query user_roles: ${ownerError.message}`);
  }

  return Boolean(ownerRole);
}

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Ensures the verified, eligible bootstrap user has a matching `public.profiles`
 * row before invoking `bootstrap_initial_super_admin`.
 * - If the profile row is missing (e.g. `auth.users` existed before migration 002),
 *   creates it safely after checking no other profile owns `verifiedEmail`.
 * - If the profile row exists with an empty email, syncs it to `verifiedEmail`.
 * - If the profile row exists with a different non-empty email, or another user ID
 *   owns `verifiedEmail`, refuses to overwrite and returns `profile_mismatch`.
 */
export async function ensureBootstrapProfile(
  admin: AdminClient,
  user: BootstrapUser,
  verifiedEmail: string
): Promise<{ ok: true } | { ok: false; status: "profile_mismatch" | "error"; message: string }> {
  const { data: existingById, error: byIdError } = await admin
    .from("profiles")
    .select("id, email")
    .eq("id", user.id)
    .maybeSingle();

  if (byIdError) {
    return { ok: false, status: "error", message: byIdError.message };
  }

  if (existingById) {
    const profileEmail = existingById.email.trim().toLowerCase();
    if (profileEmail === verifiedEmail) {
      return { ok: true };
    }
    if (profileEmail === "") {
      const { error: updateErr } = await admin
        .from("profiles")
        .update({ email: verifiedEmail })
        .eq("id", user.id);
      if (updateErr) {
        return { ok: false, status: "error", message: updateErr.message };
      }
      return { ok: true };
    }
    return {
      ok: false,
      status: "profile_mismatch",
      message: "Existing profile email does not match the verified Google account email.",
    };
  }

  const { data: existingByEmail, error: byEmailError } = await admin
    .from("profiles")
    .select("id, email")
    .ilike("email", escapeLikePattern(verifiedEmail))
    .maybeSingle();

  if (byEmailError) {
    return { ok: false, status: "error", message: byEmailError.message };
  }

  if (existingByEmail && existingByEmail.id !== user.id) {
    return {
      ok: false,
      status: "profile_mismatch",
      message: "A profile with this email already exists for a different user ID.",
    };
  }

  const fullName =
    (typeof user.user_metadata?.full_name === "string" &&
      user.user_metadata.full_name.trim()) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name.trim()) ||
    verifiedEmail.split("@")[0];
  const avatarUrl =
    typeof user.user_metadata?.avatar_url === "string"
      ? user.user_metadata.avatar_url
      : null;

  const { error: insertError } = await admin.from("profiles").insert({
    id: user.id,
    email: verifiedEmail,
    full_name: fullName,
    avatar_url: avatarUrl,
  });

  if (insertError) {
    const { data: retryById } = await admin
      .from("profiles")
      .select("id, email")
      .eq("id", user.id)
      .maybeSingle();

    if (retryById && retryById.email.trim().toLowerCase() === verifiedEmail) {
      return { ok: true };
    }

    return {
      ok: false,
      status: "profile_mismatch",
      message: `Failed to synchronize profile for bootstrap: ${insertError.message}`,
    };
  }

  return { ok: true };
}

/**
 * Attempts a one-time, atomic bootstrap of the initial Super Admin (`batch_owner`).
 * - Checks configured email and verified Google OAuth identity BEFORE touching
 *   the service-role admin client so ordinary student logins incur zero
 *   privileged DB calls.
 * - Ensures a matching `public.profiles` row exists for the verified user.
 * - Delegates to the atomic `bootstrap_initial_super_admin` PostgreSQL RPC.
 */
export async function attemptInitialSuperAdminBootstrap(
  user: BootstrapUser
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
  const profileSync = await ensureBootstrapProfile(admin, user, check.email);
  if (!profileSync.ok) {
    if (profileSync.status === "profile_mismatch") {
      return {
        status: "profile_mismatch",
        initialized: false,
        message: profileSync.message,
      };
    }
    return { status: "error", message: profileSync.message };
  }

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
  if (payload?.status === "profile_mismatch") {
    return {
      status: "profile_mismatch",
      initialized: false,
      message: "Database profile verification failed during bootstrap.",
    };
  }

  return {
    status: "error",
    message: `Unexpected bootstrap state: ${payload?.status ?? "unknown"}`,
  };
}
