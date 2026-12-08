import { cache } from "react";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_THEME_ID,
  THEME_IDS,
  isValidThemeId,
  type ThemeId,
} from "@/lib/themes/catalog";
import {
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
  GpaPolicySettings,
  PortalModuleConfig,
  PortalModuleKey,
  PortalPolicySettings,
  RegistrationPolicySettings,
  SystemSettingKey,
  SystemSettingsMap,
} from "@/types/database";

export const DEFAULT_PORTAL_MODULES: Record<PortalModuleKey, PortalModuleConfig> = {
  directory: { enabled: true, visibility: "visible" },
  academics: { enabled: true, visibility: "visible" },
  department_selection: { enabled: true, visibility: "visible" },
  announcements: { enabled: true, visibility: "visible" },
  surveys: { enabled: true, visibility: "visible" },
  events: { enabled: true, visibility: "visible" },
  tasks: { enabled: true, visibility: "visible" },
  documents: { enabled: true, visibility: "visible" },
  requests: { enabled: true, visibility: "visible" },
  notifications: { enabled: true, visibility: "visible" },
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsMap = {
  batch_info: {
    app_name: "BatchSphere",
    batch_name: "Engineering Batch 27",
    university_name: "University Batch Portal",
    academic_year: "2025/2026",
    tagline: "One Batch. One Community. One Platform.",
    logo_url: null,
    default_theme: "system",
    theme_palette: DEFAULT_THEME_ID,
    enabled_themes: [...THEME_IDS],
    student_enabled_themes: [...THEME_IDS],
  },
  registration_policy: {
    allow_self_registration: true,
    require_admin_verification: true,
    allowed_email_domains: [],
  },
  portal_policy: {
    portal_maintenance_mode: false,
    maintenance_message: "The student portal is undergoing scheduled maintenance.",
    allow_unverified_announcements: true,
    allow_unverified_document_access: false,
    portal_modules: DEFAULT_PORTAL_MODULES,
    default_landing_path: "/portal",
    enable_content_protection: false,
  },
  gpa_policy: {
    decimal_places: 2,
    include_failed_in_gpa: true,
    repeat_grade_policy: "highest",
    auto_publish_results: false,
    exclude_incomplete_from_gpa: true,
    exclude_withdrawn_from_gpa: true,
    include_absent_as_zero: false,
  },
  privacy_policy: {
    directory_visibility: "active_only",
    show_email_in_directory: true,
    show_phone_in_directory: false,
    allow_student_profile_edits: true,
  },
  system_preferences: {
    timezone: "Asia/Colombo",
    date_format: "YYYY-MM-DD",
    default_notification_channels: {
      in_app: true,
      email: true,
    },
    audit_log_retention_days: 365,
  },
};

export function mergeAndValidateSetting<K extends SystemSettingKey>(
  key: K,
  rawValue: unknown
): { value: SystemSettingsMap[K]; valid: boolean; errorDetails?: unknown } {
  const defaults = DEFAULT_SYSTEM_SETTINGS[key];
  const rawObj =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? (rawValue as Record<string, unknown>)
      : null;

  let candidate: unknown = defaults;
  if (rawObj) {
    if (key === "system_preferences") {
      const defPrefs = DEFAULT_SYSTEM_SETTINGS.system_preferences;
      const rawChannels =
        rawObj.default_notification_channels &&
        typeof rawObj.default_notification_channels === "object" &&
        !Array.isArray(rawObj.default_notification_channels)
          ? (rawObj.default_notification_channels as Record<string, unknown>)
          : {};
      candidate = {
        ...defPrefs,
        ...rawObj,
        default_notification_channels: {
          ...defPrefs.default_notification_channels,
          ...rawChannels,
        },
      };
    } else if (key === "portal_policy") {
      const defPortal = DEFAULT_SYSTEM_SETTINGS.portal_policy;
      const defModules = defPortal.portal_modules ?? DEFAULT_PORTAL_MODULES;
      const rawModules =
        rawObj.portal_modules &&
        typeof rawObj.portal_modules === "object" &&
        !Array.isArray(rawObj.portal_modules)
          ? (rawObj.portal_modules as Record<string, unknown>)
          : null;
      const mergedModules: Record<string, unknown> = { ...defModules };
      if (rawModules) {
        for (const [modKey, modVal] of Object.entries(rawModules)) {
          const baseMod = (defModules as Record<string, PortalModuleConfig>)[modKey];
          if (baseMod && modVal && typeof modVal === "object" && !Array.isArray(modVal)) {
            mergedModules[modKey] = {
              ...baseMod,
              ...(modVal as Record<string, unknown>),
            };
          } else {
            mergedModules[modKey] = modVal;
          }
        }
      }
      candidate = {
        ...defPortal,
        ...rawObj,
        portal_modules: mergedModules,
      };
    } else {
      candidate = { ...defaults, ...rawObj };
    }
  } else if (rawValue !== undefined) {
    return {
      value: defaults,
      valid: false,
      errorDetails: { formErrors: ["Stored setting is not a JSON object"], fieldErrors: {} },
    };
  }

  let parsed:
    | ReturnType<typeof batchInfoSettingsSchema.safeParse>
    | ReturnType<typeof registrationPolicySettingsSchema.safeParse>
    | ReturnType<typeof portalPolicySettingsSchema.safeParse>
    | ReturnType<typeof gpaPolicySettingsSchema.safeParse>
    | ReturnType<typeof privacyPolicySettingsSchema.safeParse>
    | ReturnType<typeof systemPreferencesSettingsSchema.safeParse>;

  switch (key) {
    case "batch_info":
      parsed = batchInfoSettingsSchema.safeParse(candidate);
      break;
    case "registration_policy":
      parsed = registrationPolicySettingsSchema.safeParse(candidate);
      break;
    case "portal_policy":
      parsed = portalPolicySettingsSchema.safeParse(candidate);
      break;
    case "gpa_policy":
      parsed = gpaPolicySettingsSchema.safeParse(candidate);
      break;
    case "privacy_policy":
      parsed = privacyPolicySettingsSchema.safeParse(candidate);
      break;
    case "system_preferences":
      parsed = systemPreferencesSettingsSchema.safeParse(candidate);
      break;
  }

  if (!parsed.success) {
    return {
      value: defaults,
      valid: false,
      errorDetails: parsed.error.flatten(),
    };
  }

  return {
    value: parsed.data as SystemSettingsMap[K],
    valid: true,
  };
}

function resolveStoredSetting<K extends SystemSettingKey>(
  key: K,
  rawValue: unknown
): SystemSettingsMap[K] {
  const result = mergeAndValidateSetting(key, rawValue);
  if (!result.valid) {
    console.warn(
      `[settings] Invalid stored JSONB for "${key}", falling back to defaults:`,
      result.errorDetails
    );
  }
  return result.value;
}

/**
 * Loads all six System Settings categories using the authenticated Supabase
 * server client. Throws explicitly on database errors instead of returning
 * misleading defaults.
 */
export async function getSystemSettings(): Promise<SystemSettingsMap> {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("system_settings")
    .select("key, value");

  if (error) {
    throw new Error(`Failed to load system settings: ${error.message}`);
  }

  const byKey = new Map<string, unknown>();
  for (const row of data ?? []) {
    byKey.set(row.key, row.value);
  }

  return {
    batch_info: resolveStoredSetting("batch_info", byKey.get("batch_info")),
    registration_policy: resolveStoredSetting(
      "registration_policy",
      byKey.get("registration_policy")
    ),
    portal_policy: resolveStoredSetting("portal_policy", byKey.get("portal_policy")),
    gpa_policy: resolveStoredSetting("gpa_policy", byKey.get("gpa_policy")),
    privacy_policy: resolveStoredSetting("privacy_policy", byKey.get("privacy_policy")),
    system_preferences: resolveStoredSetting(
      "system_preferences",
      byKey.get("system_preferences")
    ),
  };
}

export const DEFAULT_APP_NAME = "BatchSphere";

export interface AppBranding {
  appName: string;
  tagline: string;
  logoUrl: string | null;
  defaultTheme: "light" | "dark" | "system";
}

export function resolveAppName(rawName?: string | null): string {
  const trimmed = typeof rawName === "string" ? rawName.trim() : "";
  return trimmed.length > 0 ? trimmed : DEFAULT_APP_NAME;
}

export function pickPublicBranding(rawValue: unknown): AppBranding {
  const defaults = DEFAULT_SYSTEM_SETTINGS.batch_info;
  if (rawValue === undefined || rawValue === null) {
    return {
      appName: resolveAppName(defaults.app_name),
      tagline: defaults.tagline,
      logoUrl: defaults.logo_url ?? null,
      defaultTheme: defaults.default_theme ?? "system",
    };
  }
  const resolved = resolveStoredSetting("batch_info", rawValue);
  return {
    appName: resolveAppName(resolved.app_name),
    tagline: resolved.tagline.trim() || defaults.tagline,
    logoUrl: resolved.logo_url ?? null,
    defaultTheme: resolved.default_theme ?? "system",
  };
}

/**
 * Per-request cached loader for public application branding (`batch_info`).
 * Uses the server-only service-role client to read ONLY `key = 'batch_info'`
 * and returns strictly allowlisted public fields (`appName`, `tagline`, `logoUrl`),
 * so anonymous visitors on `/`, `/login`, and `/register` see configured branding
 * without weakening `system_settings` RLS. Safely falls back to "BatchSphere".
 */
export const getAppBranding = cache(async (): Promise<AppBranding> => {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "batch_info")
      .maybeSingle();

    if (error) {
      console.error("[settings] Failed to load public branding:", error.message);
      return pickPublicBranding(undefined);
    }

    if (!data?.value) {
      return pickPublicBranding(undefined);
    }

    return pickPublicBranding(data.value);
  } catch (err) {
    console.error(
      "[settings] Unexpected error loading public branding:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return pickPublicBranding(undefined);
  }
});

