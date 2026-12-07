const SYSTEM_ROLE_LABELS: Record<string, string> = {
  batch_owner: "Super Admin",
  main_representative: "Main Representative",
  assistant_representative: "Assistant Representative",
  academic_representative: "Academic Representative",
  department_representative: "Department Representative",
  event_coordinator: "Event Coordinator",
  finance_representative: "Finance Representative",
  student: "Student",
};

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Formats an RBAC role slug into a consistent human-readable label.
 * Always maps `batch_owner` to `"Super Admin"`.
 */
export function formatRoleLabel(slug: string, customName?: string | null): string {
  const normalizedSlug = slug.trim().toLowerCase();
  if (normalizedSlug === "batch_owner") {
    return "Super Admin";
  }

  const trimmedCustom = customName?.trim();
  if (trimmedCustom) {
    return trimmedCustom;
  }

  if (normalizedSlug in SYSTEM_ROLE_LABELS) {
    return SYSTEM_ROLE_LABELS[normalizedSlug];
  }

  const formatted = toTitleCase(normalizedSlug);
  return formatted || "Student";
}

/**
 * Returns true if the provided role list includes the Super Admin (`batch_owner`) role.
 */
export function isSuperAdmin(roles: readonly string[] | null | undefined): boolean {
  return Array.isArray(roles) && roles.includes("batch_owner");
}
