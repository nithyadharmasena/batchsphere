"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import {
  DEFAULT_THEME_ID,
  THEME_IDS,
  getThemeDefinition,
  isValidThemeId,
  type ThemeId,
} from "@/lib/themes/catalog";

export const PALETTE_STORAGE_KEY = "batchsphere-theme-palette";
export const USER_OVERRIDE_KEY = "batchsphere-theme-user-selected";
export const LAST_ADMIN_DEFAULT_KEY = "batchsphere-theme-admin-default";

export type ThemeMode = "admin" | "portal";

export interface SetPaletteOptions {
  userOverride?: boolean;
}

export interface ThemePaletteContextValue {
  palette: ThemeId;
  setPalette: (
    themeId: ThemeId,
    explicitMode?: ThemeMode,
    options?: SetPaletteOptions
  ) => void;
  availableThemes: ThemeId[];
  adminThemes: ThemeId[];
  studentThemes: ThemeId[];
  defaultPalette: ThemeId;
  mode: ThemeMode;
}

const ThemePaletteContext = React.createContext<ThemePaletteContextValue | null>(null);

function normalizeThemeList(
  themes: readonly ThemeId[] | undefined,
  fallback: ThemeId[]
): ThemeId[] {
  if (!themes) return fallback;
  const deduped: ThemeId[] = [];
  for (const id of themes) {
    if (isValidThemeId(id) && !deduped.includes(id)) {
      deduped.push(id);
    }
  }
  return deduped;
}

export function clampPalette(
  candidate: string | null | undefined,
  allowed: ThemeId[],
  fallback: ThemeId
): ThemeId {
  if (isValidThemeId(candidate) && allowed.includes(candidate)) {
    return candidate;
  }
  if (allowed.includes(fallback)) {
    return fallback;
  }
  return allowed[0] ?? fallback;
}

export interface ResolveActivePaletteInput {
  storedPalette: string | null | undefined;
  userSelectedFlag: string | null | undefined;
  lastAdminDefault: string | null | undefined;
  safeDefaultPalette: ThemeId;
  activeAllowedThemes: ThemeId[];
}

export interface ResolveActivePaletteResult {
  palette: ThemeId;
  preserveUserOverride: boolean;
}

/**
 * Resolves the active theme palette across admin default rotations and user overrides:
 * - Adopts `safeDefaultPalette` whenever the admin rotates the platform default
 *   (`lastAdminDefault !== safeDefaultPalette`), when the user never explicitly selected
 *   a custom palette (`userSelectedFlag !== "1"`), or when `activeAllowedThemes` locks
 *   the user to a single palette.
 * - Preserves an explicit user choice only during the same admin-default epoch AND while
 *   that palette remains in `activeAllowedThemes`.
 */
export function resolveActiveThemePalette({
  storedPalette,
  userSelectedFlag,
  lastAdminDefault,
  safeDefaultPalette,
  activeAllowedThemes,
}: ResolveActivePaletteInput): ResolveActivePaletteResult {
  const adminDefaultChanged = lastAdminDefault !== safeDefaultPalette;
  const hasExplicitOverride = userSelectedFlag === "1" && !adminDefaultChanged;
  const singleLockedTheme = activeAllowedThemes.length <= 1;

  if (!hasExplicitOverride || singleLockedTheme) {
    return {
      palette: clampPalette(safeDefaultPalette, activeAllowedThemes, safeDefaultPalette),
      preserveUserOverride: false,
    };
  }

  if (isValidThemeId(storedPalette) && activeAllowedThemes.includes(storedPalette)) {
    return {
      palette: storedPalette,
      preserveUserOverride: true,
    };
  }

  return {
    palette: clampPalette(safeDefaultPalette, activeAllowedThemes, safeDefaultPalette),
    preserveUserOverride: false,
  };
}

export interface ThemeProviderProps
  extends React.ComponentProps<typeof NextThemesProvider> {
  defaultThemePalette?: ThemeId;
  enabledThemes?: ThemeId[];
  studentEnabledThemes?: ThemeId[];
}

