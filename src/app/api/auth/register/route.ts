import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mergeAndValidateSetting } from "@/lib/settings";
import { studentRegistrationSchema } from "@/lib/validations/schemas";
import {
  escapeLikePattern,
  resolveSafeOrigin,
} from "@/lib/auth/redirects";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const NEUTRAL_CONFIRMATION_MESSAGE =
  "If this email is eligible, a confirmation link has been sent. Please check your inbox.";

function resolveCanonicalOrigin(requestUrl: string): string {
  return resolveSafeOrigin(
    requestUrl,
    process.env.NEXT_PUBLIC_SITE_URL,
    "[auth/register]"
  );
}

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const ipRateLimit = checkRateLimit(`auth:register:ip:${clientIp}`, {
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });
  if (!ipRateLimit.allowed) {
    return createRateLimitResponse(
      ipRateLimit,
      "Too many registration attempts. Please try again later."
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = studentRegistrationSchema.safeParse(rawBody);
  if (!parsed.success) {
    const flat = parsed.error.flatten();
    const firstFieldError = Object.values(flat.fieldErrors).flat()[0];
    return NextResponse.json(
      { error: firstFieldError ?? "Please check your registration details." },
      { status: 400 }
    );
  }

  const { fullName, registrationNumber, email, password } = parsed.data;

  const emailRateLimit = checkRateLimit(`auth:register:email:${email}`, {
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });
  if (!emailRateLimit.allowed) {
    return createRateLimitResponse(
      emailRateLimit,
      "Too many registration attempts for this email. Please try again later."
    );
  }

  const admin = createAdminClient();

  const { data: policyRow, error: policyError } = await admin
    .from("system_settings")
    .select("value")
    .eq("key", "registration_policy")
    .maybeSingle();

  if (policyError) {
    console.error("[auth/register] Failed to load registration_policy:", policyError.message);
    return NextResponse.json(
      { error: "Unable to process registration right now." },
      { status: 500 }
    );
  }

  const policy = mergeAndValidateSetting("registration_policy", policyRow?.value).value;

  if (!policy.allow_self_registration) {
    return NextResponse.json(
      { error: "Self-registration is currently disabled." },
      { status: 403 }
    );
  }

  const allowedDomains = policy.allowed_email_domains
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const emailDomain = email.split("@")[1]?.toLowerCase() ?? "";
  if (allowedDomains.length > 0 && !allowedDomains.includes(emailDomain)) {
    return NextResponse.json(
      { error: "Registration is restricted to approved university email domains." },
      { status: 403 }
    );
  }

  const [{ data: existingByRegRows, error: regCheckError }, { data: existingByEmailPreRows, error: emailPreCheckError }] =
    await Promise.all([
      admin
        .from("students")
        .select("id, email, profile_id")
        .ilike("registration_number", escapeLikePattern(registrationNumber))
        .limit(1),
      admin
        .from("students")
        .select("id, profile_id, registration_number")
        .ilike("email", escapeLikePattern(email))
        .limit(1),
    ]);

  if (regCheckError) {
    console.error("[auth/register] Registration number check failed:", regCheckError.message);
    return NextResponse.json(
      { error: "Unable to process registration right now." },
      { status: 500 }
    );
  }

  if (emailPreCheckError) {
    console.error("[auth/register] Email pre-check failed:", emailPreCheckError.message);
    return NextResponse.json(
      { error: "Unable to process registration right now." },
      { status: 500 }
    );
  }

  const existingByReg = existingByRegRows?.[0] ?? null;
  if (
    existingByReg &&
    (existingByReg.profile_id !== null ||
      (existingByReg.email?.toLowerCase() ?? null) !== email)
  ) {
    return NextResponse.json(
      { ok: true, message: NEUTRAL_CONFIRMATION_MESSAGE },
      { status: 200 }
    );
  }

  const existingByEmailPre = existingByEmailPreRows?.[0] ?? null;
  if (
    existingByEmailPre &&
    (existingByEmailPre.profile_id !== null ||
      existingByEmailPre.registration_number.toLowerCase() !== registrationNumber.toLowerCase())
  ) {
    return NextResponse.json(
      { ok: true, message: NEUTRAL_CONFIRMATION_MESSAGE },
      { status: 200 }
    );
  }

  const origin = resolveCanonicalOrigin(request.url);
  const supabase = await createClient();
  const { data, error: signUpError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
        registration_number: registrationNumber,
      },
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (signUpError) {
    console.error("[auth/register] signUp failed:", {
      status: signUpError.status ?? null,
      code: signUpError.code ?? null,
      message: signUpError.message,
    });
    if (signUpError.code === "user_already_exists") {
      return NextResponse.json(
        { ok: true, message: NEUTRAL_CONFIRMATION_MESSAGE },
        { status: 200 }
      );
    }
    if (signUpError.code === "over_email_send_rate_limit" || signUpError.status === 429) {
      return NextResponse.json(
        { error: "Too many confirmation emails requested. Please wait and try again." },
        { status: 429 }
      );
    }
    if (signUpError.code === "weak_password") {
      return NextResponse.json(
        { error: "Password does not meet security requirements. Please choose a stronger password." },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Unable to complete registration. Please check your details and try again." },
      { status: 400 }
    );
  }

  if (!data.user) {
    console.error("[auth/register] signUp returned no user without error", {
      hasUser: false,
      hasSession: Boolean(data.session),
    });
    return NextResponse.json(
      { error: "Unable to create account right now. Please try again." },
      { status: 500 }
    );
  }

  if (!Array.isArray(data.user.identities)) {
    console.error("[auth/register] signUp returned user with missing identities metadata", {
      hasUser: true,
      hasIdentities: false,
      hasSession: Boolean(data.session),
    });
    return NextResponse.json(
      { error: "Unable to complete registration right now. Please try again." },
      { status: 500 }
    );
  }

  // With Confirm Email enabled, Supabase returns identities: [] for an existing email.
  // Return the same neutral response ONLY when identities is explicitly an empty array.
  if (data.user.identities.length === 0) {
    console.warn("[auth/register] signUp returned empty identities", {
      hasUser: true,
      identityCount: 0,
      hasSession: Boolean(data.session),
    });
    return NextResponse.json({
      ok: true,
      message: NEUTRAL_CONFIRMATION_MESSAGE,
    });
  }

  const newUserId = data.user.id;
  const isEmailConfirmed = Boolean(data.user.email_confirmed_at);
  let createdStudentId: string | null = null;

  try {
    const { data: existingByEmailRows, error: emailLookupError } = await admin
      .from("students")
      .select("id, profile_id, registration_number, status, verification_status")
      .ilike("email", escapeLikePattern(email))
      .limit(1);

    if (emailLookupError) {
      throw emailLookupError;
    }

    const existingByEmail = existingByEmailRows?.[0] ?? null;

    if (existingByEmail) {
      if (existingByEmail.registration_number.toLowerCase() !== registrationNumber.toLowerCase()) {
        const conflictErr = new Error(
          "Email matches an existing student record with a different registration number."
        ) as Error & { code?: string };
        conflictErr.code = "23505";
        throw conflictErr;
      }

      if (existingByEmail.profile_id === newUserId) {
        // Already linked atomically by handle_new_user() when confirmed; preserve pre-imported statuses.
      } else if (existingByEmail.profile_id === null) {
        // Defer linking unconfirmed users to email verification (on_auth_user_confirmed + /auth/callback)
        if (isEmailConfirmed) {
          const { data: linkedRow, error: linkError } = await admin
            .from("students")
            .update({ profile_id: newUserId })
            .eq("id", existingByEmail.id)
            .is("profile_id", null)
            .select("id")
            .maybeSingle();

          if (linkError) {
            throw linkError;
          }
          if (!linkedRow) {
            const conflictErr = new Error("Student record was linked concurrently.") as Error & {
              code?: string;
            };
            conflictErr.code = "23505";
            throw conflictErr;
          }
        }
      } else {
        const conflictErr = new Error("Student record belongs to another user.") as Error & {
          code?: string;
        };
        conflictErr.code = "23505";
        throw conflictErr;
      }
    } else {
      const { data: insertedStudent, error: insertError } = await admin
        .from("students")
        .insert({
          profile_id: newUserId,
          registration_number: registrationNumber,
          full_name: fullName,
          email,
          status: "pending_verification",
          verification_status: "pending",
        })
        .select("id")
        .single();

      if (insertError) {
        throw insertError;
      }

      createdStudentId = insertedStudent.id;
    }

    console.info("[auth/register] Registration succeeded", {
      hasUser: true,
      identityCount: data.user.identities.length,
      hasSession: Boolean(data.session),
      linkedExistingStudent: createdStudentId === null,
    });

    return NextResponse.json(
      {
        ok: true,
        message: NEUTRAL_CONFIRMATION_MESSAGE,
      },
      { status: 201 }
    );
  } catch (err) {
    if (createdStudentId) {
      try {
        const { error: cleanupStudentErr } = await admin
          .from("students")
          .delete()
          .eq("id", createdStudentId)
          .eq("profile_id", newUserId);

        if (cleanupStudentErr) {
          console.error(
            "[auth/register] Failed to clean up created student row:",
            createdStudentId,
            cleanupStudentErr.message
          );
        }
      } catch (cleanupErr) {
        console.error(
          "[auth/register] Unexpected error cleaning up created student row:",
          createdStudentId,
          cleanupErr instanceof Error ? cleanupErr.message : "Unknown error"
        );
      }
    }

    try {
      const { error: deleteUserErr } = await admin.auth.admin.deleteUser(newUserId);
      if (deleteUserErr) {
        console.error(
          "[auth/register] Failed to roll back Auth user:",
          newUserId,
          deleteUserErr.message
        );
      }
    } catch (rollbackErr) {
      console.error(
        "[auth/register] Unexpected error rolling back Auth user:",
        newUserId,
        rollbackErr instanceof Error ? rollbackErr.message : "Unknown error"
      );
    }

    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === "23505") {
      return NextResponse.json(
        { ok: true, message: NEUTRAL_CONFIRMATION_MESSAGE },
        { status: 200 }
      );
    }

    console.error(
      "[auth/register] Post-signup provisioning failed:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Registration could not be completed. Please try again." },
      { status: 500 }
    );
  }
}
