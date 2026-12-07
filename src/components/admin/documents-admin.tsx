"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBytes, formatDate } from "@/lib/utils";

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export function DocumentsAdminManager({
  userId,
  documents,
}: {
  userId: string;
  documents: Array<{
    id: string;
    title: string;
    category: string;
    file_name: string;
    file_size: number;
    visibility: string;
    created_at: string;
  }>;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("academic");
  const [visibility, setVisibility] = React.useState("all_batch");
  const [file, setFile] = React.useState<File | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    if (!file) return toast.error("Select a file to upload");
    if (file.size > MAX_DOCUMENT_BYTES) {
      return toast.error("File size exceeds the 10 MB upload limit.");
    }

    setUploading(true);
    try {
      const supabase = createClient();
      const filePath = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadErr } = await supabase.storage
        .from("documents")
        .upload(filePath, file);
      if (uploadErr) {
        toast.error(uploadErr.message || "Failed to upload file");
        return;
      }

      const { error: dbErr } = await supabase.from("documents").insert({
        title: title.trim() || file.name,
        category,
        visibility,
        file_path: filePath,
        file_name: file.name,
        file_size: file.size,
        mime_type: file.type || "application/octet-stream",
        uploaded_by: userId,
      });
      if (dbErr) {
        await supabase.storage.from("documents").remove([filePath]).catch(() => {});
        toast.error(dbErr.message || "Failed to save document metadata");
        return;
      }

      toast.success("Document uploaded");
      setTitle("");
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      router.refresh();
    } catch {
      toast.error("Network error while uploading document");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="glass-surface">
        <CardHeader>
          <CardTitle className="text-base">Upload Batch Resource</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              required
              aria-label="Document title"
              placeholder="Document Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <select
              aria-label="Document category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
            >
              <option value="academic">Academic</option>
              <option value="timetable">Timetable</option>
              <option value="handbook">Handbook</option>
              <option value="form">Form</option>
              <option value="general">General</option>
            </select>
            <select
              aria-label="Document visibility"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              className="h-9 rounded-md border border-input/90 bg-background/85 px-3 text-sm shadow-sm aurora-ring"
            >
              <option value="all_batch">All Batch</option>
              <option value="verified_only">Verified Students Only</option>
              <option value="reps_only">Representatives Only</option>
            </select>
            <Input
              ref={fileInputRef}
              type="file"
              aria-label="Document file (max 10 MB)"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Button type="submit" disabled={uploading} className="w-fit sm:col-span-2 lg:col-span-4">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />{" "}
              {uploading ? "Uploading..." : "Upload Document"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {documents.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">No documents uploaded yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload batch handbooks, timetables, or forms above.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {documents.map((doc) => (
            <Card key={doc.id} className="glass-surface">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{doc.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {doc.file_name} · {formatBytes(doc.file_size)} · {formatDate(doc.created_at)}
                    </p>
                  </div>
                </div>
                <Badge variant="outline" className="shrink-0 capitalize">
                  {doc.visibility.replace(/_/g, " ")}
                </Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
