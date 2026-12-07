import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import {
  getClearedStudentSessionCookieOptions,
  getStudentSession,
  revokeStudentSession,
  STUDENT_SESSION_COOKIE_NAME,
} from "@/lib/auth/student-session";
import { getClientIp } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? null;

  let rawToken = "";
  try {
    const cookieStore = await cookies();
    rawToken = cookieStore.get(STUDENT_SESSION_COOKIE_NAME)?.value?.trim() ?? "";
  } catch {
    rawToken = "";
  }

  const activeSession = await getStudentSession();
  if (rawToken) {
    await revokeStudentSession(rawToken);
  }

  if (activeSession) {
    await recordAuditLog({
      actorType: "student",
      studentActorId: activeSession.studentId,
      action: "STUDENT_LOGOUT",
      category: "auth_student",
      status: "success",
      entityType: "student_session",
      entityId: activeSession.sessionId,
      metadata: {
        registration_number: activeSession.registrationNumber,
      },
      ipAddress: ip,
      userAgent,
    });
  }

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(
    STUDENT_SESSION_COOKIE_NAME,
    "",
    getClearedStudentSessionCookieOptions()
  );

  return response;
}
