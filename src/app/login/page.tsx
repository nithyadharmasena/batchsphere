import { getAppBranding } from "@/lib/settings";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage() {
  const branding = await getAppBranding();
  return <LoginForm appName={branding.appName} />;
}
