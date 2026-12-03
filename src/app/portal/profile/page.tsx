import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function PortalProfilePage() {
  const ctx = await requireAuth();
  const supabase = await createClient();

  const { data: student } = await supabase
    .from("students")
    .select("*, department:departments(code, name)")
    .eq("profile_id", ctx.userId)
    .maybeSingle();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My Profile</h1>
        <p className="text-sm text-muted-foreground">Your batch identity, verification status, and contact details.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{ctx.fullName}</CardTitle>
          <CardDescription>{ctx.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {student ? (
            <>
              <div className="flex gap-2">
                <Badge>{student.status}</Badge>
                <Badge variant="outline">{student.verification_status}</Badge>
              </div>
              <p><span className="text-muted-foreground">Registration No:</span> <span className="font-mono">{student.registration_number}</span></p>
              <p><span className="text-muted-foreground">Department:</span> {student.department?.name ?? "Unassigned"}</p>
              <p><span className="text-muted-foreground">Phone:</span> {student.phone ?? "Not provided"}</p>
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
