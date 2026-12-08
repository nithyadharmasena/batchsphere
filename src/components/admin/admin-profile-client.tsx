"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Mail,
  Save,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { formatRoleLabel, isSuperAdmin } from "@/lib/auth/role-labels";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type ThemePreference = "light" | "dark" | "system";

export interface AdminProfileClientProps {
  profile: {
    id: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
    themePreference: ThemePreference;
    createdAt: string | null;
    updatedAt: string | null;
  };
  roles: string[];
  permissions: string[];
  assignedDepartment: { id: string; code: string; name: string } | null;
  isDepartmentScoped: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function resolveSafeAvatarUrl(url?: string | null): string | null {
  const candidate = url?.trim();
  if (!candidate) return null;
  if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" ? candidate : null;
  } catch {
    return null;
  }
}

export function AdminProfileClient({
  profile,
  roles,
  permissions,
  assignedDepartment,
  isDepartmentScoped,
}: AdminProfileClientProps) {
  const router = useRouter();
  const { setTheme } = useTheme();

  const [savedName, setSavedName] = React.useState(profile.fullName);
  const [savedTheme, setSavedTheme] = React.useState<ThemePreference>(
    profile.themePreference
  );
  const [fullName, setFullName] = React.useState(profile.fullName);
  const [themePreference, setThemePreference] = React.useState<ThemePreference>(
    profile.themePreference
  );
  const [saving, setSaving] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [avatarError, setAvatarError] = React.useState(false);

  const safeAvatarUrl = React.useMemo(
    () => resolveSafeAvatarUrl(profile.avatarUrl),
    [profile.avatarUrl]
  );

  React.useEffect(() => {
    setAvatarError(false);
  }, [safeAvatarUrl]);

  const trimmedName = fullName.trim();
  const hasChanges =
    trimmedName !== savedName.trim() || themePreference !== savedTheme;
  const isSuper = isSuperAdmin(roles);
  const hasWildcard = permissions.includes("*");
  const sortedPermissions = React.useMemo(
    () => [...permissions].filter((p) => p !== "*").sort(),
    [permissions]
  );

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      const msg = "Display name must be between 2 and 120 characters.";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setErrorMessage(null);
    setSaving(true);
    try {
      const response = await fetch("/api/admin/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: trimmedName,
          theme_preference: themePreference,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            error?: string;
            profile?: { full_name?: string; theme_preference?: ThemePreference };
          }
        | null;

      if (!response.ok || !payload?.ok) {
        const msg = payload?.error || "Failed to update administrator profile.";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      const nextName = payload.profile?.full_name ?? trimmedName;
      const nextTheme = payload.profile?.theme_preference ?? themePreference;
      setSavedName(nextName);
      setFullName(nextName);
      setSavedTheme(nextTheme);
      setThemePreference(nextTheme);
      setTheme(nextTheme);

      triggerSuccessFeedback({
        title: "Profile Updated",
        description: "Your administrator profile preferences have been saved.",
      });
      router.refresh();
    } catch {
      const msg = "Network error while saving your profile. Please try again.";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="aurora-page-enter space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin Profile</h1>
        <p className="text-sm text-muted-foreground">
          Manage your Google-authenticated administrator profile, theme preference, and
          governance permissions.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="glass-surface lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-4">
              {safeAvatarUrl && !avatarError ? (
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-aurora-violet/40 bg-muted shadow-sm">
                  <Image
                    src={safeAvatarUrl}
                    alt={savedName}
                    width={64}
                    height={64}
                    unoptimized
                    onError={() => setAvatarError(true)}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-aurora-violet/35 bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/20 text-lg font-semibold text-foreground">
                  {getInitials(savedName)}
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                <CardTitle className="truncate text-xl">{savedName}</CardTitle>
                <CardDescription className="flex flex-wrap items-center gap-2">
                  <span className="truncate">{profile.email}</span>
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Google Verified
                  </Badge>
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {errorMessage}
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="admin-profile-name" className="block text-xs font-medium">
                  Display Name
                </label>
                <Input
                  id="admin-profile-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your administrator name"
                />
                <p className="text-xs text-muted-foreground">
                  Shown in the Admin Console header, audit activity, and representative
                  rosters.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="admin-profile-email" className="block text-xs font-medium">
                  Verified Google Email (Read-only)
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="admin-profile-email"
                    type="email"
                    value={profile.email}
                    readOnly
                    disabled
                    className="pl-9"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Administrator email identity is managed by your Google OAuth account.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="admin-profile-theme" className="block text-xs font-medium">
                  Theme Preference
                </label>
                <Select
                  value={themePreference}
                  onValueChange={(value) => setThemePreference(value as ThemePreference)}
                >
                  <SelectTrigger id="admin-profile-theme" aria-label="Theme Preference">
                    <SelectValue placeholder="Select theme preference" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="system">System default</SelectItem>
                    <SelectItem value="light">Light mode</SelectItem>
                    <SelectItem value="dark">Dark mode</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving || !hasChanges}
                  onClick={() => {
                    setFullName(savedName);
                    setThemePreference(savedTheme);
                    setErrorMessage(null);
                  }}
                >
                  Reset
                </Button>
                <Button type="submit" disabled={saving || !hasChanges} className="gap-2">
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? "Saving..." : "Save Profile"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card className="glass-surface">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCheck className="h-4 w-4 text-aurora-text-violet dark:text-aurora-text-cyan" />
                Assigned Roles
              </CardTitle>
              <CardDescription>
                Your active RBAC roles and departmental governance scope.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {roles.map((roleSlug) => (
                  <Badge
                    key={roleSlug}
                    variant={roleSlug === "batch_owner" ? "default" : "secondary"}
                  >
                    {formatRoleLabel(roleSlug)}
                  </Badge>
                ))}
              </div>

              {assignedDepartment ? (
                <div className="rounded-lg border border-aurora-blue/25 bg-aurora-blue/5 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <Building2 className="h-3.5 w-3.5 text-aurora-text-blue" aria-hidden="true" />
                    Assigned Department
                  </div>
                  <p className="mt-1 font-semibold text-foreground">
                    {assignedDepartment.code} — {assignedDepartment.name}
                  </p>
                  {isDepartmentScoped && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Your administrative access is scoped exclusively to this department.
                    </p>
                  )}
                </div>
              ) : isDepartmentScoped ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  No department is currently assigned to your Department Representative role.
                  Contact a Super Admin to assign your department.
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="glass-surface">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-aurora-text-cyan" />
                Permission Summary
              </CardTitle>
              <CardDescription>
                {isSuper || hasWildcard
                  ? "Unrestricted batch-wide governance permissions."
                  : `${sortedPermissions.length} granted permission${sortedPermissions.length === 1 ? "" : "s"}.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isSuper || hasWildcard ? (
                <div className="flex items-center gap-2 rounded-lg border border-aurora-violet/30 bg-aurora-violet/10 px-3 py-2.5 text-xs font-medium text-foreground">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-aurora-text-violet dark:text-aurora-text-cyan" />
                  <span>Full Platform Access (*) — Super Admin</span>
                </div>
              ) : sortedPermissions.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {sortedPermissions.map((perm) => (
                    <Badge key={perm} variant="outline" className="font-mono text-xs">
                      {perm}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No granular permissions assigned beyond base access.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