interface ThemePaletteControllerProps {
  children: React.ReactNode;
  routeMode: ThemeMode;
  safeDefaultPalette: ThemeId;
  adminThemes: ThemeId[];
  studentThemes: ThemeId[];
  activeAllowedThemes: ThemeId[];
}

function ThemePaletteController({
  children,
  routeMode,
  safeDefaultPalette,
  adminThemes,
  studentThemes,
  activeAllowedThemes,
}: ThemePaletteControllerProps) {
  const { setTheme } = useTheme();

  const [palette, setPaletteState] = React.useState<ThemeId>(() =>
    clampPalette(safeDefaultPalette, activeAllowedThemes, safeDefaultPalette)
  );

  const syncDomAndColorMode = React.useCallback(
    (resolvedPalette: ThemeId) => {
      const modeHint = getThemeDefinition(resolvedPalette).modeHint;
      if (typeof document !== "undefined") {
        document.documentElement.dataset.theme = resolvedPalette;
        document.documentElement.classList.remove("light", "dark");
        document.documentElement.classList.add(modeHint);
        document.documentElement.style.colorScheme = modeHint;
      }
      setTheme(modeHint);
    },
    [setTheme]
  );

  React.useEffect(() => {
    let storedPalette: string | null = null;
    let userSelectedFlag: string | null = null;
    let lastAdminDefault: string | null = null;

    try {
      storedPalette = window.localStorage.getItem(PALETTE_STORAGE_KEY);
      userSelectedFlag = window.localStorage.getItem(USER_OVERRIDE_KEY);
      lastAdminDefault = window.localStorage.getItem(LAST_ADMIN_DEFAULT_KEY);
    } catch {
      storedPalette = null;
      userSelectedFlag = null;
      lastAdminDefault = null;
    }

    const { palette: nextPalette, preserveUserOverride } = resolveActiveThemePalette({
      storedPalette,
      userSelectedFlag,
      lastAdminDefault,
      safeDefaultPalette,
      activeAllowedThemes,
    });

    setPaletteState(nextPalette);
    syncDomAndColorMode(nextPalette);

    try {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, nextPalette);
      window.localStorage.setItem(LAST_ADMIN_DEFAULT_KEY, safeDefaultPalette);
      if (preserveUserOverride) {
        window.localStorage.setItem(USER_OVERRIDE_KEY, "1");
      } else {
        window.localStorage.removeItem(USER_OVERRIDE_KEY);
      }
    } catch {
      // Ignore storage errors in restricted browsing contexts.
    }
  }, [activeAllowedThemes, safeDefaultPalette, syncDomAndColorMode]);

  const setPalette = React.useCallback(
    (nextTheme: ThemeId, explicitMode?: ThemeMode, options?: SetPaletteOptions) => {
      if (!isValidThemeId(nextTheme)) return;
      const targetMode = explicitMode ?? routeMode;
      const isUserOverride = options?.userOverride ?? true;
      const targetAllowed =
        targetMode === "admin"
          ? adminThemes
          : studentThemes.length > 0
            ? studentThemes
            : [safeDefaultPalette];
      const allowed = !isUserOverride
        ? nextTheme
        : targetAllowed.includes(nextTheme)
          ? nextTheme
          : clampPalette(nextTheme, targetAllowed, safeDefaultPalette);

      setPaletteState(allowed);
      syncDomAndColorMode(allowed);

      try {
        window.localStorage.setItem(PALETTE_STORAGE_KEY, allowed);
        if (isUserOverride) {
          window.localStorage.setItem(USER_OVERRIDE_KEY, "1");
          window.localStorage.setItem(LAST_ADMIN_DEFAULT_KEY, safeDefaultPalette);
        } else {
          window.localStorage.removeItem(USER_OVERRIDE_KEY);
          window.localStorage.setItem(LAST_ADMIN_DEFAULT_KEY, allowed);
        }
      } catch {
        // Ignore storage errors in restricted browsing contexts.
      }
    },
    [routeMode, adminThemes, studentThemes, safeDefaultPalette, syncDomAndColorMode]
  );

  const contextValue = React.useMemo<ThemePaletteContextValue>(
    () => ({
      palette,
      setPalette,
      availableThemes: activeAllowedThemes,
      adminThemes,
      studentThemes,
      defaultPalette: safeDefaultPalette,
      mode: routeMode,
    }),
    [
      palette,
      setPalette,
      activeAllowedThemes,
      adminThemes,
      studentThemes,
      safeDefaultPalette,
      routeMode,
    ]
  );

  return (
    <ThemePaletteContext.Provider value={contextValue}>
      {children}
    </ThemePaletteContext.Provider>
  );
}

