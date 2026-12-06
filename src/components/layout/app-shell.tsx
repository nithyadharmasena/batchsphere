"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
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

const ADMIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/admin", icon: LayoutDashboard },
  { label: "Students", href: "/admin/students", icon: Users, permission: "students.view" },
  { label: "Verification", href: "/admin/verification", icon: ShieldCheck, permission: "students.verify" },
  { label: "Academics", href: "/admin/academics", icon: GraduationCap, permission: "academics.manage" },
  { label: "GPA & Results", href: "/admin/results", icon: Award, permission: "results.manage" },
  { label: "Dept Selection", href: "/admin/department-selection", icon: GitBranch, permission: "department_selection.manage" },
  { label: "Announcements", href: "/admin/announcements", icon: Megaphone, permission: "announcements.manage" },
  { label: "Surveys", href: "/admin/surveys", icon: BarChart3, permission: "surveys.manage" },
  { label: "Events", href: "/admin/events", icon: Calendar, permission: "events.manage" },
  { label: "Coordination Calendar", href: "/admin/calendar", icon: CalendarDays, permission: "admin.access" },
  { label: "Tasks", href: "/admin/tasks", icon: CheckSquare, permission: "tasks.manage" },
  { label: "Documents", href: "/admin/documents", icon: FileText, permission: "documents.manage" },
  { label: "Notifications", href: "/admin/notifications", icon: Bell, permission: "notifications.send" },
  { label: "Requests", href: "/admin/requests", icon: Inbox, permission: "requests.manage" },
  { label: "Representatives", href: "/admin/representatives", icon: UserCog, permission: "roles.manage" },
  { label: "Analytics", href: "/admin/analytics", icon: PieChart, permission: "analytics.view" },
  { label: "Settings", href: "/admin/settings", icon: Settings, permission: "settings.manage" },
  { label: "Audit Logs", href: "/admin/audit-logs", icon: History, permission: "audit_logs.view" },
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

export function AppShell({
  mode,
  appName,
  user,
  unreadNotifications,
  children,
}: AppShellProps) {
  const resolvedAppName = appName?.trim() || "BatchSphere";
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const permSet = new Set(user.permissions);
  const can = (perm?: string) => !perm || permSet.has("*") || permSet.has(perm);

  const navItems =
    mode === "admin" ? ADMIN_NAV.filter((item) => can(item.permission)) : PORTAL_NAV;

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const SidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b px-4">
        <Link href={mode === "admin" ? "/admin" : "/portal"} className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
            B
          </div>
          <div className="leading-tight">
            <span className="block truncate text-sm font-semibold tracking-tight">{resolvedAppName}</span>
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
              {mode === "admin" ? "Batch Admin" : "Student Portal"}
            </span>
          </div>
        </Link>
        <button
          type="button"
          className="rounded-md p-1 lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === `/${mode}`
              ? pathname === item.href
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t p-3 space-y-2">
        {user.isAdminOrRep && (
          <Link
            href={mode === "admin" ? "/portal" : "/admin"}
            className="flex w-full items-center justify-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs font-medium transition-colors hover:bg-muted"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {mode === "admin" ? "Switch to Student Portal" : "Switch to Admin Panel"}
          </Link>
        )}
        <div className="flex items-center justify-between px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{user.fullName}</p>
            <p className="truncate text-[11px] text-muted-foreground capitalize">
              {user.roles[0]?.replace(/_/g, " ") ?? "Student"}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={handleSignOut} title="Sign out">
            <LogOut className="h-4 w-4 text-muted-foreground" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r bg-card/50 lg:block">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r bg-background">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur lg:px-6">
          <div className="flex items-center gap-3 flex-1">
            <button
              type="button"
              className="rounded-md p-1.5 hover:bg-muted lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <GlobalSearchDialog appName={resolvedAppName} />
          </div>

          <div className="flex items-center gap-2">
            <Link href={mode === "admin" ? "/portal/notifications" : "/portal/notifications"}>
              <Button variant="ghost" size="icon" className="relative">
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-primary" />
                )}
              </Button>
            </Link>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title="Toggle theme"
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
