"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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
  const handleDownload = async (filePath: string) => {
    const supabase = createClient();
    const { data, error } = await supabase.storage
      .from("documents")
      .createSignedUrl(filePath, 60);
    if (error || !data?.signedUrl) {
      return toast.error(error?.message ?? "Could not generate download link");
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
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
        documents.map((doc) => (
          <Card key={doc.id}>
            <CardContent className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{doc.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {doc.category} · {formatBytes(doc.file_size)} · {formatDate(doc.created_at)}
                  </p>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => handleDownload(doc.file_path)}>
                <Download className="h-3.5 w-3.5" /> Download
              </Button>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
