import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { DocumentsAdminManager } from "@/components/admin/documents-admin";

export default async function AdminDocumentsPage() {
  const ctx = await requirePermission("documents.manage");
  const supabase = await createClient();

  const { data: documents } = await supabase
    .from("documents")
    .select("*")
    .order("created_at", { ascending: false });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Documents & Resources</h1>
        <p className="text-sm text-muted-foreground">
          Upload lecture handouts, timetables, and batch forms with role-based visibility.
        </p>
      </div>
      <DocumentsAdminManager userId={ctx.userId} documents={documents ?? []} />
    </div>
  );
}
