"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Shield, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  actorId: string;
  isBatchOwner?: boolean;
  profiles: Array<{ id: string; full_name: string; email: string }>;
  roles: Array<{ id: string; slug: string; name: string; description: string }>;
  assignments: Array<{
    id: string;
    profile: { id: string; full_name: string; email: string } | null;
    role: { id: string; slug: string; name: string } | null;
  }>;
  permissions?: Array<{ id: string; key: string; module: string; description: string }>;
  rolePermissions?: Array<{ role_id: string; permission_id: string }>;
}

export function RepresentativesManager({
  isBatchOwner = false,
  profiles,
  roles,
  assignments,
  permissions = [],
  rolePermissions = [],
}: Props) {
  const router = useRouter();
  const defaultProfileId = profiles[0]?.id ?? "";
  const defaultRoleId = roles[1]?.id ?? roles[0]?.id ?? "";
  const [profileId, setProfileId] = React.useState(defaultProfileId);
  const [roleId, setRoleId] = React.useState(defaultRoleId);
  const [submitting, setSubmitting] = React.useState(false);
  const [busyAssignmentId, setBusyAssignmentId] = React.useState<string | null>(null);

  const editableRoles = React.useMemo(
    () => roles.filter((r) => r.slug !== "batch_owner" && r.slug !== "student"),
    [roles]
  );
  const [selectedPermRoleId, setSelectedPermRoleId] = React.useState(editableRoles[0]?.id ?? "");
  const [busyPermId, setBusyPermId] = React.useState<string | null>(null);

  const assignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !profileId || !roleId) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/representatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile_id: profileId, role_id: roleId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error ?? "Failed to assign role");
        return;
      }
      toast.success("Role assigned");
      setProfileId(defaultProfileId);
      setRoleId(defaultRoleId);
      router.refresh();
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
      router.refresh();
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
      router.refresh();
    } finally {
      setBusyPermId(null);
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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assign Representative Role</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={assignRole} className="flex flex-wrap gap-3">
            <select
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
              className="h-9 flex-1 min-w-[220px] rounded-md border bg-background px-3 text-sm"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.email})
                </option>
              ))}
            </select>
            <select
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
              className="h-9 min-w-[200px] rounded-md border bg-background px-3 text-sm"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <Button type="submit" disabled={submitting}>
              <UserPlus className="h-3.5 w-3.5" /> {submitting ? "Assigning..." : "Assign Role"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {assignments
          .filter((a) => a.role?.slug !== "student")
          .map((a) => (
            <Card key={a.id}>
              <CardContent className="flex items-center justify-between p-4">
                <div>
                  <p className="text-sm font-medium">{a.profile?.full_name}</p>
                  <p className="text-xs text-muted-foreground">{a.profile?.email}</p>
                  <Badge className="mt-1.5">{a.role?.name}</Badge>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busyAssignmentId === a.id}
                  onClick={() => void revokeRole(a.id)}
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </CardContent>
            </Card>
          ))}
      </div>

      {isBatchOwner && permissions.length > 0 && editableRoles.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-primary" /> Role Permissions (Batch Owner Only)
            </CardTitle>
            <CardDescription>
              Assign or revoke granular permissions such as{" "}
              <code className="text-xs">surveys.responses.view</code> for representative roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <select
              value={selectedPermRoleId}
              onChange={(e) => setSelectedPermRoleId(e.target.value)}
              className="h-9 w-full max-w-sm rounded-md border bg-background px-3 text-sm"
            >
              {editableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            <div className="grid gap-2 sm:grid-cols-2">
              {permissions.map((perm) => {
                const enabled = assignedPermIds.has(perm.id);
                return (
                  <label
                    key={perm.id}
                    className="flex cursor-pointer items-start justify-between gap-3 rounded-md border p-2.5 text-xs hover:bg-muted/30"
                  >
                    <div>
                      <span className="block font-mono font-medium">{perm.key}</span>
                      <span className="block text-muted-foreground">{perm.description}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={busyPermId === perm.id}
                      onChange={() => void toggleRolePermission(perm.id, enabled)}
                      className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                    />
                  </label>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
