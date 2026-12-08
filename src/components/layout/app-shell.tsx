"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  GraduationCap,
  Award,
  GitBranch,
  Megaphone,
  BarChart3,
  Calendar,
  CalendarDays,
  CheckSquare,
  FileText,
  Bell,
  Inbox,
  UserCog,
  PieChart,
  Settings,
  History,
  Menu,
  X,
  LogOut,
  ArrowLeftRight,
  User,
  ChevronsUpDown,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatRoleLabel, isSuperAdmin } from "@/lib/auth/role-labels";
import { GlobalSearchDialog } from "@/components/layout/global-search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import type { PortalModuleConfig, PortalModuleKey } from "@/types/database";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
  moduleKey?: PortalModuleKey | "settings";
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/admin", icon: LayoutDashboard },
      { label: "Analytics", href: "/admin/analytics", icon: PieChart, permission: "analytics.view" },
    ],
  },
  {
    label: "Academic & Scheduling",
    items: [
      { label: "Academics", href: "/admin/academics", icon: GraduationCap, permission: "academics.manage" },
      { label: "GPA & Results", href: "/admin/results", icon: Award, permission: "results.manage" },
      {
        label: "Dept Selection",
        href: "/admin/department-selection",
        icon: GitBranch,
        permission: "department_selection.manage",
      },
      {
        label: "Coordination Calendar",
        href: "/admin/calendar",
        icon: CalendarDays,
        permission: "admin.access",
      },
    ],
  },
  {
    label: "Batch Operations",
    items: [
      { label: "Students", href: "/admin/students", icon: Users, permission: "students.view" },
      { label: "Verification", href: "/admin/verification", icon: ShieldCheck, permission: "students.verify" },
      { label: "Events", href: "/admin/events", icon: Calendar, permission: "events.manage" },
      { label: "Tasks", href: "/admin/tasks", icon: CheckSquare, permission: "tasks.manage" },
      { label: "Documents", href: "/admin/documents", icon: FileText, permission: "documents.manage" },
      { label: "Requests", href: "/admin/requests", icon: Inbox, permission: "requests.manage" },
    ],
  },
  {
    label: "Communication",
    items: [
      { label: "Announcements", href: "/admin/announcements", icon: Megaphone, permission: "announcements.manage" },
      { label: "Surveys", href: "/admin/surveys", icon: BarChart3, permission: "surveys.manage" },
      { label: "Notifications", href: "/admin/notifications", icon: Bell, permission: "notifications.send" },
    ],
  },
  {
    label: "Governance & System",
    items: [
      { label: "Representatives", href: "/admin/representatives", icon: UserCog, permission: "roles.manage" },
      { label: "Settings", href: "/admin/settings", icon: Settings, permission: "settings.manage" },
      { label: "Audit Logs", href: "/admin/audit-logs", icon: History, permission: "audit_logs.view" },
    ],
  },
];

const PORTAL_NAV: NavItem[] = [
  { label: "Dashboard", href: "/portal", icon: LayoutDashboard },
  { label: "My Profile", href: "/portal/profile", icon: User },
  { label: "Directory", href: "/portal/directory", icon: Users, moduleKey: "directory" },
  { label: "Academic Records", href: "/portal/academics", icon: GraduationCap, moduleKey: "academics" },
  { label: "Dept Selection", href: "/portal/department-selection", icon: GitBranch, moduleKey: "department_selection" },
  { label: "Announcements", href: "/portal/announcements", icon: Megaphone, moduleKey: "announcements" },
  { label: "Surveys", href: "/portal/surveys", icon: BarChart3, moduleKey: "surveys" },
  { label: "Events", href: "/portal/events", icon: Calendar, moduleKey: "events" },
  { label: "Tasks", href: "/portal/tasks", icon: CheckSquare, moduleKey: "tasks" },
  { label: "Documents", href: "/portal/documents", icon: FileText, moduleKey: "documents" },
  { label: "Requests", href: "/portal/requests", icon: Inbox, moduleKey: "requests" },
  { label: "Notifications", href: "/portal/notifications", icon: Bell, moduleKey: "notifications" },
  { label: "Settings", href: "/portal/settings", icon: Settings, moduleKey: "settings" },
];

