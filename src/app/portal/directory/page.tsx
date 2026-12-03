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

  let query = supabase
    .from("students")
    .select("id, registration_number, full_name, email, department:departments(code, name)")
    .eq("status", "active")
    .order("registration_number", { ascending: true })
    .limit(100);

  if (q && q.trim().length > 0) {
    const term = `%${q.trim()}%`;
    query = query.or(`full_name.ilike.${term},registration_number.ilike.${term},email.ilike.${term}`);
  }

  const { data: students } = await query;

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
            <TableHead>Email</TableHead>
            <TableHead>Department</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(students ?? []).length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                No active students found.
              </TableCell>
            </TableRow>
          ) : (
            students?.map((s) => {
              const dept = s.department as unknown as { code?: string; name?: string } | null;
              return (
                <TableRow key={s.id}>
                  <TableCell className="font-mono text-xs">{s.registration_number}</TableCell>
                  <TableCell className="font-medium">{s.full_name}</TableCell>
                  <TableCell className="text-muted-foreground">{s.email}</TableCell>
                  <TableCell>
                    {dept?.code ? <Badge variant="secondary">{dept.code}</Badge> : "—"}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
