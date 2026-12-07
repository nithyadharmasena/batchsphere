import { redirect } from "next/navigation";
import { getAuthContext, hasPermission } from "@/lib/auth/permissions";
import { getAppBranding } from "@/lib/settings";
import { AdminLoginForm } from "@/components/auth/admin-login-form";

export const dynamic = "force-dynamic";

interface AdminLoginPageProps {
  searchParams: Promise<{ error?: string; redirectTo?: string }>;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const [ctx, branding, params] = await Promise.all([
    getAuthContext(),
    getAppBranding(),
    searchParams,
  ]);

  if (ctx && hasPermission(ctx, "admin.access")) {
    redirect("/admin");
  }

  return (
    <AdminLoginForm
      appName={branding.appName}
      logoUrl={branding.logoUrl}
      initialError={params.error ?? null}
      initialRedirectTo={params.redirectTo ?? null}
    />
  );
}