export interface AppShellProps {
  mode: "admin" | "portal";
  appName?: string;
  logoUrl?: string | null;
  user: {
    fullName: string;
    email: string;
    roles: string[];
    permissions: string[];
    isAdminOrRep: boolean;
    avatarUrl?: string | null;
    authSource?: "supabase" | "student_session";
    assignedDepartment?: { id: string; code: string; name: string } | null;
  };
  hiddenPortalModules?: string[];
  portalModules?: Partial<Record<PortalModuleKey, PortalModuleConfig>>;
  unreadNotifications: number;
  children: React.ReactNode;
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function resolveSafeImageUrl(url?: string | null): string | null {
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

interface UserAvatarProps {
  avatarUrl: string | null;
  avatarError: boolean;
  onAvatarError: () => void;
  fullName: string;
  initials: string;
  sizeClass?: string;
}

function UserAvatar({
  avatarUrl,
  avatarError,
  onAvatarError,
  fullName,
  initials,
  sizeClass = "h-8 w-8",
}: UserAvatarProps) {
  if (avatarUrl && !avatarError) {
    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden rounded-full border border-aurora-violet/35 bg-muted shadow-sm",
          sizeClass
        )}
      >
        <Image
          src={avatarUrl}
          alt={fullName}
          width={36}
          height={36}
          unoptimized
          onError={onAvatarError}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border border-aurora-violet/30 bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/20 text-xs font-semibold text-foreground",
        sizeClass
      )}
    >
      {initials}
    </div>
  );
}

