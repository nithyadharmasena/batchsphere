"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { triggerSuccessFeedback } from "@/components/ui/success-feedback";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  autoDetectColumnMappings,
  CANONICAL_STUDENT_FIELDS,
  CUSTOM_MAPPING_PREFIX,
  IGNORE_MAPPING_VALUE,
} from "@/lib/import/column-mapper";
import type {
  CustomFieldType,
  Department,
  StudentCustomFieldDefinition,
  StudentImportBatch,
  StudentImportMapping,
} from "@/types/database";

export type CsvImportHistoryItem = Pick<
  StudentImportBatch,
  | "id"
  | "filename"
  | "total_rows"
  | "imported_rows"
  | "duplicate_rows"
  | "error_rows"
  | "created_at"
> &
  Partial<Pick<StudentImportBatch, "updated_rows" | "status" | "mapping_name">>;

export interface CsvImportWizardProps {
  departments: Department[];
  customFields: StudentCustomFieldDefinition[];
  savedMappings: StudentImportMapping[];
  importHistory?: CsvImportHistoryItem[];
  onImportSuccess: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isDepartmentScoped?: boolean;
  assignedDepartment?: { id: string; code: string; name: string } | null;
}

type WizardStep = 1 | 2 | 3 | 4;
type PreviewFilter = "all" | "insert" | "update" | "duplicate" | "error";

interface PreviewRowItem {
  rowNumber: number;
  action: "insert" | "update" | "duplicate" | "error";
  registration_number: string | null;
  full_name: string | null;
  email: string | null;
  department_code: string | null;
  matchedBy?: string;
  existingStudent?: {
    id: string;
    registration_number: string;
    full_name: string;
  } | null;
  message?: string;
  warnings: string[];
}

interface PreviewResponseData {
  summary: {
    totalRows: number;
    newInserts: number;
    existingMatches: number;
    inFileDuplicates: number;
    errors: number;
    warnings: number;
  };
  globalWarnings: string[];
  unmappedColumns: string[];
  rows: PreviewRowItem[];
}

interface ImportExecutionReport {
  imported: number;
  updated: number;
  skippedExisting: number;
  duplicates: Array<{
    rowNumber: number;
    registration_number: string;
    email: string | null;
    reason: string;
  }>;
  errors: Array<{ rowNumber: number; message: string }>;
  warnings?: Array<{ rowNumber: number; message: string }>;
  status: "completed" | "rolled_back" | "failed";
}

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;
const ALLOWED_IMPORT_EXT_RE = /\.(csv|xlsx|xls)$/i;

const STEP_LABELS: Array<{ step: WizardStep; title: string }> = [
  { step: 1, title: "Upload File" },
  { step: 2, title: "Map Columns" },
  { step: 3, title: "Dry-Run Preview" },
  { step: 4, title: "Import Report" },
];

function slugifyFieldKey(label: string): string {
  const cleaned = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  if (!cleaned) return "";
  return /^[a-z]/.test(cleaned) ? cleaned : `cf_${cleaned}`.slice(0, 48);
}

function getSampleValue(rows: Array<Record<string, unknown>>, header: string): string {
  for (const row of rows) {
    const val = row[header];
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      const str = String(val).trim();
      return str.length > 42 ? `${str.slice(0, 39)}...` : str;
    }
  }
  return "—";
}