export interface ThemeSettings {
  themePalette: ThemeId;
  enabledThemes: ThemeId[];
  studentEnabledThemes: ThemeId[];
}

export function pickThemeSettings(rawValue: unknown): ThemeSettings {
  const allThemes: ThemeId[] = [...THEME_IDS];
  if (rawValue === undefined || rawValue === null) {
    return {
      themePalette: DEFAULT_THEME_ID,
      enabledThemes: allThemes,
      studentEnabledThemes: allThemes,
    };
  }
  const resolved = resolveStoredSetting("batch_info", rawValue);
  const rawEnabled = Array.isArray(resolved.enabled_themes)
    ? resolved.enabled_themes.filter((t): t is ThemeId => isValidThemeId(t))
    : [];
  const enabledThemes = rawEnabled.length > 0 ? Array.from(new Set(rawEnabled)) : allThemes;
  const themePalette =
    isValidThemeId(resolved.theme_palette) && enabledThemes.includes(resolved.theme_palette)
      ? resolved.theme_palette
      : enabledThemes[0] ?? DEFAULT_THEME_ID;
  const rawStudent = Array.isArray(resolved.student_enabled_themes)
    ? resolved.student_enabled_themes.filter(
        (t): t is ThemeId => isValidThemeId(t) && enabledThemes.includes(t)
      )
    : enabledThemes;
  const studentEnabledThemes = Array.from(new Set(rawStudent));
  return {
    themePalette,
    enabledThemes,
    studentEnabledThemes,
  };
}