export function AppShell({
  mode,
  appName,
  logoUrl,
  user,
  hiddenPortalModules,
  portalModules,
  unreadNotifications,
  children,
}: AppShellProps) {
  const resolvedAppName = appName?.trim() || "BatchSphere";
  const resolvedLogoUrl = React.useMemo(() => resolveSafeImageUrl(logoUrl), [logoUrl]);
  const resolvedAvatarUrl = React.useMemo(
    () => resolveSafeImageUrl(user.avatarUrl),
    [user.avatarUrl]
  );

  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [avatarError, setAvatarError] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    setAvatarError(false);
  }, [resolvedAvatarUrl]);

  const permSet = React.useMemo(() => new Set(user.permissions), [user.permissions]);

  const navGroups: NavGroup[] = React.useMemo(() => {
    if (mode === "portal") {
      const hiddenSet = new Set(hiddenPortalModules ?? []);
      const visiblePortalItems = PORTAL_NAV.filter((item) => {
        if (hiddenSet.has(item.href)) return false;
        if (item.moduleKey && hiddenSet.has(item.moduleKey)) return false;
        if (item.moduleKey && item.moduleKey !== "settings" && portalModules) {
          const modCfg = portalModules[item.moduleKey];
          if (modCfg && (modCfg.enabled === false || modCfg.visibility === "hidden")) {
            return false;
          }
        }
        return true;
      });
      return [{ label: "Portal", items: visiblePortalItems }];
    }
    const can = (perm?: string) => !perm || permSet.has("*") || permSet.has(perm);
    return ADMIN_NAV_GROUPS.map((group) => ({
      label: group.label,
      items: group.items.filter((item) => can(item.permission)),
    })).filter((group) => group.items.length > 0);
  }, [mode, permSet, hiddenPortalModules, portalModules]);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (user.authSource === "student_session") {
        await fetch("/api/student-auth/logout", { method: "POST" }).catch(() => null);
        router.push("/");
        router.refresh();
        return;
      }

      await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
      const supabase = createClient();
      await supabase.auth.signOut().catch(() => null);
      router.push(mode === "admin" ? "/admin/login" : "/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const primaryRoleSlug = user.roles[0] ?? (mode === "admin" ? "admin" : "student");
  const roleLabel = formatRoleLabel(primaryRoleSlug);
  const initials = getUserInitials(user.fullName);
  const canSwitchPortal =
    mode === "admin"
      ? isSuperAdmin(user.roles) || permSet.has("portal.access")
      : user.isAdminOrRep;
  const profileHref =
    mode === "admin" || user.isAdminOrRep ? "/admin/profile" : "/portal/profile";
  const notificationsHref =
    mode === "admin" ? "/admin/notifications" : "/portal/notifications";
  const assignedDepartmentLabel = user.assignedDepartment
    ? `${user.assignedDepartment.code} — ${user.assignedDepartment.name}`
    : null;
  const sidebarSubtitle =
    mode === "admin"
      ? isSuperAdmin(user.roles)
        ? "Super Admin"
        : "Admin Console"
      : "Student Portal";

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-border/60 px-4">
        <Link
          href={mode === "admin" ? "/admin" : "/portal"}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md aurora-ring"
        >
          {resolvedLogoUrl ? (
            <Image
              src={resolvedLogoUrl}
              alt={resolvedAppName}
              width={32}
              height={32}
              unoptimized
              className="h-8 w-8 shrink-0 rounded-lg object-cover shadow-sm"
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-aurora-violet via-aurora-blue to-aurora-cyan text-xs font-bold text-white shadow-sm">
              B
            </div>
          )}
          <div className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold tracking-tight">
              {resolvedAppName}
            </span>
            <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {sidebarSubtitle}
            </span>
          </div>
        </Link>
        <button
          type="button"
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden aurora-ring"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.label} className="space-y-1">
            {mode === "admin" && (
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === `/${mode}`
                  ? pathname === item.href
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-all duration-200 aurora-ring",
                    active
                      ? "border border-aurora-violet/25 bg-gradient-to-r from-aurora-violet/15 via-aurora-blue/10 to-transparent text-foreground shadow-sm"
                      : "border border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-gradient-to-b from-aurora-violet to-aurora-cyan"
                    />
                  )}
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0 transition-colors",
                      active
                        ? "text-aurora-text-violet dark:text-aurora-text-cyan"
                        : "text-muted-foreground group-hover:text-foreground"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-border/60 p-3">
        {canSwitchPortal && (
          <Link
            href={mode === "admin" ? "/portal" : "/admin"}
            onClick={() => setMobileOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-border/70 bg-background/50 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-violet/35 hover:bg-accent/70 aurora-ring"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-aurora-text-blue" />
            {mode === "admin" ? "Switch to Student Portal" : "Switch to Admin Panel"}
          </Link>
        )}

        <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
          <UserAvatar
            avatarUrl={resolvedAvatarUrl}
            avatarError={avatarError}
            onAvatarError={() => setAvatarError(true)}
            fullName={user.fullName}
            initials={initials}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">{user.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
            {assignedDepartmentLabel && (
              <p
                className="truncate text-xs font-medium text-aurora-text-blue dark:text-aurora-text-cyan"
                title={assignedDepartmentLabel}
              >
                {assignedDepartmentLabel}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-transparent">
      {/* Desktop Sidebar */}
      <aside className="glass-surface hidden w-64 shrink-0 border-r lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm animate-in fade-in-0 duration-200 motion-reduce:animate-none"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="glass-elevated relative z-10 w-72 max-w-[85vw] border-r shadow-elevated animate-in slide-in-from-left duration-200 motion-reduce:animate-none">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-surface sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b px-4 sm:gap-4 lg:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden aurora-ring"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <GlobalSearchDialog appName={resolvedAppName} />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              asChild
              className="relative hover:bg-accent/70 aurora-ring"
            >
              <Link
                href={notificationsHref}
                aria-label={
                  unreadNotifications > 0
                    ? `Notifications (${unreadNotifications} unread)`
                    : "Notifications"
                }
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-aurora-cyan ring-2 ring-background" />
                )}
              </Link>
            </Button>

            <ThemeToggle
              mode={mode}
              resolveNextTheme={(resolvedTheme) =>
                resolvedTheme === "dark" ? "light" : "dark"
              }
            />

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="Account menu"
                  className="flex items-center gap-2 rounded-full border border-border/60 bg-background/60 p-1 pr-2 text-left transition-all duration-200 hover:border-aurora-violet/40 hover:bg-accent/60 aurora-ring"
                >
                  <UserAvatar
                    avatarUrl={resolvedAvatarUrl}
                    avatarError={avatarError}
                    onAvatarError={() => setAvatarError(true)}
                    fullName={user.fullName}
                    initials={initials}
                    sizeClass="h-7 w-7"
                  />
                  <span className="hidden max-w-[120px] truncate text-sm font-medium text-foreground sm:inline">
                    {user.fullName}
                  </span>
                  <ChevronsUpDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:inline" />
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="glass-elevated z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border p-1.5 text-popover-foreground shadow-elevated animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none"
                >
                  <div className="flex items-center gap-2.5 px-2 py-2">
                    <UserAvatar
                      avatarUrl={resolvedAvatarUrl}
                      avatarError={avatarError}
                      onAvatarError={() => setAvatarError(true)}
                      fullName={user.fullName}
                      initials={initials}
                      sizeClass="h-9 w-9"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {user.fullName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge
                          variant="secondary"
                          className="px-1.5 py-0 text-xs font-medium"
                        >
                          {roleLabel}
                        </Badge>
                        {assignedDepartmentLabel && (
                          <Badge
                            variant="outline"
                            className="max-w-full truncate px-1.5 py-0 text-xs font-medium text-aurora-text-blue dark:text-aurora-text-cyan"
                            title={assignedDepartmentLabel}
                          >
                            {assignedDepartmentLabel}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

                  <DropdownMenu.Item asChild>
                    <Link
                      href={profileHref}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent focus:bg-accent"
                    >
                      <User className="h-3.5 w-3.5 text-muted-foreground" />
                      My Profile
                    </Link>
                  </DropdownMenu.Item>

                  {canSwitchPortal && (
                    <DropdownMenu.Item asChild>
                      <Link
                        href={mode === "admin" ? "/portal" : "/admin"}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent focus:bg-accent"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 text-muted-foreground" />
                        {mode === "admin" ? "Switch to Student Portal" : "Switch to Admin Panel"}
                      </Link>
                    </DropdownMenu.Item>
                  )}

                  <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

                  <DropdownMenu.Item
                    disabled={signingOut}
                    onSelect={handleSignOut}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive outline-none transition-colors hover:bg-destructive/10 focus:bg-destructive/10 data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {signingOut ? "Signing out..." : "Sign out"}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>

        <main className="type-body-copy min-w-0 flex-1 p-4 lg:p-6">
          <div className="aurora-page-enter mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
