import { getAppBranding } from "@/lib/settings";
import { RegisterForm } from "@/components/auth/register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const branding = await getAppBranding();
  return <RegisterForm appName={branding.appName} />;
}