export function CsvImportWizard({
  departments,
  customFields: initialCustomFields,
  savedMappings: initialSavedMappings,
  importHistory: _importHistory,
  onImportSuccess,
  open,
  onOpenChange,
  isDepartmentScoped = false,
  assignedDepartment = null,
}: CsvImportWizardProps) {
  const [step, setStep] = React.useState<WizardStep>(1);
  const [customFields, setCustomFields] =
    React.useState<StudentCustomFieldDefinition[]>(initialCustomFields);
  const [savedMappings, setSavedMappings] =
    React.useState<StudentImportMapping[]>(initialSavedMappings);

  const [filename, setFilename] = React.useState("");
  const [rawRows, setRawRows] = React.useState<Array<Record<string, unknown>>>([]);
  const [headers, setHeaders] = React.useState<string[]>([]);
  const [selectedPresetId, setSelectedPresetId] = React.useState<string>("__auto__");
  const [parsingFile, setParsingFile] = React.useState(false);

  const [columnMapping, setColumnMapping] = React.useState<Record<string, string>>({});
  const [confidenceMap, setConfidenceMap] = React.useState<
    Record<string, "exact" | "alias" | "fuzzy" | "custom" | "unmapped">
  >({});

  const [newMappingName, setNewMappingName] = React.useState("");
  const [savingMapping, setSavingMapping] = React.useState(false);

  // Inline custom field creator state
  const [creatingFieldForHeader, setCreatingFieldForHeader] = React.useState<string | null>(null);
  const [newFieldLabel, setNewFieldLabel] = React.useState("");
  const [newFieldKey, setNewFieldKey] = React.useState("");
  const [newFieldType, setNewFieldType] = React.useState<CustomFieldType>("text");
  const [newFieldOptions, setNewFieldOptions] = React.useState("");
  const [savingCustomField, setSavingCustomField] = React.useState(false);

  // Step 3 Preview state
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewData, setPreviewData] = React.useState<PreviewResponseData | null>(null);
  const [previewFilter, setPreviewFilter] = React.useState<PreviewFilter>("all");
  const [confirmOverwrite, setConfirmOverwrite] = React.useState(false);

  // Step 4 Execution state
  const [executingImport, setExecutingImport] = React.useState(false);
  const [importReport, setImportReport] = React.useState<ImportExecutionReport | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setCustomFields(initialCustomFields);
  }, [initialCustomFields]);

  React.useEffect(() => {
    setSavedMappings(initialSavedMappings);
  }, [initialSavedMappings]);

  const resetWizard = React.useCallback(() => {
    setStep(1);
    setFilename("");
    setRawRows([]);
    setHeaders([]);
    setSelectedPresetId("__auto__");
    setColumnMapping({});
    setConfidenceMap({});
    setNewMappingName("");
    setCreatingFieldForHeader(null);
    setNewFieldLabel("");
    setNewFieldKey("");
    setNewFieldType("text");
    setNewFieldOptions("");
    setPreviewData(null);
    setPreviewFilter("all");
    setConfirmOverwrite(false);
    setImportReport(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleCloseChange = (nextOpen: boolean) => {
    if (!nextOpen && (parsingFile || previewLoading || executingImport)) {
      return;
    }
    if (!nextOpen) {
      resetWizard();
    }
    onOpenChange(nextOpen);
  };

  const applyPresetOrAutoDetect = React.useCallback(
    (detectedHeaders: string[], presetId: string, fieldsList: StudentCustomFieldDefinition[]) => {
      const auto = autoDetectColumnMappings(detectedHeaders, fieldsList);
      if (presetId === "__auto__") {
        setColumnMapping(auto.mapping);
        setConfidenceMap(auto.confidence);
        return;
      }

      const preset = savedMappings.find((m) => m.id === presetId);
      if (!preset) {
        setColumnMapping(auto.mapping);
        setConfidenceMap(auto.confidence);
        return;
      }

      const merged: Record<string, string> = {};
      const nextConfidence: typeof auto.confidence = {};
      for (const h of detectedHeaders) {
        if (Object.prototype.hasOwnProperty.call(preset.mapping_json, h)) {
          merged[h] = preset.mapping_json[h];
          nextConfidence[h] =
            preset.mapping_json[h] === IGNORE_MAPPING_VALUE ? "unmapped" : "exact";
        } else {
          merged[h] = auto.mapping[h] ?? IGNORE_MAPPING_VALUE;
          nextConfidence[h] = auto.confidence[h] ?? "unmapped";
        }
      }
      setColumnMapping(merged);
      setConfidenceMap(nextConfidence);
      setNewMappingName(preset.name);
    },
    [savedMappings]
  );

  const handleFileSelect = async (file: File | undefined) => {
    if (!file || parsingFile) return;

    if (!ALLOWED_IMPORT_EXT_RE.test(file.name)) {
      toast.error("Please select a .csv, .xlsx, or .xls spreadsheet file.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      toast.error("Import file exceeds the 5 MB size limit.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setParsingFile(true);
    try {
      let parsedRows: Array<Record<string, unknown>> = [];
      if (file.name.toLowerCase().endsWith(".csv")) {
        const [{ default: Papa }, text] = await Promise.all([
          import("papaparse"),
          file.text(),
        ]);
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        parsedRows = parsed.data ?? [];
      } else {
        const [XLSX, buffer] = await Promise.all([
          import("xlsx"),
          file.arrayBuffer(),
        ]);
        const wb = XLSX.read(buffer, { type: "array", cellDates: true });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) {
          throw new Error("The uploaded spreadsheet has no sheets.");
        }
        const sheet = wb.Sheets[firstSheetName];
        parsedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
          defval: "",
        });
      }

      if (parsedRows.length === 0) {
        toast.error("The uploaded file contains no data rows.");
        return;
      }
      if (parsedRows.length > MAX_IMPORT_ROWS) {
        toast.error(
          `File has ${parsedRows.length} rows. Maximum ${MAX_IMPORT_ROWS} rows per import batch.`
        );
        return;
      }

      const headerSet = new Set<string>();
      for (const r of parsedRows) {
        for (const k of Object.keys(r)) {
          if (k.trim()) headerSet.add(k);
        }
      }
      const detectedHeaders = Array.from(headerSet);
      if (detectedHeaders.length === 0) {
        toast.error("No column headers could be detected in the uploaded file.");
        return;
      }

      setFilename(file.name);
      setRawRows(parsedRows);
      setHeaders(detectedHeaders);
      applyPresetOrAutoDetect(detectedHeaders, selectedPresetId, customFields);
      setStep(2);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to parse the selected spreadsheet."
      );
    } finally {
      setParsingFile(false);
    }
  };

  const mappedTargetsSummary = React.useMemo(() => {
    const counts = new Map<string, string[]>();
    for (const [header, target] of Object.entries(columnMapping)) {
      if (!target || target === IGNORE_MAPPING_VALUE) continue;
      const list = counts.get(target) ?? [];
      list.push(header);
      counts.set(target, list);
    }
    const duplicateTargets = Array.from(counts.entries())
      .filter(([, cols]) => cols.length > 1)
      .map(([target, cols]) => ({ target, cols }));

    return {
      hasRegNo: counts.has("registration_number"),
      hasFullName: counts.has("full_name"),
      duplicateTargets,
      mappedCount: counts.size,
    };
  }, [columnMapping]);

  const handleSaveMappingPreset = async () => {
    const trimmedName = newMappingName.trim();
    if (!trimmedName) {
      toast.error("Enter a preset name before saving.");
      return;
    }
    if (savingMapping) return;

    setSavingMapping(true);
    try {
      const customFieldKeys = Array.from(
        new Set(
          Object.values(columnMapping)
            .filter((v) => v.startsWith(CUSTOM_MAPPING_PREFIX))
            .map((v) => v.slice(CUSTOM_MAPPING_PREFIX.length))
        )
      );

      const res = await fetch("/api/admin/import-mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          mapping_json: columnMapping,
          custom_fields_json: customFieldKeys,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to save column mapping preset.");
        return;
      }
      if (data?.mapping) {
        const saved = data.mapping as StudentImportMapping;
        setSavedMappings((prev) => {
          const idx = prev.findIndex((m) => m.id === saved.id || m.name === saved.name);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = saved;
            return copy;
          }
          return [saved, ...prev];
        });
        setSelectedPresetId(saved.id);
      }
      toast.success(`Saved mapping preset "${trimmedName}"`);
    } catch {
      toast.error("Failed to save mapping preset.");
    } finally {
      setSavingMapping(false);
    }
  };

  const handleCreateCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustomField) return;
    const label = newFieldLabel.trim();
    const key = newFieldKey.trim() || slugifyFieldKey(label);
    if (!label || !/^[a-z][a-z0-9_]{1,48}$/.test(key)) {
      toast.error(
        "Field key must start with a lowercase letter and contain only a-z, 0-9, and _."
      );
      return;
    }

    const options =
      newFieldType === "select"
        ? newFieldOptions
            .split(",")
            .map((o) => o.trim())
            .filter(Boolean)
        : [];

    setSavingCustomField(true);
    try {
      const res = await fetch("/api/admin/custom-fields", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key,
          label,
          field_type: newFieldType,
          options,
          is_searchable: true,
          is_visible_to_student: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to create custom field.");
        return;
      }

      const created = data.customField as StudentCustomFieldDefinition;
      setCustomFields((prev) => [...prev, created]);
      if (creatingFieldForHeader) {
        setColumnMapping((prev) => ({
          ...prev,
          [creatingFieldForHeader]: `${CUSTOM_MAPPING_PREFIX}${created.key}`,
        }));
        setConfidenceMap((prev) => ({
          ...prev,
          [creatingFieldForHeader]: "custom",
        }));
      }
      setCreatingFieldForHeader(null);
      setNewFieldLabel("");
      setNewFieldKey("");
      setNewFieldType("text");
      setNewFieldOptions("");
      toast.success(`Created custom field "${created.label}"`);
    } catch {
      toast.error("Failed to create custom field.");
    } finally {
      setSavingCustomField(false);
    }
  };

  const handleRunPreview = async () => {
    if (previewLoading) return;
    if (!mappedTargetsSummary.hasRegNo || !mappedTargetsSummary.hasFullName) {
      toast.error(
        "Please map both Registration Number and Full Name before running preview."
      );
      return;
    }

    setPreviewLoading(true);
    try {
      const activeCustomFieldKeys = customFields.map((c) => c.key);
      const res = await fetch("/api/students/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          rows: rawRows,
          mapping: columnMapping,
          customFields: activeCustomFieldKeys,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "Failed to generate import preview.");
        return;
      }
      setPreviewData(data as PreviewResponseData);
      setConfirmOverwrite(false);
      setPreviewFilter("all");
      setStep(3);
    } catch {
      toast.error("Network error while running dry-run preview.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecuteImport = async () => {
    if (executingImport || !previewData) return;
    setExecutingImport(true);
    try {
      const activeCustomFieldKeys = customFields.map((c) => c.key);
      const res = await fetch("/api/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          rows: rawRows,
          mapping: columnMapping,
          mappingName: newMappingName.trim() || null,
          customFields: activeCustomFieldKeys,
          confirmOverwrite,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "Student import failed.");
        return;
      }

      const report = data as ImportExecutionReport;
      setImportReport(report);
      setStep(4);
      if (report.imported > 0 || report.updated > 0) {
        const msg = `Import complete: ${report.imported} inserted, ${report.updated} updated.`;
        toast.success(msg);
        triggerSuccessFeedback({
          title: "Student Import Complete",
          description: `${report.imported} inserted, ${report.updated} updated. Existing unmentioned students were preserved.`,
        });
        onImportSuccess();
      } else {
        toast.info("Import completed with 0 records modified.");
      }
    } catch {
      toast.error("Network error while executing student import.");
    } finally {
      setExecutingImport(false);
    }
  };

  const filteredPreviewRows = React.useMemo(() => {
    if (!previewData) return [];
    if (previewFilter === "all") return previewData.rows;
    return previewData.rows.filter((r) => r.action === previewFilter);
  }, [previewData, previewFilter]);

  const canProceedImport =
    previewData !== null &&
    (previewData.summary.newInserts > 0 ||
      (confirmOverwrite && previewData.summary.existingMatches > 0));

  return (
    <Dialog open={open} onOpenChange={handleCloseChange}>
      <DialogContent className="max-w-5xl p-0 overflow-hidden">
        <div className="border-b border-border/70 bg-card/80 px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <FileSpreadsheet className="h-5 w-5 text-aurora-cyan" aria-hidden="true" />
              Flexible Student CSV / Excel Import
            </DialogTitle>
            <DialogDescription>
              Map arbitrary spreadsheet columns to BatchSphere student & custom fields with a
              zero-write dry-run preview.
            </DialogDescription>
          </DialogHeader>

          <nav aria-label="Import wizard steps" className="mt-4 grid grid-cols-4 gap-2">
            {STEP_LABELS.map((item) => {
              const active = step === item.step;
              const completed = step > item.step;
              return (
                <div
                  key={item.step}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? "border-aurora-cyan/60 bg-aurora-cyan/10 text-foreground font-medium"
                      : completed
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-border/60 bg-background/40 text-muted-foreground"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      active
                        ? "bg-aurora-cyan text-slate-950"
                        : completed
                          ? "bg-emerald-500 text-white"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {completed ? "✓" : item.step}
                  </span>
                  <span className="truncate">{item.title}</span>
                </div>
              );
            })}
          </nav>
        </div>

        <div className="max-h-[68vh] overflow-y-auto px-6 py-5 space-y-5">
          {/* STEP 1: FILE UPLOAD */}
          {step === 1 && (
            <div className="space-y-5">
              {savedMappings.length > 0 && (
                <div className="rounded-lg border border-border/70 bg-muted/30 p-4 space-y-2">
                  <label
                    htmlFor="import-saved-mapping"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    Column Mapping Preset (optional)
                  </label>
                  <Select value={selectedPresetId} onValueChange={setSelectedPresetId}>
                    <SelectTrigger id="import-saved-mapping" aria-label="Column mapping preset">
                      <SelectValue placeholder="Auto-detect columns automatically" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__auto__">
                        Auto-detect columns automatically
                      </SelectItem>
                      {savedMappings.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  void handleFileSelect(dropped);
                }}
                className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border/80 bg-background/50 px-6 py-12 text-center transition-colors hover:border-aurora-cyan/60"
              >
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-aurora-cyan/15 text-aurora-cyan">
                  {parsingFile ? (
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-6 w-6" aria-hidden="true" />
                  )}
                </div>
                <p className="text-sm font-medium text-foreground">
                  {parsingFile
                    ? "Parsing spreadsheet..."
                    : "Drop a CSV or Excel file here, or browse"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Supports .csv, .xlsx, .xls up to 5 MB ({MAX_IMPORT_ROWS} rows max per batch)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => void handleFileSelect(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  disabled={parsingFile}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose Spreadsheet File
                </Button>
              </div>

              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-1.5">
                <p className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-200">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Non-Destructive Data Integrity Guarantee
                </p>
                <p className="text-emerald-800/90 dark:text-emerald-200/90">
                  Bulk import only adds new students or updates matched rows — existing students
                  absent from this file are <strong>never deleted</strong>, blank CSV cells{" "}
                  <strong>never overwrite</strong> existing values, and conflicting identifier
                  matches are blocked safely.
                </p>
                {isDepartmentScoped && assignedDepartment && (
                  <p className="font-medium text-foreground pt-0.5">
                    Department Representative Scope: {assignedDepartment.code} —{" "}
                    {assignedDepartment.name} (imports are restricted to this department).
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-border/60 bg-muted/20 p-3.5 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Supported Student & Custom Fields</p>
                <p>
                  Flexible headers like &ldquo;Reg No&rdquo;, &ldquo;Name with Initials&rdquo;,
                  &ldquo;NIC&rdquo;, &ldquo;DOB&rdquo;, &ldquo;District&rdquo;, &ldquo;Z-Score&rdquo;,
                  &ldquo;WhatsApp&rdquo;, and &ldquo;Guardian Name&rdquo; are auto-detected. Email is
                  optional. Active departments ({departments.length}):{" "}
                  {departments.map((d) => d.code).join(", ") || "None"}.
                </p>
              </div>
            </div>
          )}

          {/* STEP 2: INTERACTIVE COLUMN MAPPER */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/30 px-4 py-3">
                <div className="text-xs">
                  <span className="font-medium text-foreground">{filename}</span>
                  <span className="ml-2 text-muted-foreground">
                    · {rawRows.length} rows · {headers.length} columns ({mappedTargetsSummary.mappedCount} mapped)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => applyPresetOrAutoDetect(headers, "__auto__", customFields)}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Re-Auto-Detect
                  </Button>
                </div>
              </div>

              {(!mappedTargetsSummary.hasRegNo || !mappedTargetsSummary.hasFullName) && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    Both <strong>Registration Number</strong> and <strong>Full Name</strong>{" "}
                    must be mapped to validate and import students.
                  </div>
                </div>
              )}

              {mappedTargetsSummary.duplicateTargets.length > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    Duplicate target mappings detected:{" "}
                    {mappedTargetsSummary.duplicateTargets
                      .map((d) => `${d.target} (${d.cols.join(", ")})`)
                      .join("; ")}
                    . Only the first non-empty column per row will be used.
                  </div>
                </div>
              )}

              {/* Inline Create Custom Field Form */}
              {creatingFieldForHeader !== null && (
                <form
                  onSubmit={handleCreateCustomField}
                  className="rounded-lg border border-aurora-violet/40 bg-aurora-violet/5 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-foreground">
                      Create New Custom Field for column &ldquo;{creatingFieldForHeader}&rdquo;
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCreatingFieldForHeader(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label htmlFor="cf-label" className="text-xs text-muted-foreground">
                        Display Label
                      </label>
                      <Input
                        id="cf-label"
                        required
                        placeholder="e.g. Hostel Room"
                        value={newFieldLabel}
                        onChange={(e) => {
                          setNewFieldLabel(e.target.value);
                          setNewFieldKey(slugifyFieldKey(e.target.value));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cf-key" className="text-xs text-muted-foreground">
                        Storage Key
                      </label>
                      <Input
                        id="cf-key"
                        required
                        placeholder="e.g. hostel_room"
                        value={newFieldKey}
                        onChange={(e) => setNewFieldKey(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="cf-type" className="text-xs text-muted-foreground">
                        Field Type
                      </label>
                      <Select
                        value={newFieldType}
                        onValueChange={(v) => setNewFieldType(v as CustomFieldType)}
                      >
                        <SelectTrigger id="cf-type" aria-label="Custom field type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="text">Text</SelectItem>
                          <SelectItem value="number">Number</SelectItem>
                          <SelectItem value="date">Date</SelectItem>
                          <SelectItem value="boolean">Yes / No</SelectItem>
                          <SelectItem value="select">Select Options</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {newFieldType === "select" && (
                    <div className="space-y-1">
                      <label htmlFor="cf-options" className="text-xs text-muted-foreground">
                        Allowed Options (comma-separated)
                      </label>
                      <Input
                        id="cf-options"
                        placeholder="Option A, Option B, Option C"
                        value={newFieldOptions}
                        onChange={(e) => setNewFieldOptions(e.target.value)}
                      />
                    </div>
                  )}
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={savingCustomField}>
                      {savingCustomField ? "Creating..." : "Create & Assign Field"}
                    </Button>
                  </div>
                </form>
              )}

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Spreadsheet Column</TableHead>
                    <TableHead>Sample Value</TableHead>
                    <TableHead>Detection</TableHead>
                    <TableHead>Target BatchSphere Field</TableHead>
                    <TableHead className="text-right">Custom</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {headers.map((header) => {
                    const target = columnMapping[header] ?? IGNORE_MAPPING_VALUE;
                    const conf = confidenceMap[header] ?? "unmapped";
                    return (
                      <TableRow key={header}>
                        <TableCell className="font-mono text-xs font-medium">
                          {header}
                        </TableCell>
                        <TableCell className="max-w-[200px] truncate text-xs text-muted-foreground">
                          {getSampleValue(rawRows, header)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              target === IGNORE_MAPPING_VALUE
                                ? "secondary"
                                : conf === "exact" || conf === "custom"
                                  ? "success"
                                  : "default"
                            }
                            className="capitalize text-[11px]"
                          >
                            {target === IGNORE_MAPPING_VALUE ? "ignored" : conf}
                          </Badge>
                        </TableCell>
                        <TableCell className="min-w-[230px]">
                          <Select
                            value={target}
                            onValueChange={(value) => {
                              setColumnMapping((prev) => ({ ...prev, [header]: value }));
                              setConfidenceMap((prev) => ({
                                ...prev,
                                [header]:
                                  value === IGNORE_MAPPING_VALUE
                                    ? "unmapped"
                                    : value.startsWith(CUSTOM_MAPPING_PREFIX)
                                      ? "custom"
                                      : "exact",
                              }));
                            }}
                          >
                            <SelectTrigger aria-label={`Map column ${header}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={IGNORE_MAPPING_VALUE}>
                                — Ignore this column —
                              </SelectItem>
                              <SelectGroup>
                                <SelectLabel>Canonical Student Fields</SelectLabel>
                                {CANONICAL_STUDENT_FIELDS.map((field) => (
                                  <SelectItem key={field.key} value={field.key}>
                                    {field.label}
                                    {field.requiredForInsert ? " *" : ""}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                              {customFields.length > 0 && (
                                <SelectGroup>
                                  <SelectLabel>Custom Fields</SelectLabel>
                                  {customFields.map((cf) => (
                                    <SelectItem
                                      key={cf.id}
                                      value={`${CUSTOM_MAPPING_PREFIX}${cf.key}`}
                                    >
                                      {cf.label} ({cf.field_type})
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              )}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setCreatingFieldForHeader(header);
                              setNewFieldLabel(header);
                              setNewFieldKey(slugifyFieldKey(header));
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New Field
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 p-3.5">
                <div className="flex flex-1 items-center gap-2 min-w-[240px]">
                  <Input
                    aria-label="Mapping preset name"
                    placeholder="Optional: save mapping preset name (e.g. UGC Intake 2024)"
                    value={newMappingName}
                    onChange={(e) => setNewMappingName(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={savingMapping || !newMappingName.trim()}
                    onClick={handleSaveMappingPreset}
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    {savingMapping ? "Saving..." : "Save Preset"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: DRY-RUN PREVIEW */}
          {step === 3 && previewData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-lg border border-border/70 bg-card/70 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Total Rows
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">
                    {previewData.summary.totalRows}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    New Inserts
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {previewData.summary.newInserts}
                  </p>
                </div>
                <div className="rounded-lg border border-aurora-cyan/40 bg-aurora-cyan/10 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-aurora-cyan">
                    Existing Matches
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-aurora-cyan">
                    {previewData.summary.existingMatches}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    File Duplicates
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    {previewData.summary.inFileDuplicates}
                  </p>
                </div>
                <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-red-700 dark:text-red-300">
                    Errors
                  </p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-red-700 dark:text-red-300">
                    {previewData.summary.errors}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <span className="font-semibold">Safe Merge Active:</span> Students missing from
                  this spreadsheet are never deleted, empty cells will not erase existing data, and
                  any row with conflicting identifiers is blocked as an error.
                </div>
              </div>

              {previewData.globalWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  {previewData.globalWarnings.map((w, idx) => (
                    <p key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              {previewData.summary.existingMatches > 0 && (
                <label className="flex items-start gap-3 rounded-lg border border-aurora-cyan/40 bg-aurora-cyan/10 p-4 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmOverwrite}
                    onChange={(e) => setConfirmOverwrite(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-border accent-aurora-cyan"
                  />
                  <div>
                    <p className="font-semibold text-foreground">
                      Confirm update of {previewData.summary.existingMatches} existing student
                      record{previewData.summary.existingMatches === 1 ? "" : "s"}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      When checked, matched records (by Registration No, Student ID, NIC, or Email)
                      will be updated and custom fields merged. Students absent from this file are
                      never deleted. Leave unchecked to skip existing matches.
                    </p>
                  </div>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {(["all", "insert", "update", "duplicate", "error"] as const).map((filterKey) => (
                  <Button
                    key={filterKey}
                    type="button"
                    size="sm"
                    variant={previewFilter === filterKey ? "default" : "outline"}
                    onClick={() => setPreviewFilter(filterKey)}
                    className="capitalize"
                  >
                    {filterKey === "all" ? "All Rows" : `${filterKey}s`}
                  </Button>
                ))}
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Row</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Reg No</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Dept</TableHead>
                    <TableHead>Notes / Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPreviewRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-xs text-muted-foreground">
                        No rows match the selected filter.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredPreviewRows.slice(0, 200).map((row) => (
                      <TableRow key={`${row.rowNumber}-${row.action}`}>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {row.rowNumber}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              row.action === "insert"
                                ? "success"
                                : row.action === "update"
                                  ? "default"
                                  : row.action === "duplicate"
                                    ? "warning"
                                    : "destructive"
                            }
                            className="capitalize"
                          >
                            {row.action === "update" && !confirmOverwrite
                              ? "skip (exists)"
                              : row.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {row.registration_number ?? "—"}
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-xs">
                          {row.full_name ?? "—"}
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate text-xs text-muted-foreground">
                          {row.email ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs">{row.department_code ?? "—"}</TableCell>
                        <TableCell className="max-w-[260px] text-xs text-muted-foreground">
                          {row.message && (
                            <span
                              className={
                                row.action === "error"
                                  ? "text-red-600 dark:text-red-300"
                                  : undefined
                              }
                            >
                              {row.message}
                            </span>
                          )}
                          {row.warnings.length > 0 && (
                            <span className="block text-[11px] text-amber-600 dark:text-amber-300">
                              {row.warnings.join(" ")}
                            </span>
                          )}
                          {!row.message && row.warnings.length === 0 && "Ready"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              {filteredPreviewRows.length > 200 && (
                <p className="text-xs text-muted-foreground">
                  Showing first 200 of {filteredPreviewRows.length} rows in preview table.
                </p>
              )}
            </div>
          )}

          {/* STEP 4: EXECUTION REPORT */}
          {step === 4 && importReport && (
            <div className="space-y-4">
              <div
                className={`flex items-start gap-3 rounded-lg border p-4 ${
                  importReport.status === "completed"
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-destructive/40 bg-destructive/10"
                }`}
              >
                {importReport.status === "completed" ? (
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <ShieldAlert
                    className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400"
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-foreground">
                    {importReport.status === "completed"
                      ? "Student import finished successfully"
                      : "Import rolled back due to a write error"}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {importReport.imported} inserted · {importReport.updated} updated ·{" "}
                    {importReport.skippedExisting} existing skipped ·{" "}
                    {importReport.duplicates.length} duplicates · {importReport.errors.length}{" "}
                    errors
                  </p>
                </div>
              </div>

              {importReport.errors.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-300">
                    <XCircle className="h-4 w-4" aria-hidden="true" /> Row Errors (
                    {importReport.errors.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 divide-y divide-border/60 text-xs">
                    {importReport.errors.map((err, i) => (
                      <div key={i} className="px-3 py-2 flex gap-3">
                        <span className="font-mono font-medium shrink-0">Row {err.rowNumber}</span>
                        <span className="text-muted-foreground">{err.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importReport.duplicates.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Duplicates / Skipped (
                    {importReport.duplicates.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 divide-y divide-border/60 text-xs">
                    {importReport.duplicates.map((dup, i) => (
                      <div key={i} className="px-3 py-2 flex justify-between gap-3">
                        <span className="font-mono font-medium">
                          Row {dup.rowNumber} · {dup.registration_number}
                        </span>
                        <span className="text-muted-foreground">{dup.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/80 px-6 py-3.5">
          <div>
            {step === 2 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  resetWizard();
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Choose Different File
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={executingImport}
                onClick={() => setStep(2)}
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Mapping
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={parsingFile || previewLoading || executingImport}
                onClick={() => handleCloseChange(false)}
              >
                Cancel
              </Button>
            )}

            {step === 2 && (
              <Button
                type="button"
                size="sm"
                disabled={
                  previewLoading ||
                  !mappedTargetsSummary.hasRegNo ||
                  !mappedTargetsSummary.hasFullName
                }
                onClick={() => void handleRunPreview()}
              >
                {previewLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />{" "}
                    Validating...
                  </>
                ) : (
                  <>
                    Preview Import <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </Button>
            )}

            {step === 3 && (
              <Button
                type="button"
                size="sm"
                disabled={executingImport || !canProceedImport}
                onClick={() => void handleExecuteImport()}
              >
                {executingImport ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />{" "}
                    Importing...
                  </>
                ) : (
                  <>
                    Confirm & Import{" "}
                    {previewData
                      ? previewData.summary.newInserts +
                        (confirmOverwrite ? previewData.summary.existingMatches : 0)
                      : 0}{" "}
                    Students
                  </>
                )}
              </Button>
            )}

            {step === 4 && (
              <Button type="button" size="sm" onClick={() => handleCloseChange(false)}>
                Done
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
