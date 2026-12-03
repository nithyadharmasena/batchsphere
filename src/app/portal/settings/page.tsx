import { requireAuth } from "@/lib/auth/permissions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default async function PortalSettingsPage() {
  const ctx = await requireAuth();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account Settings</h1>
        <p className="text-sm text-muted-foreground">Manage your account preferences and active roles.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Account & Roles</CardTitle>
          <CardDescription>{ctx.email}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">Assigned Roles:</p>
          <div className="flex flex-wrap gap-2">
            {ctx.roles.map((r) => (
              <Badge key={r} className="capitalize">
                {r.replace(/_/g, " ")}
              </Badge>
            ))}
          </div>
          <p className="pt-2 text-xs text-muted-foreground">
            Use the theme toggle in the top header to switch between Light and Dark mode.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
