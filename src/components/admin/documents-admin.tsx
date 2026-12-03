"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBytes, formatDate } from "@/lib/utils";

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

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return toast.error("Select a file to upload");
    setUploading(true);
    try {
      const supabase = createClient();
      const filePath = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadErr } = await supabase.storage
        .from("documents")
        .upload(filePath, file);
      if (uploadErr) return toast.error(uploadErr.message);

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
      if (dbErr) return toast.error(dbErr.message);

      toast.success("Document uploaded");
      setTitle("");
      setFile(null);
      router.refresh();
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Upload Batch Resource</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-4">
            <Input
              required
              placeholder="Document Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="academic">Academic</option>
              <option value="timetable">Timetable</option>
              <option value="handbook">Handbook</option>
              <option value="form">Form</option>
              <option value="general">General</option>
            </select>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="all_batch">All Batch</option>
              <option value="verified_only">Verified Students Only</option>
              <option value="reps_only">Representatives Only</option>
            </select>
            <Input
              type="file"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Button type="submit" disabled={uploading} className="sm:col-span-4 w-fit">
              <Upload className="h-3.5 w-3.5" /> {uploading ? "Uploading..." : "Upload Document"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {documents.map((doc) => (
          <Card key={doc.id}>
            <CardContent className="flex items-center justify-between p-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{doc.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {doc.file_name} · {formatBytes(doc.file_size)} · {formatDate(doc.created_at)}
                  </p>
                </div>
              </div>
              <Badge variant="outline">{doc.visibility.replace(/_/g, " ")}</Badge>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
