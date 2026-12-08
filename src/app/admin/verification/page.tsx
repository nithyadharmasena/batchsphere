import { createClient } from "@/lib/supabase/server";
import { requirePermission } from "@/lib/auth/permissions";
import { VerificationQueue } from "@/components/admin/verification-queue";
import type { Student } from "@/types/database";

export default async function AdminVerificationPage() {
  await requirePermission("students.verify");
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("students")
    .select("*")
    .in("verification_status", ["pending", "unverified", "verified", "rejected"])
    .order("created_at", { ascending: true })
    .limit(2000);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Student Verification</h1>
        <p className="text-sm text-muted-foreground">
          Review and verify self-registered batch students before granting full portal access.
        </p>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load the verification queue right now. Please refresh to try again.
        </div>
      )}
      <VerificationQueue initialPending={(data ?? []) as Student[]} />
    </div>
  );
}