export function ThemeProvider({
  children,
  defaultThemePalette = DEFAULT_THEME_ID,
  enabledThemes,
  studentEnabledThemes,
  ...props
}: ThemeProviderProps) {
  const pathname = usePathname();
  const routeMode: ThemeMode = pathname?.startsWith("/admin") ? "admin" : "portal";

  const safeDefaultPalette: ThemeId = isValidThemeId(defaultThemePalette)
    ? defaultThemePalette
    : DEFAULT_THEME_ID;

  const adminThemes = React.useMemo(() => {
    const normalized = normalizeThemeList(enabledThemes, [...THEME_IDS]);
    return normalized.length > 0 ? normalized : [safeDefaultPalette];
  }, [enabledThemes, safeDefaultPalette]);

  const studentThemes = React.useMemo(() => {
    const normalized = normalizeThemeList(studentEnabledThemes, [...THEME_IDS]);
    return normalized;
  }, [studentEnabledThemes]);

  const activeAllowedThemes = React.useMemo(() => {
    if (routeMode === "admin") return adminThemes;
    return studentThemes.length > 0 ? studentThemes : [safeDefaultPalette];
  }, [routeMode, adminThemes, studentThemes, safeDefaultPalette]);

  const defaultModeHint = getThemeDefinition(safeDefaultPalette).modeHint;

  return (
    <NextThemesProvider
      {...props}
      defaultTheme={
        props.defaultTheme && props.defaultTheme !== "system"
          ? props.defaultTheme
          : defaultModeHint
      }
    >
      <ThemePaletteController
        routeMode={routeMode}
        safeDefaultPalette={safeDefaultPalette}
        adminThemes={adminThemes}
        studentThemes={studentThemes}
        activeAllowedThemes={activeAllowedThemes}
      >
        {children}
      </ThemePaletteController>
    </NextThemesProvider>
  );
}

export function useThemePalette(explicitMode?: ThemeMode): {
  palette: ThemeId;
  setPalette: (themeId: ThemeId, options?: SetPaletteOptions) => void;
  availableThemes: ThemeId[];
} {
  const ctx = React.useContext(ThemePaletteContext);

  return React.useMemo(() => {
    if (!ctx) {
      return {
        palette: DEFAULT_THEME_ID,
        setPalette: (themeId: ThemeId) => {
          if (typeof document !== "undefined" && isValidThemeId(themeId)) {
            const modeHint = getThemeDefinition(themeId).modeHint;
            document.documentElement.dataset.theme = themeId;
            document.documentElement.classList.remove("light", "dark");
            document.documentElement.classList.add(modeHint);
            document.documentElement.style.colorScheme = modeHint;
          }
        },
        availableThemes: [...THEME_IDS],
      };
    }

    const effectiveMode = explicitMode ?? ctx.mode;
    const available =
      effectiveMode === "admin"
        ? ctx.adminThemes
        : ctx.studentThemes.length > 0
          ? ctx.studentThemes
          : [ctx.defaultPalette];

    return {
      palette: clampPalette(ctx.palette, available, ctx.defaultPalette),
      setPalette: (themeId: ThemeId, options?: SetPaletteOptions) =>
        ctx.setPalette(themeId, explicitMode, options),
      availableThemes: available,
    };
  }, [ctx, explicitMode]);
}
