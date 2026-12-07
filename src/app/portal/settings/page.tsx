import { requirePortalActor } from "@/lib/auth/portal-auth";
import { formatRoleLabel } from "@/lib/auth/role-labels";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function PortalSettingsPage() {
  const ctx = await requirePortalActor();

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your portal preferences and active session details.
        </p>
      </div>

      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">Account & Roles</CardTitle>
          <CardDescription>
            {ctx.email || ctx.registrationNumber || "Student Session"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Authentication Mode</p>
            <p className="font-medium">
              {ctx.authSource === "student_session"
                ? "Verified Student Identity Session"
                : "Administrator / Coordinator Session"}
            </p>
          </div>
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">Assigned Roles</p>
            <div className="flex flex-wrap gap-2">
              {ctx.roles.map((r) => (
                <Badge key={r}>{formatRoleLabel(r)}</Badge>
              ))}
            </div>
          </div>
          <p className="pt-2 text-xs text-muted-foreground">
            Use the theme toggle in the top header to switch between Light and Dark mode.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
