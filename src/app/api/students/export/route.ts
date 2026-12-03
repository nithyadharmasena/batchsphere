import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";

export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx || !hasPermission(ctx, "students.import_export")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: students, error } = await supabase
    .from("students")
    .select("registration_number, index_number, full_name, email, phone, status, verification_status, department:departments(code)")
    .order("registration_number", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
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

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? "");
    return str.includes(",") || str.includes('"') || str.includes("\n")
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };

  const lines = [
    headers.join(","),
    ...(students ?? []).map((s) => {
      const dept = s.department as unknown as { code?: string } | null;
      return [
        s.registration_number,
        s.index_number ?? "",
        s.full_name,
        s.email,
        s.phone ?? "",
        dept?.code ?? "",
        s.status,
        s.verification_status,
      ]
        .map(escapeCsv)
        .join(",");
    }),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="batchsphere-students-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
