"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  Check,
  Eye,
  GraduationCap,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  triggerFailureFeedback,
  triggerSuccessFeedback,
} from "@/components/ui/success-feedback";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useThemePalette } from "@/components/theme-provider";
import {
  DEFAULT_THEME_ID,
  THEME_CATALOG,
  THEME_IDS,
  getThemeDefinition,
  type ThemeId,
} from "@/lib/themes/catalog";
import {
  PORTAL_MODULE_KEYS,
  STUDENT_LANDING_PATHS,
  batchInfoSettingsSchema,
  gpaPolicySettingsSchema,
  portalPolicySettingsSchema,
  privacyPolicySettingsSchema,
  registrationPolicySettingsSchema,
  systemPreferencesSettingsSchema,
  type StudentLandingPath,
} from "@/lib/validations/schemas";
import type {
  PortalModuleConfig,
  PortalModuleKey,
  PortalModuleVisibility,
  SystemSettingKey,
  SystemSettingsMap,
} from "@/types/database";

const PORTAL_MODULE_META: Record<
  PortalModuleKey,
  { label: string; description: string }
> = {
  directory: {
    label: "Student Directory",
    description: "Peer directory lookup and student profiles.",
  },
  academics: {
    label: "Academics & GPA",
    description: "Module enrolments, grades, and GPA calculator.",
  },
  department_selection: {
    label: "Department Selection",
    description: "Department preference submission and allocation rounds.",
  },
  announcements: {
    label: "Announcements",
    description: "Batch-wide and department-targeted announcements.",
  },
  surveys: {
    label: "Surveys & Polls",
    description: "Student feedback forms and batch polls.",
  },
  events: {
    label: "Events & Calendar",
    description: "Scheduled sessions, workshops, and RSVP tracking.",
  },
  tasks: {
    label: "Tasks & Submissions",
    description: "Assignments, deadlines, and student submissions.",
  },
  documents: {
    label: "Documents & Resources",
    description: "Shared academic handouts and batch files.",
  },
  requests: {
    label: "Student Requests",
    description: "Letters, verification, and administrative support requests.",
  },
  notifications: {
    label: "Notifications",
    description: "In-app alert feed and broadcast messages.",
  },
};

const STUDENT_LANDING_PAGE_OPTIONS: ReadonlyArray<{
  path: StudentLandingPath;
  label: string;
  moduleKey?: PortalModuleKey;
}> = [
  { path: "/portal", label: "Overview Dashboard (/portal)" },
  {
    path: "/portal/announcements",
    label: "Announcements (/portal/announcements)",
    moduleKey: "announcements",
  },
  {
    path: "/portal/academics",
    label: "Academics & GPA (/portal/academics)",
    moduleKey: "academics",
  },
  {
    path: "/portal/events",
    label: "Events & Calendar (/portal/events)",
    moduleKey: "events",
  },
  {
    path: "/portal/surveys",
    label: "Surveys & Polls (/portal/surveys)",
    moduleKey: "surveys",
  },
  {
    path: "/portal/tasks",
    label: "Tasks & Submissions (/portal/tasks)",
    moduleKey: "tasks",
  },
  {
    path: "/portal/documents",
    label: "Documents & Resources (/portal/documents)",
    moduleKey: "documents",
  },
  {
    path: "/portal/directory",
    label: "Student Directory (/portal/directory)",
    moduleKey: "directory",
  },
];

function applyDomThemePreview(themeId: string) {
  if (typeof document === "undefined") return;
  const def = getThemeDefinition(themeId);
  document.documentElement.dataset.theme = def.id;
  document.documentElement.classList.remove("light", "dark");
  document.documentElement.classList.add(def.modeHint);
  document.documentElement.style.colorScheme = def.modeHint;
}

function normalizePortalModules(
  raw?: Partial<Record<PortalModuleKey, PortalModuleConfig>>
): Record<PortalModuleKey, PortalModuleConfig> {
  const result = {} as Record<PortalModuleKey, PortalModuleConfig>;
  for (const key of PORTAL_MODULE_KEYS) {
    const existing = raw?.[key];
    result[key] = {
      enabled: existing?.enabled ?? true,
      visibility: existing?.visibility ?? "visible",
      ...(existing?.maintenance_message ? { maintenance_message: existing.maintenance_message } : {}),
    };
  }
  return result;
}

type TabId = "general" | "portal" | "academic" | "privacy" | "preferences";

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "general", label: "General & Batch", icon: Building2 },
  { id: "portal", label: "Student Portal", icon: Shield },
  { id: "academic", label: "Academic", icon: GraduationCap },
  { id: "privacy", label: "Privacy & Access", icon: Lock },
  { id: "preferences", label: "Preferences", icon: SlidersHorizontal },
];

