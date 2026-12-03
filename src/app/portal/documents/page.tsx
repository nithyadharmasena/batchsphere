import { requireAuth } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { PortalDocumentsClient } from "@/components/portal/documents-client";

export default async function PortalDocumentsPage() {
  await requireAuth();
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
          Download official batch handbooks, timetables, and module resources.
        </p>
      </div>
      <PortalDocumentsClient documents={documents ?? []} />
    </div>
  );
}
