"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatBytes, formatDate } from "@/lib/utils";

export function PortalDocumentsClient({
  documents,
}: {
  documents: Array<{
    id: string;
    title: string;
    category: string;
    file_path: string;
    file_name: string;
    file_size: number;
    created_at: string;
  }>;
}) {
  const [busyIds, setBusyIds] = React.useState<Record<string, boolean>>({});

  const handleDownload = async (docId: string) => {
    if (busyIds[docId]) return;
    setBusyIds((prev) => ({ ...prev, [docId]: true }));
    try {
      const res = await fetch(`/api/documents/${docId}/download`, {
        method: "GET",
      });
      const contentType = res.headers.get("content-type") ?? "";
      const payload = contentType.includes("application/json")
        ? ((await res.json()) as {
            signedUrl?: string;
            fileName?: string;
            error?: string;
          })
        : null;

      if (res.redirected || !res.ok || !payload?.signedUrl) {
        toast.error(payload?.error ?? "Could not generate download link");
        return;
      }

      window.open(payload.signedUrl, "_blank", "noopener,noreferrer");
    } catch {
      toast.error("Could not generate download link");
    } finally {
      setBusyIds((prev) => ({ ...prev, [docId]: false }));
    }
  };

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {documents.length === 0 ? (
        <Card className="md:col-span-2">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No documents available yet.
          </CardContent>
        </Card>
      ) : (
        documents.map((doc) => {
          const isBusy = Boolean(busyIds[doc.id]);
          return (
            <Card key={doc.id} className="glass-surface">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{doc.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {doc.category} · {formatBytes(doc.file_size)} · {formatDate(doc.created_at)}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => handleDownload(doc.id)}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {isBusy ? "Preparing..." : "Download"}
                </Button>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
