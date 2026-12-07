import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/permissions";
import { getStudentSession } from "@/lib/auth/student-session";
import { getAppBranding } from "@/lib/settings";
import { StudentLoginForm } from "@/components/auth/student-login-form";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const studentSession = await getStudentSession();
  if (studentSession) {
    redirect("/portal");
  }

  const ctx = await getAuthContext();
  if (ctx) {
    redirect(ctx.isAdminOrRep ? "/admin" : "/portal");
  }

  const branding = await getAppBranding();

  return (
    <StudentLoginForm
      appName={branding.appName}
      tagline={branding.tagline}
      logoUrl={branding.logoUrl}
    />
  );
}
