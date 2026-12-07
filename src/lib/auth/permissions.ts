import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { RoleSlug } from "@/types/database";

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  roles: RoleSlug[];
  permissions: Set<string>;
  isAdminOrRep: boolean;
  studentId: string | null;
}

export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [
    { data: profile, error: profileError },
    { data: userRoles, error: userRolesError },
    { data: student, error: studentError },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, avatar_url, email")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("user_roles")
      .select("role:roles(slug, role_permissions(permission:permissions(key)))")
      .eq("profile_id", user.id),
    supabase
      .from("students")
      .select("id")
      .eq("profile_id", user.id)
      .maybeSingle(),
  ]);

  if (profileError) {
    console.error("[auth/permissions] Failed to load user profile:", profileError.message);
  }
  if (userRolesError) {
    console.error("[auth/permissions] Failed to load user roles:", userRolesError.message);
  }
  if (studentError) {
    console.error("[auth/permissions] Failed to load student link:", studentError.message);
  }

  const roles: RoleSlug[] = [];
  const permissions = new Set<string>();

  for (const row of userRoles ?? []) {
    const roleObj = row.role as unknown as {
      slug: RoleSlug;
      role_permissions?: Array<{ permission?: { key: string } | null }>;
    } | null;

    if (!roleObj) continue;
    roles.push(roleObj.slug);

    if (roleObj.slug === "batch_owner") {
      permissions.add("*");
    }

    for (const rp of roleObj.role_permissions ?? []) {
      if (rp.permission?.key) {
        permissions.add(rp.permission.key);
      }
    }
  }

  const isAdminOrRep = roles.some((r) => r !== "student");

  return {
    userId: user.id,
    email: profile?.email ?? user.email ?? "",
    fullName: profile?.full_name ?? user.email?.split("@")[0] ?? "User",
    avatarUrl: profile?.avatar_url ?? null,
    roles: roles.length > 0 ? roles : ["student"],
    permissions,
    isAdminOrRep,
    studentId: student?.id ?? null,
  };
});

export function hasPermission(ctx: AuthContext | null, permKey: string): boolean {
  if (!ctx) return false;
  return ctx.permissions.has("*") || ctx.permissions.has(permKey);
}

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }
  return ctx;
}

export async function requirePermission(permKey: string): Promise<AuthContext> {
  const ctx = await requireAuth();
  if (!hasPermission(ctx, permKey)) {
    redirect("/portal?error=unauthorized");
  }
  return ctx;
}
