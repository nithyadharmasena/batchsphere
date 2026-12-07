import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mergeAndValidateSetting } from "@/lib/settings";
import { studentRegistrationSchema } from "@/lib/validations/schemas";

const NEUTRAL_CONFIRMATION_MESSAGE =
  "If this email is eligible, a confirmation link has been sent. Please check your inbox.";

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function resolveCanonicalOrigin(requestUrl: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      const isHttps = parsed.protocol === "https:";
      const isLocalHttp =
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
      if ((isHttps || isLocalHttp) && !parsed.username && !parsed.password) {
        return parsed.origin;
      }
      console.warn("[auth/register] Ignoring invalid NEXT_PUBLIC_SITE_URL protocol/credentials.");
    } catch {
      console.warn("[auth/register] Invalid NEXT_PUBLIC_SITE_URL format, falling back to request origin.");
    }
  }
  return new URL(requestUrl).origin;
}

export async function POST(request: Request) {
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

  const { data: existingByRegRows, error: regCheckError } = await admin
    .from("students")
    .select("id, email, profile_id")
    .ilike("registration_number", escapeLikePattern(registrationNumber))
    .limit(1);

  if (regCheckError) {
    console.error("[auth/register] Registration number check failed:", regCheckError.message);
    return NextResponse.json(
      { error: "Unable to process registration right now." },
      { status: 500 }
    );
  }

  const existingByReg = existingByRegRows?.[0] ?? null;

  if (
    existingByReg &&
    (existingByReg.profile_id !== null || existingByReg.email.toLowerCase() !== email)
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
    return NextResponse.json({ error: signUpError.message }, { status: 400 });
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
