"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2, UserPlus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  actorId: string;
  profiles: Array<{ id: string; full_name: string; email: string }>;
  roles: Array<{ id: string; slug: string; name: string; description: string }>;
  assignments: Array<{
    id: string;
    profile: { id: string; full_name: string; email: string } | null;
    role: { id: string; slug: string; name: string } | null;
  }>;
}

export function RepresentativesManager({ actorId, profiles, roles, assignments }: Props) {
  const router = useRouter();
  const [profileId, setProfileId] = React.useState(profiles[0]?.id ?? "");
  const [roleId, setRoleId] = React.useState(roles[1]?.id ?? roles[0]?.id ?? "");

  const assignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileId || !roleId) return;
    const supabase = createClient();
    const { error } = await supabase.from("user_roles").upsert(
      { profile_id: profileId, role_id: roleId, assigned_by: actorId },
      { onConflict: "profile_id,role_id" }
    );
    if (error) return toast.error(error.message);
    toast.success("Role assigned");
    router.refresh();
  };

  const revokeRole = async (id: string) => {
    const supabase = createClient();
    const { error } = await supabase.from("user_roles").delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Role revoked");
    router.refresh();
  };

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
            <Button type="submit">
              <UserPlus className="h-3.5 w-3.5" /> Assign Role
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
                <Button variant="ghost" size="icon" onClick={() => revokeRole(a.id)}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </CardContent>
            </Card>
          ))}
      </div>
    </div>
  );
}
