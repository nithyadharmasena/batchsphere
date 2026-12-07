import { FileText } from "lucide-react";
import {
  createPortalDataClient,
  getPortalModuleState,
  hasPortalAdminBypass,
  isDepartmentTargetMatch,
  requirePortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { PortalDocumentsClient } from "@/components/portal/documents-client";
import {
  PortalAdminPreviewBanner,
  PortalEmptyState,
  PortalModuleGuardView,
} from "@/components/portal/portal-empty-state";

export default async function PortalDocumentsPage() {
  const ctx = await requirePortalActor();
  const [supabase, portalPolicy] = await Promise.all([
    createPortalDataClient(ctx),
    getPortalPolicy(),
  ]);

  const moduleState = getPortalModuleState(portalPolicy, "documents");
  const adminBypass = hasPortalAdminBypass(ctx);

  if (!adminBypass && (moduleState.isHidden || moduleState.isMaintenance)) {
    return (
      <PortalModuleGuardView
        moduleTitle="Documents & Resources"
        mode={moduleState.isMaintenance ? "maintenance" : "hidden"}
        message={moduleState.maintenanceMessage}
      />
    );
  }

  const { data: rawDocuments, error } = await supabase
    .from("documents")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  const isPrivileged = adminBypass || ctx.isAdminOrRep;
  const isVerifiedStudent = ctx.verificationStatus === "verified";

  const documents = (rawDocuments ?? []).filter((doc) => {
    if (isPrivileged) return true;
    if (!isDepartmentTargetMatch(doc.department_id, ctx.departmentId, false)) {
      return false;
    }
    if (doc.visibility === "reps_only") return false;
    if (doc.visibility === "verified_only") return isVerifiedStudent;
    if (doc.visibility === "all_batch" || doc.visibility === "all") {
      return isVerifiedStudent || portalPolicy.allow_unverified_document_access;
    }
    return false;
  });

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Documents & Resources</h1>
        <p className="text-sm text-muted-foreground">
          Download official batch handbooks, timetables, and module resources.
        </p>
      </div>
      {adminBypass && (moduleState.isHidden || moduleState.isMaintenance) && (
        <PortalAdminPreviewBanner status={moduleState.visibility} />
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load documents right now. Please refresh to try again.
        </div>
      )}
      {documents.length === 0 ? (
        <PortalEmptyState
          icon={FileText}
          title="You're all caught up!"
          description="No documents are available for your account right now. Official batch resources will appear here when published."
        />
      ) : (
        <PortalDocumentsClient documents={documents} />
      )}
    </div>
  );
}
