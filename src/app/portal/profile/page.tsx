import { createPortalDataClient, requirePortalActor } from "@/lib/auth/portal-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function PortalProfilePage() {
  const ctx = await requirePortalActor();
  const supabase = await createPortalDataClient(ctx);

  const [{ data: student }, { data: customDefs }] = await Promise.all([
    ctx.studentId
      ? supabase
          .from("students")
          .select(
            "id, registration_number, student_id, index_number, name_with_initials, full_name, good_name, email, phone, whatsapp, district, school, status, verification_status, custom_fields, department:departments(code, name)"
          )
          .eq("id", ctx.studentId)
          .maybeSingle()
      : ctx.profileId
        ? supabase
            .from("students")
            .select(
              "id, registration_number, student_id, index_number, name_with_initials, full_name, good_name, email, phone, whatsapp, district, school, status, verification_status, custom_fields, department:departments(code, name)"
            )
            .eq("profile_id", ctx.profileId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    supabase
      .from("student_custom_field_definitions")
      .select("key, label, field_type, is_visible_to_student")
      .eq("is_visible_to_student", true)
      .order("sort_order", { ascending: true }),
  ]);

  const dept = student?.department as unknown as { code?: string; name?: string } | null;
  const customValues =
    student?.custom_fields && typeof student.custom_fields === "object" && !Array.isArray(student.custom_fields)
      ? (student.custom_fields as Record<string, unknown>)
      : {};

  const visibleCustomItems = (customDefs ?? [])
    .map((def) => {
      const rawVal = customValues[def.key];
      if (rawVal === null || rawVal === undefined || rawVal === "") return null;
      const formatted =
        typeof rawVal === "boolean" ? (rawVal ? "Yes" : "No") : String(rawVal);
      return { key: def.key, label: def.label, value: formatted };
    })
    .filter((item): item is { key: string; label: string; value: string } => item !== null);

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My Profile</h1>
        <p className="text-sm text-muted-foreground">
          Your batch identity, verification status, and academic details.
        </p>
      </div>

      <Card className="glass-surface">
        <CardHeader>
          <CardTitle>{student?.full_name ?? ctx.fullName}</CardTitle>
          <CardDescription>
            {student?.email || ctx.email || student?.registration_number || "Student Account"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {student ? (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge className="capitalize">{student.status.replace(/_/g, " ")}</Badge>
                <Badge variant="outline" className="capitalize">
                  {student.verification_status.replace(/_/g, " ")}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="text-xs text-muted-foreground">Registration No</span>
                  <p className="font-mono font-medium">{student.registration_number}</p>
                </div>
                {student.student_id && (
                  <div>
                    <span className="text-xs text-muted-foreground">Student ID</span>
                    <p className="font-mono font-medium">{student.student_id}</p>
                  </div>
                )}
                {student.index_number && (
                  <div>
                    <span className="text-xs text-muted-foreground">Index Number</span>
                    <p className="font-mono font-medium">{student.index_number}</p>
                  </div>
                )}
                {student.name_with_initials && (
                  <div>
                    <span className="text-xs text-muted-foreground">Name with Initials</span>
                    <p className="font-medium">{student.name_with_initials}</p>
                  </div>
                )}
                <div>
                  <span className="text-xs text-muted-foreground">Department</span>
                  <p className="font-medium">
                    {dept ? `${dept.code ? `${dept.code} — ` : ""}${dept.name ?? ""}` : "Unassigned"}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Phone</span>
                  <p className="font-medium">{student.phone ?? "Not provided"}</p>
                </div>
                {student.whatsapp && (
                  <div>
                    <span className="text-xs text-muted-foreground">WhatsApp</span>
                    <p className="font-medium">{student.whatsapp}</p>
                  </div>
                )}
                {student.district && (
                  <div>
                    <span className="text-xs text-muted-foreground">District</span>
                    <p className="font-medium">{student.district}</p>
                  </div>
                )}
                {student.school && (
                  <div>
                    <span className="text-xs text-muted-foreground">School</span>
                    <p className="font-medium">{student.school}</p>
                  </div>
                )}
                {visibleCustomItems.map((item) => (
                  <div key={item.key}>
                    <span className="text-xs text-muted-foreground">{item.label}</span>
                    <p className="font-medium">{item.value}</p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-muted-foreground">
              No linked student record found for this account yet.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
