import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/permissions";
import { getAppBranding } from "@/lib/settings";
import { LoginForm } from "@/components/auth/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const [ctx, branding] = await Promise.all([getAuthContext(), getAppBranding()]);
  if (ctx?.isAdminOrRep) {
    redirect("/admin");
  }
  return <LoginForm appName={branding.appName} />;
}
