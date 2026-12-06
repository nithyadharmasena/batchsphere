import { createClient } from "@/lib/supabase/server";
import { requireAuth } from "@/lib/auth/permissions";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function PortalDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAuth();
  const { q } = await searchParams;
  const supabase = await createClient();

  const { data: students } = await supabase.rpc("get_student_directory", {
    search_query: q?.trim() ? q.trim() : null,
    max_rows: 100,
  });

  const rows = students ?? [];
  const showEmail = rows.some((s) => s.email !== null);
  const showPhone = rows.some((s) => s.phone !== null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Batch Student Directory</h1>
        <p className="text-sm text-muted-foreground">
          Connect with verified peers across your batch. Use Ctrl+K for instant search.
        </p>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Reg No</TableHead>
            <TableHead>Full Name</TableHead>
            {showEmail && <TableHead>Email</TableHead>}
            {showPhone && <TableHead>Phone</TableHead>}
            <TableHead>Department</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={3 + (showEmail ? 1 : 0) + (showPhone ? 1 : 0)}
                className="py-8 text-center text-muted-foreground"
              >
                No visible students found.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="font-mono text-xs">{s.registration_number}</TableCell>
                <TableCell className="font-medium">{s.full_name}</TableCell>
                {showEmail && (
                  <TableCell className="text-muted-foreground">{s.email ?? "—"}</TableCell>
                )}
                {showPhone && (
                  <TableCell className="text-muted-foreground">{s.phone ?? "—"}</TableCell>
                )}
                <TableCell>
                  {s.department_code ? <Badge variant="secondary">{s.department_code}</Badge> : "—"}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
