import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { StudentStatus, VerificationStatus } from "@/types/database";

export const STUDENT_SESSION_COOKIE_NAME = "bs_student_session";
export const STUDENT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const LAST_SEEN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface StudentSessionIdentity {
  sessionId: string;
  studentId: string;
  profileId: string | null;
  registrationNumber: string;
  studentCode: string | null;
  fullName: string;
  nameWithInitials: string | null;
  email: string | null;
  departmentId: string | null;
  departmentName: string | null;
  departmentCode: string | null;
  status: StudentStatus;
  verificationStatus: VerificationStatus;
}

/**
 * Normalizes a student registration number or student ID for consistent matching.
 */
export function normalizeStudentIdentifier(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toUpperCase();
}

/**
 * Normalizes a National Identity Card (NIC) string by stripping whitespace/hyphens and uppercasing.
 */
export function normalizeNic(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, "").toUpperCase();
}

/**
 * Validates and normalizes a YYYY-MM-DD date of birth string.
 * Returns null if the string is malformed or represents an invalid calendar date.
 */
export function normalizeDob(raw: string): string | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  return trimmed;
}

/**
 * Constant-time equality check over SHA-256 digests so lengths never leak timing info.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function generateStudentSessionToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashClientIp(ip: string): string {
  return crypto.createHash("sha256").update(ip, "utf8").digest("hex");
}

export function getStudentSessionCookieOptions(expiresAt?: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STUDENT_SESSION_TTL_SECONDS,
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export function getClearedStudentSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  };
}

export async function createStudentSession(params: {
  studentId: string;
  ip?: string | null;
  userAgent?: string | null;
}): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const token = generateStudentSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + STUDENT_SESSION_TTL_SECONDS * 1000);
  const admin = createAdminClient();

  const { data, error } = await admin
    .from("student_sessions")
    .insert({
      student_id: params.studentId,
      token_hash: tokenHash,
      expires_at: expiresAt.toISOString(),
      ip_hash: params.ip ? hashClientIp(params.ip) : null,
      user_agent: params.userAgent ? params.userAgent.slice(0, 512) : null,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create student session");
  }

  return { token, sessionId: data.id, expiresAt };
}

export async function revokeStudentSession(token?: string | null): Promise<void> {
  let rawToken = token?.trim() ?? "";
  if (!rawToken) {
    try {
      const cookieStore = await cookies();
      rawToken = cookieStore.get(STUDENT_SESSION_COOKIE_NAME)?.value?.trim() ?? "";
    } catch {
      rawToken = "";
    }
  }

  if (!rawToken || rawToken.length > 256) {
    return;
  }

  try {
    const admin = createAdminClient();
    const tokenHash = hashSessionToken(rawToken);
    const { error } = await admin
      .from("student_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("token_hash", tokenHash)
      .is("revoked_at", null);

    if (error) {
      console.error("[student-session] Failed to revoke session:", error.message);
    }
  } catch (err) {
    console.error(
      "[student-session] Unexpected error revoking session:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }
}

export const getStudentSession = cache(async (): Promise<StudentSessionIdentity | null> => {
  let rawToken = "";
  try {
    const cookieStore = await cookies();
    rawToken = cookieStore.get(STUDENT_SESSION_COOKIE_NAME)?.value?.trim() ?? "";
  } catch {
    return null;
  }

  if (!rawToken || rawToken.length > 256) {
    return null;
  }

  try {
    const tokenHash = hashSessionToken(rawToken);
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("student_sessions")
      .select(
        "id, student_id, token_hash, expires_at, revoked_at, last_seen_at, student:students(id, profile_id, registration_number, student_id, full_name, name_with_initials, email, department_id, status, verification_status, department:departments(id, name, code))"
      )
      .eq("token_hash", tokenHash)
      .is("revoked_at", null)
      .maybeSingle();

    if (error) {
      console.error("[student-session] Failed to verify session:", error.message);
      return null;
    }

    if (!data || !constantTimeEqual(data.token_hash, tokenHash)) {
      return null;
    }

    if (data.revoked_at !== null || Date.parse(data.expires_at) <= Date.now()) {
      return null;
    }

    const student = data.student as unknown as {
      id: string;
      profile_id: string | null;
      registration_number: string;
      student_id: string | null;
      full_name: string;
      name_with_initials: string | null;
      email: string | null;
      department_id: string | null;
      status: StudentStatus;
      verification_status: VerificationStatus;
      department: { id: string; name: string; code: string } | null;
    } | null;

    if (!student || student.status !== "active" || student.verification_status === "rejected") {
      return null;
    }

    const lastSeenMs = Date.parse(data.last_seen_at);
    if (!Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > LAST_SEEN_TOUCH_INTERVAL_MS) {
      void admin
        .from("student_sessions")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", data.id)
        .then(({ error: touchErr }) => {
          if (touchErr) {
            console.warn("[student-session] Failed to update last_seen_at:", touchErr.message);
          }
        });
    }

    return {
      sessionId: data.id,
      studentId: student.id,
      profileId: student.profile_id,
      registrationNumber: student.registration_number,
      studentCode: student.student_id,
      fullName: student.full_name,
      nameWithInitials: student.name_with_initials,
      email: student.email,
      departmentId: student.department_id,
      departmentName: student.department?.name ?? null,
      departmentCode: student.department?.code ?? null,
      status: student.status,
      verificationStatus: student.verification_status,
    };
  } catch (err) {
    console.error(
      "[student-session] Unexpected error verifying session:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return null;
  }
});
