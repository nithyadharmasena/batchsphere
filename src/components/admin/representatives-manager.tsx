"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Pencil,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
} from "lucide-react";
import { formatRoleLabel } from "@/lib/auth/role-labels";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface RoleItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  hierarchy_level?: number;
  is_system?: boolean;
}

interface PermissionItem {
  id: string;
  key: string;
  module: string;
  description: string;
}

interface DepartmentItem {
  id: string;
  code: string;
  name: string;
  is_active?: boolean;
}

interface AssignmentItem {
  id: string;
  department_id?: string | null;
  department?: { id: string; code: string; name: string } | null;
  profile: { id: string; full_name: string; email: string } | null;
  role: { id: string; slug: string; name: string } | null;
}

interface Props {
  actorId: string;
  isBatchOwner?: boolean;
  profiles: Array<{ id: string; full_name: string; email: string }>;
  roles: RoleItem[];
  assignments: AssignmentItem[];
  departments?: DepartmentItem[];
  permissions?: PermissionItem[];
  rolePermissions?: Array<{ role_id: string; permission_id: string }>;
}

function suggestRoleSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s_]/g, "")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

export function RepresentativesManager({
  isBatchOwner = false,
  profiles,
  roles,
  assignments,
  departments = [],
  permissions = [],
  rolePermissions = [],
}: Props) {
  const router = useRouter();
  const assignableRoles = React.useMemo(
    () =>
      roles.filter((r) => {
        if (r.slug === "student") return false;
        if (r.slug === "batch_owner" && !isBatchOwner) return false;
        return true;
      }),
    [roles, isBatchOwner]
  );

  const defaultProfileId = profiles[0]?.id ?? "";
  const defaultRoleId = assignableRoles[0]?.id ?? roles[0]?.id ?? "";
  const [profileId, setProfileId] = React.useState(defaultProfileId);
  const [roleId, setRoleId] = React.useState(defaultRoleId);
  const activeDepartments = React.useMemo(
    () => departments.filter((d) => d.is_active !== false),
    [departments]
  );
  const [departmentId, setDepartmentId] = React.useState("");
  const selectedRole = React.useMemo(
    () => roles.find((r) => r.id === roleId) ?? null,
    [roles, roleId]
  );
  const requiresDepartment = selectedRole?.slug === "department_representative";
  const [submitting, setSubmitting] = React.useState(false);
  const [busyAssignmentId, setBusyAssignmentId] = React.useState<string | null>(null);
  const [confirmRevokeTarget, setConfirmRevokeTarget] = React.useState<AssignmentItem | null>(null);

  const editableRoles = React.useMemo(
    () => roles.filter((r) => r.slug !== "batch_owner" && r.slug !== "student"),
    [roles]
  );
  const [selectedPermRoleId, setSelectedPermRoleId] = React.useState(editableRoles[0]?.id ?? "");
  const [busyPermId, setBusyPermId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (editableRoles.length > 0 && !editableRoles.some((r) => r.id === selectedPermRoleId)) {
      setSelectedPermRoleId(editableRoles[0].id);
    }
  }, [editableRoles, selectedPermRoleId]);

  // Custom role creation modal state
  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newSlug, setNewSlug] = React.useState("");
  const [slugTouched, setSlugTouched] = React.useState(false);
  const [newDescription, setNewDescription] = React.useState("");
  const [newHierarchy, setNewHierarchy] = React.useState("20");
  const [newPermIds, setNewPermIds] = React.useState<Set<string>>(() => new Set());
  const [creatingRole, setCreatingRole] = React.useState(false);

  // Edit role modal state
  const [editTarget, setEditTarget] = React.useState<RoleItem | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editDescription, setEditDescription] = React.useState("");
  const [editHierarchy, setEditHierarchy] = React.useState("20");
  const [savingRoleEdit, setSavingRoleEdit] = React.useState(false);

  // Delete custom role confirmation state
  const [deleteTarget, setDeleteTarget] = React.useState<RoleItem | null>(null);
  const [deletingRole, setDeletingRole] = React.useState(false);

  const groupedPermissions = React.useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const perm of permissions) {
      const groupName = perm.module || "General";
      const list = groups.get(groupName) ?? [];
      list.push(perm);
      groups.set(groupName, list);
    }
    return Array.from(groups.entries());
  }, [permissions]);

  const adminAccessPermId = React.useMemo(
    () => permissions.find((p) => p.key === "admin.access")?.id ?? null,
    [permissions]
  );

  const roleAssignmentCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assignments) {
      if (a.role?.id) {
        counts.set(a.role.id, (counts.get(a.role.id) ?? 0) + 1);
      }
    }
    return counts;
  }, [assignments]);

  const assignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !profileId || !roleId) return;
    if (requiresDepartment && !departmentId) {
      toast.error("Select a department for the Department Representative assignment.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/representatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile_id: profileId,
          role_id: roleId,
          department_id: departmentId || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to assign role");
        return;
      }
      toast.success("Role assigned");
      triggerSuccessFeedback({
        title: "Role Assigned",
        description: "The representative role assignment was saved.",
      });
      setProfileId(defaultProfileId);
      setRoleId(defaultRoleId);
      setDepartmentId("");
      router.refresh();
    } catch {
      toast.error("Network error while assigning role");
    } finally {
      setSubmitting(false);
    }
  };

  const revokeRole = async (id: string) => {
    if (busyAssignmentId) return;
    setBusyAssignmentId(id);
    try {
      const res = await fetch("/api/admin/representatives", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to revoke role");
        return;
      }
      toast.success("Role revoked");
      triggerSuccessFeedback({
        title: "Role Revoked",
        description: "The role assignment was removed.",
      });
      setConfirmRevokeTarget(null);
      router.refresh();
    } catch {
      toast.error("Network error while revoking role");
    } finally {
      setBusyAssignmentId(null);
    }
  };

  // Server-side mutation boundary: replaces direct client from("role_permissions") writes
  const toggleRolePermission = async (permissionId: string, currentlyEnabled: boolean) => {
    if (!isBatchOwner || !selectedPermRoleId || busyPermId) return;
    setBusyPermId(permissionId);
    try {
      const res = await fetch("/api/admin/representatives", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role_id: selectedPermRoleId,
          permission_id: permissionId,
          enabled: !currentlyEnabled,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to update role permission");
        return;
      }
      toast.success(
        currentlyEnabled ? "Permission removed from role" : "Permission assigned to role"
      );
      triggerSuccessFeedback({
        title: currentlyEnabled ? "Permission Removed" : "Permission Granted",
        description: "The role permission matrix was updated.",
      });
      router.refresh();
    } catch {
      toast.error("Network error while updating role permission");
    } finally {
      setBusyPermId(null);
    }
  };

  const openCreateRoleDialog = () => {
    setNewName("");
    setNewSlug("");
    setSlugTouched(false);
    setNewDescription("");
    setNewHierarchy("20");
    setNewPermIds(adminAccessPermId ? new Set([adminAccessPermId]) : new Set());
    setCreateOpen(true);
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBatchOwner || creatingRole) return;
    setCreatingRole(true);
    try {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: newSlug.trim(),
          name: newName.trim(),
          description: newDescription.trim(),
          hierarchy_level: Number(newHierarchy) || 20,
          permission_ids: Array.from(newPermIds),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { id?: string };
      };
      if (!res.ok) {
        toast.error(body.error ?? "Failed to create custom role");
        return;
      }
      toast.success("Custom role created");
      triggerSuccessFeedback({
        title: "Custom Role Created",
        description: `${newName.trim()} is now available for assignment.`,
      });
      setCreateOpen(false);
      if (body.data?.id) {
        setSelectedPermRoleId(body.data.id);
      }
      router.refresh();
    } catch {
      toast.error("Network error while creating custom role");
    } finally {
      setCreatingRole(false);
    }
  };

  const openEditRoleDialog = (role: RoleItem) => {
    setEditTarget(role);
    setEditName(formatRoleLabel(role.slug, role.name));
    setEditDescription(role.description ?? "");
    setEditHierarchy(String(role.hierarchy_level ?? 20));
  };

  const handleSaveRoleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBatchOwner || !editTarget || savingRoleEdit) return;
    setSavingRoleEdit(true);
    try {
      const payload: Record<string, unknown> = {
        kind: "metadata",
        id: editTarget.id,
        name: editName.trim(),
        description: editDescription.trim(),
      };
      if (!editTarget.is_system) {
        payload.hierarchy_level = Number(editHierarchy) || 20;
      }

      const res = await fetch("/api/admin/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "Failed to update role");
        return;
      }
      toast.success("Role updated");
      triggerSuccessFeedback({
        title: "Role Updated",
        description: "The role details were saved.",
      });
      setEditTarget(null);
      router.refresh();
    } catch {
      toast.error("Network error while updating role");
    } finally {
      setSavingRoleEdit(false);
    }
  };

  const handleDeleteRole = async () => {
    if (!isBatchOwner || !deleteTarget || deletingRole) return;
    setDeletingRole(true);
    try {
      const res = await fetch("/api/admin/roles", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleteTarget.id }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "Failed to delete custom role");
        return;
      }
      toast.success("Custom role deleted");
      triggerSuccessFeedback({
        title: "Custom Role Deleted",
        description: "The custom role was permanently removed.",
      });
      setDeleteTarget(null);
      router.refresh();
    } catch {
      toast.error("Network error while deleting custom role");
    } finally {
      setDeletingRole(false);
    }
  };

  const assignedPermIds = React.useMemo(
    () =>
      new Set(
        rolePermissions
          .filter((rp) => rp.role_id === selectedPermRoleId)
          .map((rp) => rp.permission_id)
      ),
    [rolePermissions, selectedPermRoleId]
  );

  const repAssignments = React.useMemo(
    () => assignments.filter((a) => a.role?.slug !== "student"),
    [assignments]
  );

  return (
    <div className="space-y-6">
      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">Assign Representative Role</CardTitle>
          <CardDescription>
            Grant governance access to verified users. Super Admin assignments require Super Admin
            privileges.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={assignRole} className="flex flex-wrap gap-3">
            <select
              aria-label="Select user profile"
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
              className="h-9 min-w-[220px] flex-1 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.email})
                </option>
              ))}
            </select>
            <select
              aria-label="Select role to assign"
              value={roleId}
              onChange={(e) => {
                setRoleId(e.target.value);
                setDepartmentId("");
              }}
              className="h-9 w-full min-w-[200px] rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm sm:w-auto aurora-ring"
            >
              {assignableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRoleLabel(r.slug, r.name)}
                </option>
              ))}
            </select>
            {requiresDepartment && (
              <select
                aria-label="Select department for Department Representative"
                required
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="h-9 w-full min-w-[220px] rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm sm:w-auto aurora-ring"
              >
                <option value="">Select department (required)</option>
                {activeDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            <Button
              type="submit"
              disabled={submitting || !profileId || !roleId || (requiresDepartment && !departmentId)}
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {submitting ? "Assigning..." : "Assign Role"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {repAssignments.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <UserCog className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No representative roles assigned yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Assign a governance role above to delegate batch coordination permissions.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {repAssignments.map((a) => {
            const formattedRole = a.role ? formatRoleLabel(a.role.slug, a.role.name) : "Role";
            const isOwnerRow = a.role?.slug === "batch_owner";
            const canRevoke = !isOwnerRow;
            const assignedDept =
              a.department ??
              (a.department_id ? departments.find((d) => d.id === a.department_id) ?? null : null);

            return (
              <Card key={a.id} className="glass-surface">
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.profile?.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{a.profile?.email}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={isOwnerRow ? "default" : "secondary"}
                        className={
                          isOwnerRow
                            ? "bg-gradient-to-r from-aurora-violet to-aurora-blue text-white"
                            : undefined
                        }
                      >
                        {formattedRole}
                      </Badge>
                      {assignedDept && (
                        <Badge variant="outline">
                          {assignedDept.code} — {assignedDept.name}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {canRevoke ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Revoke ${formattedRole} from ${a.profile?.full_name ?? "user"}`}
                      disabled={busyAssignmentId === a.id}
                      onClick={() => setConfirmRevokeTarget(a)}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  ) : (
                    <Badge variant="outline" className="shrink-0 gap-1 text-[10px]">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Protected
                    </Badge>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {isBatchOwner && (
        <Card className="glass-surface">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                Role Directory &amp; Custom Roles
              </CardTitle>
              <CardDescription>
                Create custom governance roles or customize display names and descriptions.
              </CardDescription>
            </div>
            <Button type="button" size="sm" onClick={openCreateRoleDialog}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Create Custom Role
            </Button>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            {roles.map((r) => {
              const label = formatRoleLabel(r.slug, r.name);
              const isBaseProtected = r.slug === "batch_owner" || r.slug === "student";
              const isCustom = r.is_system === false;
              const memberCount = roleAssignmentCounts.get(r.id) ?? 0;

              return (
                <div
                  key={r.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border/70 bg-background/40 p-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{label}</span>
                      <Badge variant={isCustom ? "default" : "outline"} className="text-[10px]">
                        {isCustom ? "Custom" : "System"}
                      </Badge>
                      {typeof r.hierarchy_level === "number" && (
                        <span className="text-[11px] text-muted-foreground">
                          Tier {r.hierarchy_level}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {r.description || "No description provided."}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground/80">
                      slug: {r.slug} • {memberCount} assigned
                    </p>
                  </div>
                  {!isBaseProtected && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit role ${label}`}
                        onClick={() => openEditRoleDialog(r)}
                      >
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </Button>
                      {isCustom && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete custom role ${label}`}
                          onClick={() => setDeleteTarget(r)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {isBatchOwner && permissions.length > 0 && editableRoles.length > 0 && (
        <Card className="glass-surface">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-primary" aria-hidden="true" /> Role Permissions (Batch Owner Only)
              <Badge variant="outline" className="text-[10px]">
                Super Admin
              </Badge>
            </CardTitle>
            <CardDescription>
              Assign or revoke grouped granular permissions such as{" "}
              <code className="text-xs">surveys.responses.view</code> for representative and custom
              roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <select
              aria-label="Select representative role to configure permissions"
              value={selectedPermRoleId}
              onChange={(e) => setSelectedPermRoleId(e.target.value)}
              className="h-9 w-full max-w-sm rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
            >
              {editableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRoleLabel(r.slug, r.name)}
                </option>
              ))}
            </select>

            <div className="space-y-4">
              {groupedPermissions.map(([moduleName, modulePerms]) => {
                const enabledCount = modulePerms.filter((p) => assignedPermIds.has(p.id)).length;
                return (
                  <div key={moduleName} className="space-y-2 rounded-lg border border-border/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {moduleName}
                      </h3>
                      <Badge variant="outline" className="text-[10px]">
                        {enabledCount}/{modulePerms.length} enabled
                      </Badge>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {modulePerms.map((perm) => {
                        const enabled = assignedPermIds.has(perm.id);
                        return (
                          <label
                            key={perm.id}
                            className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-border/70 bg-background/40 p-2.5 text-xs transition-colors hover:bg-muted/30"
                          >
                            <div>
                              <span className="block font-mono font-medium">{perm.key}</span>
                              <span className="block text-muted-foreground">
                                {perm.description}
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              checked={enabled}
                              disabled={busyPermId === perm.id}
                              onChange={() => void toggleRolePermission(perm.id, enabled)}
                              className="mt-0.5 h-4 w-4 rounded border-input accent-primary aurora-ring"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Create Custom Role Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create Custom Role</DialogTitle>
            <DialogDescription>
              Define a new custom governance role and choose its initial permission matrix.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateRole} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="create-role-name" className="block text-xs font-medium">
                  Display Name
                </label>
                <Input
                  id="create-role-name"
                  required
                  value={newName}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setNewName(nextVal);
                    if (!slugTouched) {
                      setNewSlug(suggestRoleSlug(nextVal));
                    }
                  }}
                  placeholder="e.g. Sports Coordinator"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="create-role-slug" className="block text-xs font-medium">
                  Role Slug (lowercase &amp; underscores)
                </label>
                <Input
                  id="create-role-slug"
                  required
                  pattern="^[a-z][a-z_]*$"
                  value={newSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setNewSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="sports_coordinator"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="create-role-desc" className="block text-xs font-medium">
                  Description
                </label>
                <Input
                  id="create-role-desc"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Coordinates batch sports events and notices"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="create-role-tier" className="block text-xs font-medium">
                  Hierarchy Tier (2–99)
                </label>
                <Input
                  id="create-role-tier"
                  type="number"
                  min={2}
                  max={99}
                  required
                  value={newHierarchy}
                  onChange={(e) => setNewHierarchy(e.target.value)}
                />
              </div>
            </div>

            {groupedPermissions.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium">Initial Permissions</p>
                <div className="max-h-56 space-y-3 overflow-y-auto rounded-lg border border-border/70 p-3">
                  {groupedPermissions.map(([moduleName, modulePerms]) => (
                    <div key={moduleName} className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {moduleName}
                      </p>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {modulePerms.map((perm) => {
                          const checked = newPermIds.has(perm.id);
                          return (
                            <label
                              key={perm.id}
                              className="flex cursor-pointer items-center justify-between gap-2 rounded border border-border/60 px-2.5 py-1.5 text-xs hover:bg-muted/30"
                            >
                              <span className="truncate font-mono">{perm.key}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setNewPermIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(perm.id)) next.delete(perm.id);
                                    else next.add(perm.id);
                                    return next;
                                  });
                                }}
                                className="h-3.5 w-3.5 accent-primary"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingRole}>
                {creatingRole ? "Creating..." : "Create Role"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Role Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Role</DialogTitle>
            <DialogDescription>
              Update display name and description for{" "}
              <code className="text-xs">{editTarget?.slug}</code>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveRoleEdit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="edit-role-name" className="block text-xs font-medium">
                Display Name
              </label>
              <Input
                id="edit-role-name"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-role-desc" className="block text-xs font-medium">
                Description
              </label>
              <Input
                id="edit-role-desc"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            {editTarget && !editTarget.is_system && (
              <div className="space-y-1.5">
                <label htmlFor="edit-role-tier" className="block text-xs font-medium">
                  Hierarchy Tier (2–99)
                </label>
                <Input
                  id="edit-role-tier"
                  type="number"
                  min={2}
                  max={99}
                  required
                  value={editHierarchy}
                  onChange={(e) => setEditHierarchy(e.target.value)}
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingRoleEdit}>
                {savingRoleEdit ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm Revoke Role Assignment Dialog */}
      <Dialog
        open={Boolean(confirmRevokeTarget)}
        onOpenChange={(open) => !open && setConfirmRevokeTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
              Revoke Role Assignment
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke{" "}
              <strong>
                {confirmRevokeTarget?.role
                  ? formatRoleLabel(confirmRevokeTarget.role.slug, confirmRevokeTarget.role.name)
                  : "this role"}
              </strong>{" "}
              from <strong>{confirmRevokeTarget?.profile?.full_name ?? "this user"}</strong>?
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmRevokeTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!confirmRevokeTarget || busyAssignmentId === confirmRevokeTarget.id}
              onClick={() => confirmRevokeTarget && void revokeRole(confirmRevokeTarget.id)}
            >
              {busyAssignmentId ? "Revoking..." : "Revoke Role"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Custom Role Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
              Delete Custom Role
            </DialogTitle>
            <DialogDescription>
              Deleting{" "}
              <strong>
                {deleteTarget ? formatRoleLabel(deleteTarget.slug, deleteTarget.name) : "role"}
              </strong>{" "}
              will permanently remove its permission configuration
              {(deleteTarget ? roleAssignmentCounts.get(deleteTarget.id) ?? 0 : 0) > 0
                ? ` and revoke it from ${roleAssignmentCounts.get(deleteTarget!.id)} assigned user(s)`
                : ""}
              .
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingRole}
              onClick={() => void handleDeleteRole()}
            >
              {deletingRole ? "Deleting..." : "Delete Role"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