/**
 * Per-request cached loader for global 7-theme configuration (`batch_info`).
 * Uses the server-only admin client restricted to `key = 'batch_info'` so all
 * layouts receive the configured palette and allowed theme lists with safe fallback.
 */
export const getThemeSettings = cache(async (): Promise<ThemeSettings> => {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "batch_info")
      .maybeSingle();

    if (error) {
      console.error("[settings] Failed to load theme settings:", error.message);
      return pickThemeSettings(undefined);
    }

    if (!data?.value) {
      return pickThemeSettings(undefined);
    }

    return pickThemeSettings(data.value);
  } catch (err) {
    console.error(
      "[settings] Unexpected error loading theme settings:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return pickThemeSettings(undefined);
  }
});

/**
 * Per-request cached loader for `portal_policy` using the server-only
 * service-role client so student RLS/grant differences cannot silently disable
 * maintenance mode. Restricted strictly to `key = 'portal_policy'`.
 * Safely falls back to defaults (`portal_maintenance_mode: false`) if the row
 * is missing, invalid, or an unexpected error occurs.
 */
export const getPortalPolicy = cache(async (): Promise<PortalPolicySettings> => {
  const defaults = DEFAULT_SYSTEM_SETTINGS.portal_policy;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "portal_policy")
      .maybeSingle();

    if (error) {
      console.error("[settings] Failed to load portal_policy:", error.message);
      return defaults;
    }

    if (!data?.value) {
      console.warn("[settings] No portal_policy row found, using default portal_policy.");
      return defaults;
    }

    return resolveStoredSetting("portal_policy", data.value);
  } catch (err) {
    console.error(
      "[settings] Unexpected error loading portal_policy:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return defaults;
  }
});

