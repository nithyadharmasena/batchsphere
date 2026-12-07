import Link from "next/link";
import { Search } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireAuth } from "@/lib/auth/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const trimmedQuery = q?.trim() ?? "";
  const supabase = await createClient();

  const { data: students, error } = await supabase.rpc("get_student_directory", {
    search_query: trimmedQuery ? trimmedQuery : null,
    max_rows: 100,
  });

  const rows = students ?? [];
  const showEmail = rows.some((s) => s.email !== null);
  const showPhone = rows.some((s) => s.phone !== null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Batch Student Directory</h1>
          <p className="text-sm text-muted-foreground">
            Connect with verified peers across your batch. Use the search bar or Ctrl+K.
          </p>
        </div>

        <form method="get" action="/portal/directory" className="flex w-full gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              name="q"
              type="search"
              defaultValue={trimmedQuery}
              aria-label="Search batch directory by name or registration number"
              placeholder="Search name or reg no..."
              className="pl-8"
            />
          </div>
          <Button type="submit" size="sm" variant="outline">
            Search
          </Button>
          {trimmedQuery && (
            <Button size="sm" variant="ghost" asChild>
              <Link href="/portal/directory">Clear</Link>
            </Button>
          )}
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          Unable to load the batch directory right now. Please refresh to try again.
        </div>
      )}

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
                className="py-10 text-center text-muted-foreground"
              >
                {trimmedQuery
                  ? `No visible students matching "${trimmedQuery}".`
                  : "No visible students found."}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                  {s.registration_number}
                </TableCell>
                <TableCell className="font-medium">{s.full_name}</TableCell>
                {showEmail && (
                  <TableCell className="text-muted-foreground">{s.email ?? "—"}</TableCell>
                )}
                {showPhone && (
                  <TableCell className="text-muted-foreground">{s.phone ?? "—"}</TableCell>
                )}
                <TableCell className="whitespace-nowrap">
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