const COMMON_TIMEZONES = [
  "Asia/Colombo",
  "UTC",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "Australia/Sydney",
];

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function buildPartialPatch<K extends SystemSettingKey>(
  key: K,
  saved: SystemSettingsMap[K],
  draft: SystemSettingsMap[K]
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  const savedObj = saved as unknown as Record<string, unknown>;
  const draftObj = draft as unknown as Record<string, unknown>;

  for (const field of Object.keys(draftObj)) {
    if (key === "system_preferences" && field === "default_notification_channels") {
      const sCh = (savedObj[field] as Record<string, unknown> | undefined) ?? {};
      const dCh = (draftObj[field] as Record<string, unknown> | undefined) ?? {};
      const chPatch: Record<string, unknown> = {};
      for (const chKey of Object.keys(dCh)) {
        if (!deepEqual(sCh[chKey], dCh[chKey])) {
          chPatch[chKey] = dCh[chKey];
        }
      }
      if (Object.keys(chPatch).length > 0) {
        patch[field] = chPatch;
      }
      continue;
    }

    if (!deepEqual(savedObj[field], draftObj[field])) {
      patch[field] = draftObj[field];
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start justify-between gap-4 rounded-md border p-3 transition-colors hover:bg-muted/30"
    >
      <div className="space-y-0.5">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </div>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 rounded border-input accent-primary"
      />
    </label>
  );
}

export function SettingsManager() {
  const router = useRouter();
  const { setPalette } = useThemePalette("admin");
  const [activeTab, setActiveTab] = React.useState<TabId>("general");
  const [savedSettings, setSavedSettings] = React.useState<SystemSettingsMap | null>(null);
  const [draftSettings, setDraftSettings] = React.useState<SystemSettingsMap | null>(null);
  const [domainsInput, setDomainsInput] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [conflictError, setConflictError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [previewThemeId, setPreviewThemeId] = React.useState<ThemeId | null>(null);
  const initialDomThemeRef = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    if (typeof document !== "undefined" && initialDomThemeRef.current === undefined) {
      initialDomThemeRef.current = document.documentElement.dataset.theme ?? "";
    }
    return () => {
      if (typeof document !== "undefined" && initialDomThemeRef.current !== undefined) {
        if (initialDomThemeRef.current) {
          document.documentElement.dataset.theme = initialDomThemeRef.current;
        } else {
          delete document.documentElement.dataset.theme;
        }
      }
    };
  }, []);

  React.useEffect(() => {
    if (typeof document === "undefined") return;
    if (previewThemeId) {
      applyDomThemePreview(previewThemeId);
      return;
    }
    const savedPalette = savedSettings?.batch_info.theme_palette;
    const draftPalette = draftSettings?.batch_info.theme_palette;
    if (draftPalette && savedPalette && draftPalette !== savedPalette) {
      applyDomThemePreview(draftPalette);
    } else if (savedPalette) {
      applyDomThemePreview(savedPalette);
    } else if (initialDomThemeRef.current) {
      applyDomThemePreview(initialDomThemeRef.current);
    }
  }, [
    previewThemeId,
    draftSettings?.batch_info.theme_palette,
    savedSettings?.batch_info.theme_palette,
  ]);

  const loadSettings = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setConflictError(null);
    setFieldErrors({});
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      const body = (await res.json()) as { settings?: SystemSettingsMap; error?: string };
      if (!res.ok || !body.settings) {
        throw new Error(body.error ?? "Failed to load system settings.");
      }
      setSavedSettings(body.settings);
      setDraftSettings(structuredClone(body.settings));
      setDomainsInput(body.settings.registration_policy.allowed_email_domains.join(", "));
      setPreviewThemeId(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load system settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const changedCategories = React.useMemo(() => {
    if (!savedSettings || !draftSettings) return [];
    const keys: SystemSettingKey[] = [
      "batch_info",
      "registration_policy",
      "portal_policy",
      "gpa_policy",
      "privacy_policy",
      "system_preferences",
    ];
    const diffs: Array<{ key: SystemSettingKey; value: Record<string, unknown> }> = [];
    for (const key of keys) {
      const patch = buildPartialPatch(key, savedSettings[key], draftSettings[key]);
      if (patch) {
        diffs.push({ key, value: patch });
      }
    }
    return diffs;
  }, [savedSettings, draftSettings]);

  const isDirty = changedCategories.length > 0;

  React.useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const discardChanges = () => {
    if (!savedSettings) return;
    setDraftSettings(structuredClone(savedSettings));
    setDomainsInput(savedSettings.registration_policy.allowed_email_domains.join(", "));
    setPreviewThemeId(null);
    setFieldErrors({});
    setConflictError(null);
    if (typeof document !== "undefined") {
      applyDomThemePreview(
        savedSettings.batch_info.theme_palette ??
          (initialDomThemeRef.current || DEFAULT_THEME_ID)
      );
    }
    toast.info("Unsaved changes discarded.");
  };

  const validateDraft = (draft: SystemSettingsMap): Record<string, string> => {
    const errors: Record<string, string> = {};
    const checks: Array<[SystemSettingKey, { success: boolean; error?: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } } }]> = [
      ["batch_info", batchInfoSettingsSchema.safeParse(draft.batch_info)],
      ["registration_policy", registrationPolicySettingsSchema.safeParse(draft.registration_policy)],
      ["portal_policy", portalPolicySettingsSchema.safeParse(draft.portal_policy)],
      ["gpa_policy", gpaPolicySettingsSchema.safeParse(draft.gpa_policy)],
      ["privacy_policy", privacyPolicySettingsSchema.safeParse(draft.privacy_policy)],
      ["system_preferences", systemPreferencesSettingsSchema.safeParse(draft.system_preferences)],
    ];

    for (const [key, result] of checks) {
      if (!result.success && result.error) {
        const flat = result.error.flatten().fieldErrors;
        for (const [field, msgs] of Object.entries(flat)) {
          if (msgs && msgs.length > 0) {
            errors[`${key}.${field}`] = msgs[0];
          }
        }
      }
    }
    return errors;
  };

  const saveChanges = async () => {
    if (!savedSettings || !draftSettings || !isDirty) return;
    setConflictError(null);

    const validationErrors = validateDraft(draftSettings);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      toast.error("Please fix the highlighted validation errors before saving.");
      triggerFailureFeedback({
        title: "Validation Failed",
        description: "Please fix the highlighted setting errors before saving.",
      });
      return;
    }

    setFieldErrors({});
    setSaving(true);
    let updatedSaved = structuredClone(savedSettings);

    try {
      for (const diff of changedCategories) {
        const res = await fetch("/api/admin/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(diff),
        });
        const body = (await res.json()) as {
          ok?: boolean;
          setting?: { key: SystemSettingKey; value: SystemSettingsMap[SystemSettingKey] };
          error?: string;
          details?: { fieldErrors?: Record<string, string[] | undefined> };
        };

        if (res.status === 409) {
          setSavedSettings(updatedSaved);
          setConflictError(
            "Settings were updated by another administrator while you were editing. Reload the latest values before retrying so no changes are overwritten."
          );
          toast.error("Settings changed elsewhere. Reload required.");
          triggerFailureFeedback({
            title: "Concurrent Update Detected",
            description:
              "Settings were updated by another administrator. Reload latest settings before retrying.",
          });
          return;
        }

        if (!res.ok) {
          if (body.details?.fieldErrors) {
            const serverFieldErrors: Record<string, string> = {};
            for (const [field, msgs] of Object.entries(body.details.fieldErrors)) {
              if (msgs && msgs.length > 0) {
                serverFieldErrors[`${diff.key}.${field}`] = msgs[0];
              }
            }
            setFieldErrors(serverFieldErrors);
          }
          throw new Error(body.error ?? `Failed to update ${diff.key}.`);
        }

        if (body.setting) {
          updatedSaved = {
            ...updatedSaved,
            [body.setting.key]: body.setting.value,
          };
        }
      }

      setSavedSettings(updatedSaved);
      setDraftSettings(structuredClone(updatedSaved));
      setDomainsInput(updatedSaved.registration_policy.allowed_email_domains.join(", "));
      setPreviewThemeId(null);
      if (updatedSaved.batch_info.theme_palette) {
        initialDomThemeRef.current = updatedSaved.batch_info.theme_palette;
        setPalette(updatedSaved.batch_info.theme_palette, { userOverride: false });
      }
      toast.success("System settings saved.");
      triggerSuccessFeedback({
        title: "Settings Saved",
        description: "System and theme configuration updated successfully.",
      });
      router.refresh();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Failed to save settings.";
      toast.error(errorMsg);
      triggerFailureFeedback({
        title: "Failed to Save Settings",
        description: errorMsg,
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full max-w-2xl" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (loadError || !draftSettings) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Unable to Load Settings</CardTitle>
          <CardDescription>{loadError ?? "An unexpected error occurred."}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={() => void loadSettings()}>
            <RefreshCw className="h-4 w-4" /> Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const err = (path: string) =>
    fieldErrors[path] ? (
      <p className="text-xs text-destructive">{fieldErrors[path]}</p>
    ) : null;

  return (
    <div className="space-y-6">
      {conflictError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div>
              <p className="font-medium text-destructive">Concurrent Update Detected</p>
              <p className="text-xs text-muted-foreground">{conflictError}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadSettings()}
            className="shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Reload Latest Settings
          </Button>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as TabId)}
        className="space-y-4"
      >
        <TabsList
          aria-label="System settings categories"
          className="h-auto flex-wrap justify-start gap-1"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger key={tab.id} value={tab.id} className="gap-2">
                <Icon className="h-4 w-4" />
                {tab.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="general">
        <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">General &amp; Batch Identity</CardTitle>
            <CardDescription>
              Configure application branding, batch identity, and default appearance.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="app_name" className="text-xs font-medium">
                Application Name
              </label>
              <Input
                id="app_name"
                value={draftSettings.batch_info.app_name ?? "BatchSphere"}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: { ...draftSettings.batch_info, app_name: e.target.value },
                  })
                }
              />
              {err("batch_info.app_name")}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="batch_name" className="text-xs font-medium">
                Batch Name
              </label>
              <Input
                id="batch_name"
                value={draftSettings.batch_info.batch_name}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: { ...draftSettings.batch_info, batch_name: e.target.value },
                  })
                }
              />
              {err("batch_info.batch_name")}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="university_name" className="text-xs font-medium">
                University Name
              </label>
              <Input
                id="university_name"
                value={draftSettings.batch_info.university_name}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: { ...draftSettings.batch_info, university_name: e.target.value },
                  })
                }
              />
              {err("batch_info.university_name")}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="academic_year" className="text-xs font-medium">
                Academic Year Label
              </label>
              <Input
                id="academic_year"
                value={draftSettings.batch_info.academic_year}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: { ...draftSettings.batch_info, academic_year: e.target.value },
                  })
                }
                placeholder="2025/2026"
              />
              {err("batch_info.academic_year")}
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="tagline" className="text-xs font-medium">
                Tagline
              </label>
              <Input
                id="tagline"
                value={draftSettings.batch_info.tagline}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: { ...draftSettings.batch_info, tagline: e.target.value },
                  })
                }
              />
              {err("batch_info.tagline")}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="logo_url" className="text-xs font-medium">
                Logo URL
              </label>
              <Input
                id="logo_url"
                value={draftSettings.batch_info.logo_url ?? ""}
                onChange={(e) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: {
                      ...draftSettings.batch_info,
                      logo_url: e.target.value.trim() === "" ? null : e.target.value,
                    },
                  })
                }
                placeholder="https://... or /logo.png"
              />
              <p className="text-xs text-muted-foreground">
                Must use https:// or a relative / path.
              </p>
              {err("batch_info.logo_url")}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="default_theme" className="text-xs font-medium">
                Default Theme
              </label>
              <Select
                value={draftSettings.batch_info.default_theme ?? "system"}
                onValueChange={(value) =>
                  setDraftSettings({
                    ...draftSettings,
                    batch_info: {
                      ...draftSettings.batch_info,
                      default_theme: value as "light" | "dark" | "system",
                    },
                  })
                }
              >
                <SelectTrigger id="default_theme">
                  <SelectValue placeholder="Select theme" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">System</SelectItem>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                </SelectContent>
              </Select>
              {err("batch_info.default_theme")}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Palette className="h-4 w-4 text-primary" aria-hidden="true" />
                  Theme Management (7 Curated Palettes)
                </CardTitle>
                <CardDescription>
                  Select the default platform theme palette with live preview, and control which
                  themes are enabled globally or available to students in the Student Portal.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {previewThemeId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPreviewThemeId(null)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Revert Preview
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPreviewThemeId(null);
                    setDraftSettings({
                      ...draftSettings,
                      batch_info: {
                        ...draftSettings.batch_info,
                        theme_palette: DEFAULT_THEME_ID,
                        enabled_themes: [...THEME_IDS],
                        student_enabled_themes: [...THEME_IDS],
                      },
                    });
                  }}
                >
                  Enable All 7 Themes
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {err("batch_info.theme_palette")}
            {err("batch_info.enabled_themes")}
            {err("batch_info.student_enabled_themes")}

            {(() => {
              const selectedPalette: ThemeId =
                draftSettings.batch_info.theme_palette ?? DEFAULT_THEME_ID;
              const enabledThemes: ThemeId[] =
                draftSettings.batch_info.enabled_themes &&
                draftSettings.batch_info.enabled_themes.length > 0
                  ? draftSettings.batch_info.enabled_themes
                  : [...THEME_IDS];
              const studentEnabledThemes: ThemeId[] =
                draftSettings.batch_info.student_enabled_themes ?? [...THEME_IDS];

              const handleSelectDefaultPalette = (id: ThemeId) => {
                const nextEnabled = enabledThemes.includes(id)
                  ? enabledThemes
                  : [...enabledThemes, id];
                const nextStudent =
                  studentEnabledThemes.length === 0
                    ? []
                    : studentEnabledThemes.length === 1 &&
                        studentEnabledThemes[0] === selectedPalette
                      ? [id]
                      : studentEnabledThemes.includes(id)
                        ? studentEnabledThemes
                        : [...studentEnabledThemes, id];
                const modeHint = getThemeDefinition(id).modeHint;
                setPreviewThemeId(null);
                setDraftSettings({
                  ...draftSettings,
                  batch_info: {
                    ...draftSettings.batch_info,
                    theme_palette: id,
                    default_theme: modeHint,
                    enabled_themes: nextEnabled,
                    student_enabled_themes: nextStudent,
                  },
                });
              };

              const handleToggleEnabled = (id: ThemeId, checked: boolean) => {
                if (!checked && enabledThemes.length <= 1) {
                  toast.error("At least one theme palette must remain enabled.");
                  return;
                }
                const nextEnabled = checked
                  ? Array.from(new Set([...enabledThemes, id]))
                  : enabledThemes.filter((t) => t !== id);
                const nextDefault =
                  !checked && selectedPalette === id
                    ? nextEnabled[0] ?? DEFAULT_THEME_ID
                    : selectedPalette;
                const nextStudent = checked
                  ? studentEnabledThemes
                  : studentEnabledThemes.filter((t) => t !== id);

                setDraftSettings({
                  ...draftSettings,
                  batch_info: {
                    ...draftSettings.batch_info,
                    theme_palette: nextDefault,
                    enabled_themes: nextEnabled,
                    student_enabled_themes: nextStudent,
                  },
                });
              };

              const handleToggleStudentEnabled = (id: ThemeId, checked: boolean) => {
                const nextEnabled =
                  checked && !enabledThemes.includes(id)
                    ? [...enabledThemes, id]
                    : enabledThemes;
                const nextStudent = checked
                  ? Array.from(new Set([...studentEnabledThemes, id]))
                  : studentEnabledThemes.filter((t) => t !== id);

                setDraftSettings({
                  ...draftSettings,
                  batch_info: {
                    ...draftSettings.batch_info,
                    enabled_themes: nextEnabled,
                    student_enabled_themes: nextStudent,
                  },
                });
              };

              return (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {THEME_CATALOG.map((theme) => {
                    const isDefault = selectedPalette === theme.id;
                    const isEnabled = enabledThemes.includes(theme.id);
                    const isStudentEnabled =
                      isEnabled && studentEnabledThemes.includes(theme.id);
                    const isPreviewing = previewThemeId === theme.id;

                    return (
                      <div
                        key={theme.id}
                        className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 transition-all ${
                          isDefault
                            ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                            : isPreviewing
                              ? "border-aurora-cyan bg-aurora-cyan/5"
                              : "border-border/80 bg-card/60 hover:border-border"
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold">{theme.name}</span>
                                <Badge variant="outline" className="text-[10px] capitalize">
                                  {theme.modeHint}
                                </Badge>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                                {theme.description}
                              </p>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1.5 rounded-md border border-border/60 p-2"
                            style={{ backgroundColor: theme.swatches.background }}
                            aria-label={`${theme.name} color swatches`}
                          >
                            <span
                              className="h-5 w-5 rounded-full border border-white/20"
                              style={{ backgroundColor: theme.swatches.background }}
                              title="Background"
                            />
                            <span
                              className="h-5 w-5 rounded-full border border-white/20"
                              style={{ backgroundColor: theme.swatches.surface }}
                              title="Surface"
                            />
                            <span
                              className="h-5 w-5 rounded-full border border-white/20"
                              style={{ backgroundColor: theme.swatches.primary }}
                              title="Primary"
                            />
                            <span
                              className="h-5 w-5 rounded-full border border-white/20"
                              style={{ backgroundColor: theme.swatches.accent }}
                              title="Accent"
                            />
                            <span className="ml-auto text-[10px] font-mono text-white/80 mix-blend-difference">
                              {theme.id}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2 border-t border-border/60 pt-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant={isDefault ? "default" : "outline"}
                              className="h-7 flex-1 text-xs"
                              onClick={() => handleSelectDefaultPalette(theme.id)}
                            >
                              {isDefault && (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              )}
                              {isDefault ? "Default Theme" : "Set Default"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={isPreviewing ? "secondary" : "ghost"}
                              className="h-7 px-2.5 text-xs"
                              onClick={() =>
                                setPreviewThemeId(isPreviewing ? null : theme.id)
                              }
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              {isPreviewing ? "Previewing" : "Preview"}
                            </Button>
                          </div>

                          <div className="space-y-1.5 pt-1 text-xs">
                            <label className="flex cursor-pointer items-center justify-between gap-2">
                              <span className="text-muted-foreground">Enabled Globally</span>
                              <input
                                type="checkbox"
                                checked={isEnabled}
                                disabled={isEnabled && enabledThemes.length <= 1}
                                onChange={(e) =>
                                  handleToggleEnabled(theme.id, e.target.checked)
                                }
                                className="h-3.5 w-3.5 rounded border-input accent-primary"
                              />
                            </label>
                            <label className="flex cursor-pointer items-center justify-between gap-2">
                              <span className="text-muted-foreground">
                                Student Portal Access
                              </span>
                              <input
                                type="checkbox"
                                checked={isStudentEnabled}
                                onChange={(e) =>
                                  handleToggleStudentEnabled(theme.id, e.target.checked)
                                }
                                className="h-3.5 w-3.5 rounded border-input accent-primary"
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </CardContent>
        </Card>
        </div>
        </TabsContent>

        <TabsContent value="portal">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Registration &amp; Verification Policy</CardTitle>
              <CardDescription>
                Control student onboarding, admin approval, and allowed university email domains.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <ToggleRow
                id="allow_self_registration"
                label="Allow Self Registration"
                description="Allow students to create accounts via /register."
                checked={draftSettings.registration_policy.allow_self_registration}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    registration_policy: {
                      ...draftSettings.registration_policy,
                      allow_self_registration: checked,
                    },
                  })
                }
              />
              <ToggleRow
                id="require_admin_verification"
                label="Require Admin Verification"
                description="New student registrations remain pending until verified by a representative."
                checked={draftSettings.registration_policy.require_admin_verification}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    registration_policy: {
                      ...draftSettings.registration_policy,
                      require_admin_verification: checked,
                    },
                  })
                }
              />
              <div className="space-y-1.5 pt-1">
                <label htmlFor="allowed_email_domains" className="text-xs font-medium">
                  Allowed Email Domains
                </label>
                <Input
                  id="allowed_email_domains"
                  value={domainsInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setDomainsInput(raw);
                    const parsedDomains = raw
                      .split(/[,\n]+/)
                      .map((d) => d.trim().toLowerCase())
                      .filter(Boolean);
                    setDraftSettings({
                      ...draftSettings,
                      registration_policy: {
                        ...draftSettings.registration_policy,
                        allowed_email_domains: parsedDomains,
                      },
                    });
                  }}
                  placeholder="eng.ruh.ac.lk, gmail.com (leave blank to allow all)"
                />
                <p className="text-xs text-muted-foreground">
                  Comma-separated list of domain names. Leave empty to permit any domain.
                </p>
                {err("registration_policy.allowed_email_domains")}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Portal Availability &amp; Visibility</CardTitle>
              <CardDescription>
                Manage maintenance mode and what unverified student accounts can access.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <ToggleRow
                id="portal_maintenance_mode"
                label="Portal Maintenance Mode"
                description="Temporarily restrict student portal access while admins perform updates."
                checked={draftSettings.portal_policy.portal_maintenance_mode}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    portal_policy: {
                      ...draftSettings.portal_policy,
                      portal_maintenance_mode: checked,
                    },
                  })
                }
              />
              <div className="space-y-1.5">
                <label htmlFor="maintenance_message" className="text-xs font-medium">
                  Maintenance Message
                </label>
                <Input
                  id="maintenance_message"
                  value={draftSettings.portal_policy.maintenance_message}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      portal_policy: {
                        ...draftSettings.portal_policy,
                        maintenance_message: e.target.value,
                      },
                    })
                  }
                />
                {err("portal_policy.maintenance_message")}
              </div>
              <ToggleRow
                id="allow_unverified_announcements"
                label="Allow Unverified Users to View Announcements"
                description="Show batch announcements to pending students before verification."
                checked={draftSettings.portal_policy.allow_unverified_announcements}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    portal_policy: {
                      ...draftSettings.portal_policy,
                      allow_unverified_announcements: checked,
                    },
                  })
                }
              />
              <ToggleRow
                id="allow_unverified_document_access"
                label="Allow Unverified Users to Access Documents"
                description="Permit unverified accounts to open batch-wide documents."
                checked={draftSettings.portal_policy.allow_unverified_document_access}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    portal_policy: {
                      ...draftSettings.portal_policy,
                      allow_unverified_document_access: checked,
                    },
                  })
                }
              />

              <div className="space-y-1.5 rounded-md border p-3">
                <label htmlFor="default_landing_path" className="text-xs font-medium">
                  Default Student Post-Login Landing Page
                </label>
                <p className="text-xs text-muted-foreground">
                  Choose where students land immediately after signing in when no deep-link URL was
                  requested. If a chosen module is hidden or under maintenance, students safely fall
                  back to <code className="rounded bg-muted px-1 py-0.5 font-mono">/portal</code>.
                </p>
                <Select
                  value={
                    STUDENT_LANDING_PATHS.includes(
                      (draftSettings.portal_policy.default_landing_path ??
                        "/portal") as StudentLandingPath
                    )
                      ? (draftSettings.portal_policy.default_landing_path ?? "/portal")
                      : "/portal"
                  }
                  onValueChange={(value) =>
                    setDraftSettings({
                      ...draftSettings,
                      portal_policy: {
                        ...draftSettings.portal_policy,
                        default_landing_path: value as StudentLandingPath,
                      },
                    })
                  }
                >
                  <SelectTrigger id="default_landing_path" className="max-w-md">
                    <SelectValue placeholder="Select student landing page" />
                  </SelectTrigger>
                  <SelectContent>
                    {STUDENT_LANDING_PAGE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.path} value={opt.path}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {(() => {
                  const currentLanding = (draftSettings.portal_policy.default_landing_path ??
                    "/portal") as StudentLandingPath;
                  const selectedOption = STUDENT_LANDING_PAGE_OPTIONS.find(
                    (o) => o.path === currentLanding
                  );
                  if (!selectedOption?.moduleKey) return null;
                  const modCfg = normalizePortalModules(
                    draftSettings.portal_policy.portal_modules
                  )[selectedOption.moduleKey];
                  if (
                    modCfg.enabled === false ||
                    modCfg.visibility === "hidden" ||
                    modCfg.visibility === "maintenance"
                  ) {
                    return (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        Note: {PORTAL_MODULE_META[selectedOption.moduleKey].label} is currently{" "}
                        {modCfg.visibility === "maintenance" ? "in maintenance" : "hidden/disabled"},
                        so student logins will automatically redirect to{" "}
                        <code className="font-mono">/portal</code> until it is visible again.
                      </p>
                    );
                  }
                  return null;
                })()}
                {err("portal_policy.default_landing_path")}
              </div>

              <div className="space-y-2">
                <ToggleRow
                  id="enable_content_protection"
                  label="Content Copy Deterrence"
                  description="Deter casual right-click context menus, text dragging, and clipboard copy on read-only student portal views while preserving full keyboard navigation and form input editing."
                  checked={draftSettings.portal_policy.enable_content_protection ?? false}
                  onChange={(checked) =>
                    setDraftSettings({
                      ...draftSettings,
                      portal_policy: {
                        ...draftSettings.portal_policy,
                        enable_content_protection: checked,
                      },
                    })
                  }
                />
                <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
                  Transparency &amp; Accessibility Note: Client-side copy deterrence only discourages
                  accidental or casual copying on read-only portal pages without interfering with{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono">Tab</code> /{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono">Enter</code> /{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono">Escape</code> keyboard
                  navigation, screen readers, or form fields. Authoritative data protection is
                  enforced server-side via Supabase Row-Level Security (RLS), authenticated session
                  validation, and short-lived signed document URLs.
                </p>
                {err("portal_policy.enable_content_protection")}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Student Portal Module Controls</CardTitle>
                  <CardDescription>
                    Enable, hide, set read-only, or place individual student portal modules into maintenance.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const resetModules = normalizePortalModules();
                    setDraftSettings({
                      ...draftSettings,
                      portal_policy: {
                        ...draftSettings.portal_policy,
                        portal_modules: resetModules,
                      },
                    });
                  }}
                >
                  Reset All to Visible
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {err("portal_policy.portal_modules")}
              <div className="grid gap-3">
                {PORTAL_MODULE_KEYS.map((moduleKey) => {
                  const meta = PORTAL_MODULE_META[moduleKey];
                  const modulesMap = normalizePortalModules(
                    draftSettings.portal_policy.portal_modules
                  );
                  const modCfg = modulesMap[moduleKey];
                  const updateModule = (patch: Partial<PortalModuleConfig>) => {
                    const nextMod: PortalModuleConfig = {
                      enabled: patch.enabled ?? modCfg.enabled,
                      visibility: patch.visibility ?? modCfg.visibility,
                    };
                    const nextMsg =
                      patch.maintenance_message !== undefined
                        ? patch.maintenance_message
                        : modCfg.maintenance_message;
                    if (nextMsg && nextMsg.trim().length > 0) {
                      nextMod.maintenance_message = nextMsg;
                    }
                    setDraftSettings({
                      ...draftSettings,
                      portal_policy: {
                        ...draftSettings.portal_policy,
                        portal_modules: {
                          ...modulesMap,
                          [moduleKey]: nextMod,
                        },
                      },
                    });
                  };

                  return (
                    <div
                      key={moduleKey}
                      className="flex flex-col gap-3 rounded-md border p-3 transition-colors hover:bg-muted/20"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <label
                          htmlFor={`portal_module_enabled_${moduleKey}`}
                          className="flex cursor-pointer items-start gap-3"
                        >
                          <input
                            id={`portal_module_enabled_${moduleKey}`}
                            type="checkbox"
                            checked={modCfg.enabled}
                            onChange={(e) =>
                              updateModule({
                                enabled: e.target.checked,
                                visibility:
                                  !e.target.checked && modCfg.visibility === "visible"
                                    ? "hidden"
                                    : e.target.checked && modCfg.visibility === "hidden"
                                      ? "visible"
                                      : modCfg.visibility,
                              })
                            }
                            className="mt-1 h-4 w-4 rounded border-input accent-primary"
                          />
                          <div className="space-y-0.5">
                            <span className="block text-sm font-medium">{meta.label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {meta.description}
                            </span>
                          </div>
                        </label>

                        <div className="w-full sm:w-44">
                          <Select
                            value={modCfg.visibility}
                            onValueChange={(value) =>
                              updateModule({
                                visibility: value as PortalModuleVisibility,
                                enabled: value === "hidden" ? false : modCfg.enabled,
                              })
                            }
                          >
                            <SelectTrigger
                              id={`portal_module_visibility_${moduleKey}`}
                              aria-label={`${meta.label} visibility`}
                            >
                              <SelectValue placeholder="Visibility" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="visible">Visible</SelectItem>
                              <SelectItem value="read_only">Read-Only</SelectItem>
                              <SelectItem value="maintenance">Maintenance</SelectItem>
                              <SelectItem value="hidden">Hidden</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {modCfg.visibility === "maintenance" && (
                        <div className="space-y-1 pl-7">
                          <label
                            htmlFor={`portal_module_msg_${moduleKey}`}
                            className="text-xs font-medium text-muted-foreground"
                          >
                            Module Maintenance Message (optional)
                          </label>
                          <Input
                            id={`portal_module_msg_${moduleKey}`}
                            value={modCfg.maintenance_message ?? ""}
                            onChange={(e) =>
                              updateModule({ maintenance_message: e.target.value })
                            }
                            placeholder={`Custom notice when ${meta.label} is under maintenance`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
        </TabsContent>

        <TabsContent value="academic">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Academic &amp; GPA Policy</CardTitle>
            <CardDescription>
              Batch-wide GPA calculation and result publication defaults. Manage academic years,
              semesters, and modules in{" "}
              <Link href="/admin/academics" className="text-primary hover:underline">
                Academics
              </Link>{" "}
              and grading scales in{" "}
              <Link href="/admin/results" className="text-primary hover:underline">
                GPA &amp; Results
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="decimal_places" className="text-xs font-medium">
                  GPA Decimal Places (1–4)
                </label>
                <Input
                  id="decimal_places"
                  type="number"
                  min={1}
                  max={4}
                  value={draftSettings.gpa_policy.decimal_places}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      gpa_policy: {
                        ...draftSettings.gpa_policy,
                        decimal_places: Number(e.target.value) || 2,
                      },
                    })
                  }
                />
                {err("gpa_policy.decimal_places")}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="repeat_grade_policy" className="text-xs font-medium">
                  Repeat Grade Policy
                </label>
                <Select
                  value={draftSettings.gpa_policy.repeat_grade_policy}
                  onValueChange={(value) =>
                    setDraftSettings({
                      ...draftSettings,
                      gpa_policy: {
                        ...draftSettings.gpa_policy,
                        repeat_grade_policy: value as "highest" | "latest" | "all",
                      },
                    })
                  }
                >
                  <SelectTrigger id="repeat_grade_policy">
                    <SelectValue placeholder="Select repeat policy" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="highest">Highest Attempt</SelectItem>
                    <SelectItem value="latest">Latest Attempt</SelectItem>
                    <SelectItem value="all">Include All Attempts</SelectItem>
                  </SelectContent>
                </Select>
                {err("gpa_policy.repeat_grade_policy")}
              </div>
            </div>

            <ToggleRow
              id="include_failed_in_gpa"
              label="Include Failed Modules in GPA"
              description="Count 0.0 grade-point modules in cumulative GPA denominator."
              checked={draftSettings.gpa_policy.include_failed_in_gpa}
              onChange={(checked) =>
                setDraftSettings({
                  ...draftSettings,
                  gpa_policy: {
                    ...draftSettings.gpa_policy,
                    include_failed_in_gpa: checked,
                  },
                })
              }
            />

            <ToggleRow
              id="auto_publish_results"
              label="Automatically Publish Results"
              description="Publish newly entered results immediately instead of saving as draft."
              checked={draftSettings.gpa_policy.auto_publish_results ?? false}
              onChange={(checked) =>
                setDraftSettings({
                  ...draftSettings,
                  gpa_policy: {
                    ...draftSettings.gpa_policy,
                    auto_publish_results: checked,
                  },
                })
              }
            />

            <div className="space-y-3 border-t border-border/60 pt-4">
              <div className="space-y-0.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Special Result Status Rules
                </h4>
                <p className="text-xs text-muted-foreground">
                  Configure how incomplete, withdrawn, and absent examination entries affect credit
                  denominators and weighted GPA calculations.
                </p>
              </div>

              <ToggleRow
                id="exclude_incomplete_from_gpa"
                label="Exclude Incomplete (I) from GPA"
                description="Omit incomplete (I) module results from GPA credit denominators until a final grade is recorded."
                checked={draftSettings.gpa_policy.exclude_incomplete_from_gpa ?? true}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    gpa_policy: {
                      ...draftSettings.gpa_policy,
                      exclude_incomplete_from_gpa: checked,
                    },
                  })
                }
              />

              <ToggleRow
                id="exclude_withdrawn_from_gpa"
                label="Exclude Withdrawn (W) from GPA"
                description="Omit officially withdrawn (W) module enrolments from semester and cumulative GPA calculations."
                checked={draftSettings.gpa_policy.exclude_withdrawn_from_gpa ?? true}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    gpa_policy: {
                      ...draftSettings.gpa_policy,
                      exclude_withdrawn_from_gpa: checked,
                    },
                  })
                }
              />

              <ToggleRow
                id="include_absent_as_zero"
                label="Count Absent (AB) as 0.0 Grade Point"
                description="Include absent (AB) examination entries as 0.0 grade points in GPA denominators (when disabled, absent entries are excluded from GPA)."
                checked={draftSettings.gpa_policy.include_absent_as_zero ?? false}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    gpa_policy: {
                      ...draftSettings.gpa_policy,
                      include_absent_as_zero: checked,
                    },
                  })
                }
              />
            </div>
          </CardContent>
        </Card>
        </TabsContent>

        <TabsContent value="privacy">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Privacy &amp; Access</CardTitle>
            <CardDescription>
              Protect student contact details and control directory visibility. Role permissions are
              managed separately in{" "}
              <Link href="/admin/representatives" className="text-primary hover:underline">
                Representatives
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="directory_visibility" className="text-xs font-medium">
                Directory Visibility
              </label>
              <Select
                value={draftSettings.privacy_policy.directory_visibility}
                onValueChange={(value) =>
                  setDraftSettings({
                    ...draftSettings,
                    privacy_policy: {
                      ...draftSettings.privacy_policy,
                      directory_visibility: value as
                        | "active_only"
                        | "verified_only"
                        | "hidden",
                    },
                  })
                }
              >
                <SelectTrigger id="directory_visibility" className="max-w-xs">
                  <SelectValue placeholder="Select visibility" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active_only">Active Students Only</SelectItem>
                  <SelectItem value="verified_only">Verified Students Only</SelectItem>
                  <SelectItem value="hidden">Hidden from Students</SelectItem>
                </SelectContent>
              </Select>
              {err("privacy_policy.directory_visibility")}
            </div>

            <ToggleRow
              id="show_email_in_directory"
              label="Show Email in Student Directory"
              description="Display university email addresses in the peer directory."
              checked={draftSettings.privacy_policy.show_email_in_directory}
              onChange={(checked) =>
                setDraftSettings({
                  ...draftSettings,
                  privacy_policy: {
                    ...draftSettings.privacy_policy,
                    show_email_in_directory: checked,
                  },
                })
              }
            />

            <ToggleRow
              id="show_phone_in_directory"
              label="Show Phone in Student Directory"
              description="Display student phone numbers in the peer directory."
              checked={draftSettings.privacy_policy.show_phone_in_directory}
              onChange={(checked) =>
                setDraftSettings({
                  ...draftSettings,
                  privacy_policy: {
                    ...draftSettings.privacy_policy,
                    show_phone_in_directory: checked,
                  },
                })
              }
            />

            <ToggleRow
              id="allow_student_profile_edits"
              label="Allow Students to Edit Their Profiles"
              description="Permit students to update bio, phone, and emergency contact details."
              checked={draftSettings.privacy_policy.allow_student_profile_edits}
              onChange={(checked) =>
                setDraftSettings({
                  ...draftSettings,
                  privacy_policy: {
                    ...draftSettings.privacy_policy,
                    allow_student_profile_edits: checked,
                  },
                })
              }
            />
          </CardContent>
        </Card>
        </TabsContent>

        <TabsContent value="preferences">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">System Preferences</CardTitle>
            <CardDescription>
              Regional formatting, default notification channels, and audit log retention.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="timezone" className="text-xs font-medium">
                  Timezone (IANA)
                </label>
                <Input
                  id="timezone"
                  list="common-timezones"
                  value={draftSettings.system_preferences.timezone}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      system_preferences: {
                        ...draftSettings.system_preferences,
                        timezone: e.target.value,
                      },
                    })
                  }
                />
                <datalist id="common-timezones">
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
                {err("system_preferences.timezone")}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="date_format" className="text-xs font-medium">
                  Date Format
                </label>
                <Select
                  value={draftSettings.system_preferences.date_format}
                  onValueChange={(value) =>
                    setDraftSettings({
                      ...draftSettings,
                      system_preferences: {
                        ...draftSettings.system_preferences,
                        date_format: value as
                          | "YYYY-MM-DD"
                          | "DD/MM/YYYY"
                          | "MM/DD/YYYY",
                      },
                    })
                  }
                >
                  <SelectTrigger id="date_format">
                    <SelectValue placeholder="Select date format" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                    <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                    <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                  </SelectContent>
                </Select>
                {err("system_preferences.date_format")}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="audit_log_retention_days" className="text-xs font-medium">
                  Audit Log Retention (30–3650 days)
                </label>
                <Input
                  id="audit_log_retention_days"
                  type="number"
                  min={30}
                  max={3650}
                  value={draftSettings.system_preferences.audit_log_retention_days}
                  onChange={(e) =>
                    setDraftSettings({
                      ...draftSettings,
                      system_preferences: {
                        ...draftSettings.system_preferences,
                        audit_log_retention_days: Number(e.target.value) || 365,
                      },
                    })
                  }
                />
                {err("system_preferences.audit_log_retention_days")}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleRow
                id="channel_in_app"
                label="In-App Notifications"
                description="Enable in-app notifications by default for batch updates."
                checked={draftSettings.system_preferences.default_notification_channels.in_app}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    system_preferences: {
                      ...draftSettings.system_preferences,
                      default_notification_channels: {
                        ...draftSettings.system_preferences.default_notification_channels,
                        in_app: checked,
                      },
                    },
                  })
                }
              />
              <ToggleRow
                id="channel_email"
                label="Email Notifications"
                description="Enable email delivery by default for important alerts."
                checked={draftSettings.system_preferences.default_notification_channels.email}
                onChange={(checked) =>
                  setDraftSettings({
                    ...draftSettings,
                    system_preferences: {
                      ...draftSettings.system_preferences,
                      default_notification_channels: {
                        ...draftSettings.system_preferences.default_notification_channels,
                        email: checked,
                      },
                    },
                  })
                }
              />
            </div>
          </CardContent>
        </Card>
        </TabsContent>
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card p-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {isDirty ? (
            <Badge variant="secondary">Unsaved changes</Badge>
          ) : (
            <span>All changes saved.</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={discardChanges}
            disabled={!isDirty || saving}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Discard Changes
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void saveChanges()}
            disabled={!isDirty || saving}
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>
    </div>
  );
}