/**
 * Per-request cached loader for `gpa_policy` using the server-only
 * service-role client. Restricted strictly to `key = 'gpa_policy'`, falling
 * back to defaults if the row is missing or invalid.
 */
export const getGpaPolicy = cache(async (): Promise<GpaPolicySettings> => {
  const defaults = DEFAULT_SYSTEM_SETTINGS.gpa_policy;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "gpa_policy")
      .maybeSingle();

    if (error) {
      console.error("[settings] Failed to load gpa_policy:", error.message);
      return defaults;
    }

    if (!data?.value) {
      return defaults;
    }

    return resolveStoredSetting("gpa_policy", data.value);
  } catch (err) {
    console.error(
      "[settings] Unexpected error loading gpa_policy:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return defaults;
  }
});

export { STUDENT_LANDING_PATHS, type StudentLandingPath };

const LANDING_PATH_TO_MODULE_KEY: Partial<Record<StudentLandingPath, PortalModuleKey>> = {
  "/portal/announcements": "announcements",
  "/portal/academics": "academics",
  "/portal/events": "events",
  "/portal/surveys": "surveys",
  "/portal/tasks": "tasks",
  "/portal/documents": "documents",
  "/portal/directory": "directory",
};

const STUDENT_LANDING_PATH_SET = new Set<string>(STUDENT_LANDING_PATHS);

/**
 * Resolves the post-login landing path for students from `portal_policy`.
 * Validates against `STUDENT_LANDING_PATHS` and verifies that any mapped
 * `portal_modules` entry is enabled and neither hidden nor under maintenance,
 * falling back safely to `"/portal"`.
 */
export function resolveStudentLandingPath(
  portalPolicy?: Partial<PortalPolicySettings> | null
): StudentLandingPath {
  const candidate = portalPolicy?.default_landing_path;
  if (typeof candidate !== "string" || !STUDENT_LANDING_PATH_SET.has(candidate)) {
    return "/portal";
  }

  const landingPath = candidate as StudentLandingPath;
  if (landingPath === "/portal") {
    return "/portal";
  }

  const moduleKey = LANDING_PATH_TO_MODULE_KEY[landingPath];
  if (moduleKey) {
    const modConfig = portalPolicy?.portal_modules?.[moduleKey];
    if (
      modConfig &&
      (modConfig.enabled === false ||
        modConfig.visibility === "hidden" ||
        modConfig.visibility === "maintenance")
    ) {
      return "/portal";
    }
  }

  return landingPath;
}

/**
 * Per-request cached loader for `registration_policy` using the server-only
 * service-role client so anonymous registration checks can evaluate policy
 * without weakening `system_settings` RLS.
 */
export const getRegistrationPolicy = cache(async (): Promise<RegistrationPolicySettings> => {
  const defaults = DEFAULT_SYSTEM_SETTINGS.registration_policy;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "registration_policy")
      .maybeSingle();

    if (error) {
      console.error("[settings] Failed to load registration_policy:", error.message);
      return defaults;
    }

    if (!data?.value) {
      return defaults;
    }

    return resolveStoredSetting("registration_policy", data.value);
  } catch (err) {
    console.error(
      "[settings] Unexpected error loading registration_policy:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return defaults;
  }
});
