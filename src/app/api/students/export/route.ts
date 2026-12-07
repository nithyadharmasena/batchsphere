import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { recordAuditLog } from "@/lib/audit";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";

const EXPORT_CHUNK_SIZE = 1000;
const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

function escapeCsv(val: unknown): string {
  let str = String(val ?? "");
  if (FORMULA_TRIGGER_RE.test(str)) {
    str = `'${str}`;
  }
  return str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")
    ? `"${str.replace(/"/g, '""')}"`
    : str;
}

export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rateLimit = checkRateLimit(`students-export:${ctx.userId}:${getClientIp(request)}`, {
    limit: 15,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many export requests. Please try again shortly.");
  }

  const supabase = await createClient();
  const allStudents: Array<{
    registration_number: string;
    index_number: string | null;
    full_name: string;
    email: string | null;
    phone: string | null;
    status: string;
    verification_status: string;
    department: unknown;
  }> = [];

  for (let from = 0; ; from += EXPORT_CHUNK_SIZE) {
    const { data, error } = await supabase
      .from("students")
      .select(
        "registration_number, index_number, full_name, email, phone, status, verification_status, department:departments(code)"
      )
      .order("registration_number", { ascending: true })
      .range(from, from + EXPORT_CHUNK_SIZE - 1);

    if (error) {
      console.error("[students/export] Failed to load students:", error.message);
      return NextResponse.json(
        { error: "Failed to export student records." },
        { status: 500 }
      );
    }

    const batch = data ?? [];
    allStudents.push(...batch);
    if (batch.length < EXPORT_CHUNK_SIZE) {
      break;
    }
  }

  const headers = [
    "registration_number",
    "index_number",
    "full_name",
    "email",
    "phone",
    "department_code",
    "status",
    "verification_status",
  ];

  const lines = [
    headers.join(","),
    ...allStudents.map((s) => {
      const dept = s.department as unknown as { code?: string } | null;
      return [
        s.registration_number,
        s.index_number ?? "",
        s.full_name,
        s.email ?? "",
        s.phone ?? "",
        dept?.code ?? "",
        s.status,
        s.verification_status,
      ]
        .map(escapeCsv)
        .join(",");
    }),
  ];

  const auditResult = await recordAuditLog({
    actorId: ctx.userId,
    action: "EXPORT_STUDENTS",
    entityType: "student",
    newValues: { exported_count: allStudents.length },
  });
  if (!auditResult.ok) {
    console.warn("[students/export] Audit log failed:", auditResult.error);
  }

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="batchsphere-students-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
