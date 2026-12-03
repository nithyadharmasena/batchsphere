"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Student } from "@/types/database";

export function VerificationQueue({ initialPending }: { initialPending: Student[] }) {
  const router = useRouter();
  const [items, setItems] = React.useState(initialPending);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const handleDecision = async (studentId: string, approve: boolean) => {
    setBusyId(studentId);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("students")
        .update({
          verification_status: approve ? "verified" : "rejected",
          status: approve ? "active" : "pending_verification",
          verified_at: approve ? new Date().toISOString() : null,
        })
        .eq("id", studentId);

      if (error) {
        toast.error(error.message);
        return;
      }

      setItems((prev) => prev.filter((s) => s.id !== studentId));
      toast.success(approve ? "Student verified & activated" : "Verification rejected");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Reg No</TableHead>
          <TableHead>Full Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Decision</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.length === 0 ? (
          <TableRow>
            <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
              All student verification requests have been processed.
            </TableCell>
          </TableRow>
        ) : (
          items.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="font-mono text-xs">{s.registration_number}</TableCell>
              <TableCell className="font-medium">{s.full_name}</TableCell>
              <TableCell>{s.email}</TableCell>
              <TableCell>
                <Badge variant="warning">{s.verification_status}</Badge>
              </TableCell>
              <TableCell className="text-right space-x-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === s.id}
                  onClick={() => handleDecision(s.id, false)}
                >
                  <X className="h-3.5 w-3.5" /> Reject
                </Button>
                <Button
                  size="sm"
                  disabled={busyId === s.id}
                  onClick={() => handleDecision(s.id, true)}
                >
                  <Check className="h-3.5 w-3.5" /> Verify
                </Button>
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
