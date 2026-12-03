import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function AdminSettingsPage() {
  await requirePermission("settings.manage");
  const supabase = await createClient();

  const { data: settings } = await supabase.from("system_settings").select("*").order("key");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">System Settings</h1>
        <p className="text-sm text-muted-foreground">
          Batch-wide configuration, registration policies, and GPA rules.
        </p>
      </div>

      <div className="grid gap-4">
        {(settings ?? []).map((s) => (
          <Card key={s.key}>
            <CardHeader>
              <CardTitle className="font-mono text-sm">{s.key}</CardTitle>
              <CardDescription>{s.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
                {JSON.stringify(s.value, null, 2)}
              </pre>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
