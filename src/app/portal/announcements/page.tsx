import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";

export default async function PortalAnnouncementsPage() {
  await requireAuth();
  const supabase = await createClient();

  const { data: announcements, error } = await supabase
    .from("announcements")
    .select("*")
    .order("is_pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Announcements</h1>
        <p className="text-sm text-muted-foreground">Official batch notices and updates.</p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load announcements right now. Please refresh to try again.
        </div>
      )}

      <div className="space-y-3">
        {(announcements ?? []).length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No announcements posted yet.
            </CardContent>
          </Card>
        ) : (
          announcements?.map((a) => (
            <Card key={a.id} className="glass-surface">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">{a.title}</CardTitle>
                  <CardDescription>{formatDateTime(a.published_at)}</CardDescription>
                </div>
                <Badge
                  variant={
                    a.priority === "urgent"
                      ? "destructive"
                      : a.priority === "important"
                        ? "warning"
                        : "secondary"
                  }
                  className="shrink-0 capitalize"
                >
                  {a.priority}
                </Badge>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                  {a.content}
                </p>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
