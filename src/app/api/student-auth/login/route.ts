import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/audit";
import { escapeLikePattern } from "@/lib/auth/redirects";
import { getPortalPolicy, resolveStudentLandingPath } from "@/lib/settings";
import {
  constantTimeEqual,
  createStudentSession,
  getStudentSessionCookieOptions,
  normalizeDob,
  normalizeNic,
  normalizeStudentIdentifier,
  STUDENT_SESSION_COOKIE_NAME,
} from "@/lib/auth/student-session";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const GENERIC_LOGIN_ERROR = "Invalid student credentials or ineligible account.";

const studentLoginSchema = z
  .object({
    identifier: z.string().trim().min(2, "Student ID or Registration Number is required").max(64),
    nic: z.string().trim().min(5, "NIC Number is required").max(32),
    date_of_birth: z
      .string()
      .trim()
      .min(8, "Date of Birth is required")
      .max(20)
      .refine((val) => normalizeDob(val) !== null, {
        message: "Date of Birth must be a valid YYYY-MM-DD date",
      }),
  })
  .strict();

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? null;

  const ipLimit = checkRateLimit(`student-login:ip:${ip}`, {
    limit: 10,
    windowMs: FIFTEEN_MINUTES_MS,
  });
  if (!ipLimit.allowed) {
    return createRateLimitResponse(
      ipLimit,
      "Too many login attempts. Please try again in a few minutes."
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = studentLoginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide a valid Student ID, NIC Number, and Date of Birth." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const normalizedIdentifier = normalizeStudentIdentifier(parsed.data.identifier);
  const normalizedNic = normalizeNic(parsed.data.nic);
  const normalizedDob = normalizeDob(parsed.data.date_of_birth);

  if (normalizedIdentifier.length < 2 || normalizedNic.length < 5 || !normalizedDob) {
    return NextResponse.json(
      { error: "Please provide a valid Student ID, NIC Number, and Date of Birth." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const idLimit = checkRateLimit(`student-login:id:${normalizedIdentifier}`, {
    limit: 5,
    windowMs: FIFTEEN_MINUTES_MS,
  });
  if (!idLimit.allowed) {
    return createRateLimitResponse(
      idLimit,
      "Too many login attempts for this Student ID. Please try again later."
    );
  }

  try {
    const admin = createAdminClient();
    const escapedId = escapeLikePattern(normalizedIdentifier);

    const [byRegRes, byCodeRes] = await Promise.all([
      admin
        .from("students")
        .select(
          "id, registration_number, student_id, full_name, nic_normalized, date_of_birth, status, verification_status"
        )
        .ilike("registration_number", escapedId)
        .maybeSingle(),
      admin
        .from("students")
        .select(
          "id, registration_number, student_id, full_name, nic_normalized, date_of_birth, status, verification_status"
        )
        .ilike("student_id", escapedId)
        .maybeSingle(),
    ]);

    if (byRegRes.error || byCodeRes.error) {
      console.error(
        "[student-auth/login] Lookup error:",
        byRegRes.error?.message ?? byCodeRes.error?.message
      );
      return NextResponse.json(
        { error: "Unable to process sign-in right now. Please try again." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const student = byRegRes.data ?? byCodeRes.data;

    const storedNic = student?.nic_normalized ? normalizeNic(student.nic_normalized) : "";
    const storedDob = student?.date_of_birth ? normalizeDob(student.date_of_birth) ?? "" : "";

    const nicMatches = storedNic.length > 0 && constantTimeEqual(storedNic, normalizedNic);
    const dobMatches = storedDob.length > 0 && constantTimeEqual(storedDob, normalizedDob);
    const isEligible =
      Boolean(student) &&
      student!.status === "active" &&
      student!.verification_status !== "rejected";

    if (!student || !nicMatches || !dobMatches || !isEligible) {
      let reason = "invalid_credentials";
      if (!student) {
        reason = "student_not_found";
      } else if (!storedNic || !storedDob) {
        reason = "credentials_not_configured";
      } else if (!nicMatches || !dobMatches) {
        reason = "credential_mismatch";
      } else if (!isEligible) {
        reason = "ineligible_status";
      }

      await recordAuditLog({
        actorType: "student",
        studentActorId: student?.id ?? null,
        action: "STUDENT_LOGIN_FAILED",
        category: "auth_student",
        status: "failure",
        entityType: "student_session",
        entityId: student?.id ?? null,
        metadata: {
          reason,
          identifier_hint: normalizedIdentifier.slice(0, 24),
        },
        ipAddress: ip,
        userAgent,
      });

      return NextResponse.json(
        { error: GENERIC_LOGIN_ERROR },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { token, sessionId, expiresAt } = await createStudentSession({
      studentId: student.id,
      ip,
      userAgent,
    });

    await recordAuditLog({
      actorType: "student",
      studentActorId: student.id,
      action: "STUDENT_LOGIN",
      category: "auth_student",
      status: "success",
      entityType: "student_session",
      entityId: sessionId,
      metadata: {
        registration_number: student.registration_number,
      },
      ipAddress: ip,
      userAgent,
    });

    const portalPolicy = await getPortalPolicy();
    const redirectTo = resolveStudentLandingPath(portalPolicy);

    const response = NextResponse.json(
      { ok: true, redirectTo },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );

    response.cookies.set(
      STUDENT_SESSION_COOKIE_NAME,
      token,
      getStudentSessionCookieOptions(expiresAt)
    );

    return response;
  } catch (err) {
    console.error(
      "[student-auth/login] Unexpected error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Unable to process sign-in right now. Please try again." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
