import type { AuthContext } from "@/lib/auth/permissions";

export interface DepartmentScope {
  scoped: boolean;
  departmentId: string | null;
  missingAssignment: boolean;
}

export type DepartmentScopeEnforcementResult =
  | { ok: true; departmentId: string | null }
  | { ok: false; status: 403; error: string };

export function getDepartmentScope(ctx: AuthContext): DepartmentScope {
  if (!ctx.isDepartmentScoped) {
    return {
      scoped: false,
      departmentId: null,
      missingAssignment: false,
    };
  }

  return {
    scoped: true,
    departmentId: ctx.assignedDepartmentId ?? null,
    missingAssignment: !ctx.assignedDepartmentId,
  };
}

export function enforceDepartmentScope(
  ctx: AuthContext,
  requestedDepartmentId?: string | null
): DepartmentScopeEnforcementResult {
  const normalizedRequested =
    typeof requestedDepartmentId === "string" ? requestedDepartmentId.trim() || null : null;

  if (!ctx.isDepartmentScoped) {
    return { ok: true, departmentId: normalizedRequested };
  }

  if (!ctx.assignedDepartmentId) {
    return {
      ok: false,
      status: 403,
      error:
        "No department is assigned to your Department Representative account. Contact a Super Admin.",
    };
  }

  if (normalizedRequested && normalizedRequested !== ctx.assignedDepartmentId) {
    return {
      ok: false,
      status: 403,
      error: "Department Representatives cannot target or modify another department.",
    };
  }

  return { ok: true, departmentId: ctx.assignedDepartmentId };
}

export function canAccessDepartmentResource(
  ctx: AuthContext,
  resourceDepartmentId: string | null | undefined
): boolean {
  if (!ctx.isDepartmentScoped) {
    return true;
  }
  if (!ctx.assignedDepartmentId) {
    return false;
  }
  return resourceDepartmentId === ctx.assignedDepartmentId;
}
