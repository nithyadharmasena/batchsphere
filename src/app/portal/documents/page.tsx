import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalDocumentsClient } from "@/components/portal/documents-client";

export default async function PortalDocumentsPage() {
  await requireAuth();
  const supabase = await createClient();

  const { data: documents, error } = await supabase
    .from("documents")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Documents & Resources</h1>
        <p className="text-sm text-muted-foreground">
          Download official batch handbooks, timetables, and module resources.
        </p>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load documents right now. Please refresh to try again.
        </div>
      )}
      <PortalDocumentsClient documents={documents ?? []} />
    </div>
  );
}
