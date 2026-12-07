import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { DocumentsAdminManager } from "@/components/admin/documents-admin";

export default async function AdminDocumentsPage() {
  const ctx = await requirePermission("documents.manage");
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
          Upload lecture handouts, timetables, and batch forms with role-based visibility.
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
      <DocumentsAdminManager userId={ctx.userId} documents={documents ?? []} />
    </div>
  );
}
