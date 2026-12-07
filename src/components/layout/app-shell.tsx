"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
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
  Sun,
  Moon,
  LogOut,
  ArrowLeftRight,
  User,
  ChevronsUpDown,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { GlobalSearchDialog } from "@/components/layout/global-search";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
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
      { label: "Dept Selection", href: "/admin/department-selection", icon: GitBranch, permission: "department_selection.manage" },
      { label: "Coordination Calendar", href: "/admin/calendar", icon: CalendarDays, permission: "admin.access" },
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
  { label: "Directory", href: "/portal/directory", icon: Users },
  { label: "Academic Records", href: "/portal/academics", icon: GraduationCap },
  { label: "Dept Selection", href: "/portal/department-selection", icon: GitBranch },
  { label: "Announcements", href: "/portal/announcements", icon: Megaphone },
  { label: "Surveys", href: "/portal/surveys", icon: BarChart3 },
  { label: "Events", href: "/portal/events", icon: Calendar },
  { label: "Tasks", href: "/portal/tasks", icon: CheckSquare },
  { label: "Documents", href: "/portal/documents", icon: FileText },
  { label: "Requests", href: "/portal/requests", icon: Inbox },
  { label: "Notifications", href: "/portal/notifications", icon: Bell },
  { label: "Settings", href: "/portal/settings", icon: Settings },
];

interface AppShellProps {
  mode: "admin" | "portal";
  appName?: string;
  logoUrl?: string | null;
  user: {
    fullName: string;
    email: string;
    roles: string[];
    permissions: string[];
    isAdminOrRep: boolean;
  };
  unreadNotifications: number;
  children: React.ReactNode;
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppShell({
  mode,
  appName,
  logoUrl,
  user,
  unreadNotifications,
  children,
}: AppShellProps) {
  const resolvedAppName = appName?.trim() || "BatchSphere";
  const resolvedLogoUrl = React.useMemo(() => {
    const candidate = logoUrl?.trim();
    if (!candidate) return null;
    if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
    try {
      const parsed = new URL(candidate);
      return parsed.protocol === "https:" ? candidate : null;
    } catch {
      return null;
    }
  }, [logoUrl]);
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const permSet = React.useMemo(() => new Set(user.permissions), [user.permissions]);

  const navGroups: NavGroup[] = React.useMemo(() => {
    if (mode === "portal") {
      return [{ label: "Portal", items: PORTAL_NAV }];
    }
    const can = (perm?: string) => !perm || permSet.has("*") || permSet.has(perm);
    return ADMIN_NAV_GROUPS.map((group) => ({
      label: group.label,
      items: group.items.filter((item) => can(item.permission)),
    })).filter((group) => group.items.length > 0);
  }, [mode, permSet]);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const roleLabel = user.roles[0]?.replace(/_/g, " ") ?? "Student";
  const initials = getUserInitials(user.fullName);

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-border/60 px-4">
        <Link
          href={mode === "admin" ? "/admin" : "/portal"}
          className="flex items-center gap-2.5 rounded-md aurora-ring"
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
            <span className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {mode === "admin" ? "Batch Admin" : "Student Portal"}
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
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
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
                    "group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-all aurora-ring",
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
                        ? "text-aurora-violet dark:text-aurora-cyan"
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

      <div className="border-t border-border/60 p-3 space-y-2">
        {user.isAdminOrRep && (
          <Link
            href={mode === "admin" ? "/portal" : "/admin"}
            onClick={() => setMobileOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-border/70 bg-background/50 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-aurora-violet/35 hover:bg-accent/70 aurora-ring"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-aurora-blue" />
            {mode === "admin" ? "Switch to Student Portal" : "Switch to Admin Panel"}
          </Link>
        )}

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border/60 hover:bg-accent/60 aurora-ring"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-aurora-violet/30 bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/20 text-xs font-semibold text-foreground">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">{user.fullName}</p>
                  <p className="truncate text-[11px] capitalize text-muted-foreground">
                    {roleLabel}
                  </p>
                </div>
              </div>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side="top"
              align="start"
              sideOffset={8}
              className="glass-elevated z-50 w-56 rounded-lg border p-1.5 text-popover-foreground shadow-elevated animate-in fade-in-0 zoom-in-95"
            >
              <div className="px-2 py-1.5">
                <p className="truncate text-xs font-semibold">{user.fullName}</p>
                <p className="truncate text-[11px] text-muted-foreground">{user.email}</p>
              </div>
              <DropdownMenu.Separator className="my-1 h-px bg-border/60" />
              {user.isAdminOrRep && (
                <DropdownMenu.Item asChild>
                  <Link
                    href={mode === "admin" ? "/portal" : "/admin"}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs outline-none transition-colors hover:bg-accent focus:bg-accent"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-muted-foreground" />
                    {mode === "admin" ? "Switch to Student Portal" : "Switch to Admin Panel"}
                  </Link>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item
                onSelect={handleSignOut}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-destructive outline-none transition-colors hover:bg-destructive/10 focus:bg-destructive/10"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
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
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm animate-in fade-in-0 duration-200"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="glass-elevated relative z-10 w-72 max-w-[85vw] border-r shadow-elevated animate-in slide-in-from-left duration-200">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass-surface sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b px-4 lg:px-6">
          <div className="flex flex-1 items-center gap-3">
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

          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              asChild
              className="relative hover:bg-accent/70 aurora-ring"
            >
              <Link
                href="/portal/notifications"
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
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              title="Toggle theme"
              aria-label="Toggle theme"
              className="hover:bg-accent/70 aurora-ring"
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <div className="mx-auto max-w-7xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
