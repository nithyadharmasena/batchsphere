"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import {
  DEFAULT_THEME_ID,
  THEME_IDS,
  isValidThemeId,
  type ThemeId,
} from "@/lib/themes/catalog";

const PALETTE_STORAGE_KEY = "batchsphere-theme-palette";

export type ThemeMode = "admin" | "portal";

export interface ThemePaletteContextValue {
  palette: ThemeId;
  setPalette: (themeId: ThemeId, explicitMode?: ThemeMode) => void;
  availableThemes: ThemeId[];
  adminThemes: ThemeId[];
  studentThemes: ThemeId[];
  defaultPalette: ThemeId;
  mode: ThemeMode;
}

const ThemePaletteContext = React.createContext<ThemePaletteContextValue | null>(null);

function normalizeThemeList(themes: readonly ThemeId[] | undefined, fallback: ThemeId[]): ThemeId[] {
  if (!themes) return fallback;
  const deduped: ThemeId[] = [];
  for (const id of themes) {
    if (isValidThemeId(id) && !deduped.includes(id)) {
      deduped.push(id);
    }
  }
  return deduped;
}

function clampPalette(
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

export interface ThemeProviderProps
  extends React.ComponentProps<typeof NextThemesProvider> {
  defaultThemePalette?: ThemeId;
  enabledThemes?: ThemeId[];
  studentEnabledThemes?: ThemeId[];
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

  const [palette, setPaletteState] = React.useState<ThemeId>(() =>
    clampPalette(safeDefaultPalette, activeAllowedThemes, safeDefaultPalette)
  );

  React.useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    } catch {
      stored = null;
    }

    const nextPalette = clampPalette(stored, activeAllowedThemes, safeDefaultPalette);
    setPaletteState(nextPalette);
    document.documentElement.dataset.theme = nextPalette;
  }, [activeAllowedThemes, safeDefaultPalette]);

  const setPalette = React.useCallback(
    (nextTheme: ThemeId, explicitMode?: ThemeMode) => {
      if (!isValidThemeId(nextTheme)) return;
      const targetMode = explicitMode ?? routeMode;
      const targetAllowed =
        targetMode === "admin"
          ? adminThemes
          : studentThemes.length > 0
            ? studentThemes
            : [safeDefaultPalette];
      const allowed = targetAllowed.includes(nextTheme)
        ? nextTheme
        : clampPalette(nextTheme, targetAllowed, safeDefaultPalette);

      setPaletteState(allowed);
      if (typeof document !== "undefined") {
        document.documentElement.dataset.theme = allowed;
      }
      try {
        window.localStorage.setItem(PALETTE_STORAGE_KEY, allowed);
      } catch {
        // Ignore storage errors in restricted browsing contexts.
      }
    },
    [routeMode, adminThemes, studentThemes, safeDefaultPalette]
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
    [palette, setPalette, activeAllowedThemes, adminThemes, studentThemes, safeDefaultPalette, routeMode]
  );

  return (
    <NextThemesProvider {...props}>
      <ThemePaletteContext.Provider value={contextValue}>
        {children}
      </ThemePaletteContext.Provider>
    </NextThemesProvider>
  );
}

export function useThemePalette(explicitMode?: ThemeMode): {
  palette: ThemeId;
  setPalette: (themeId: ThemeId) => void;
  availableThemes: ThemeId[];
} {
  const ctx = React.useContext(ThemePaletteContext);

  return React.useMemo(() => {
    if (!ctx) {
      return {
        palette: DEFAULT_THEME_ID,
        setPalette: (themeId: ThemeId) => {
          if (typeof document !== "undefined" && isValidThemeId(themeId)) {
            document.documentElement.dataset.theme = themeId;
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
      setPalette: (themeId: ThemeId) => ctx.setPalette(themeId, explicitMode),
      availableThemes: available,
    };
  }, [ctx, explicitMode]);
}
