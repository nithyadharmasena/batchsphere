export type ThemeId =
  | "midnight-aurora"
  | "ocean-depth"
  | "emerald-night"
  | "royal-violet"
  | "arctic-light"
  | "graphite"
  | "sunset-glow";

export const DEFAULT_THEME_ID: ThemeId = "midnight-aurora";

export const THEME_IDS: readonly ThemeId[] = [
  "midnight-aurora",
  "ocean-depth",
  "emerald-night",
  "royal-violet",
  "arctic-light",
  "graphite",
  "sunset-glow",
] as const;

export interface ThemeSwatches {
  background: string;
  surface: string;
  primary: string;
  accent: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  modeHint: "dark" | "light";
  swatches: ThemeSwatches;
}

export const THEME_CATALOG: readonly ThemeDefinition[] = [
  {
    id: "midnight-aurora",
    name: "Midnight Aurora",
    description: "Deep obsidian canvas with luminous violet and cyan aurora accents.",
    modeHint: "dark",
    swatches: {
      background: "#090d1a",
      surface: "#12182b",
      primary: "#8b5cf6",
      accent: "#06b6d4",
    },
  },
  {
    id: "ocean-depth",
    name: "Ocean Depth",
    description: "Abyssal navy backdrop with crisp cerulean and seafoam highlights.",
    modeHint: "dark",
    swatches: {
      background: "#06131f",
      surface: "#0d2235",
      primary: "#0ea5e9",
      accent: "#2dd4bf",
    },
  },
  {
    id: "emerald-night",
    name: "Emerald Night",
    description: "Rich forest-slate surfaces paired with vibrant emerald and mint.",
    modeHint: "dark",
    swatches: {
      background: "#061512",
      surface: "#0c2520",
      primary: "#10b981",
      accent: "#34d399",
    },
  },
  {
    id: "royal-violet",
    name: "Royal Violet",
    description: "Velvet plum darkness accented by amethyst and magenta glow.",
    modeHint: "dark",
    swatches: {
      background: "#10091d",
      surface: "#1c1230",
      primary: "#a855f7",
      accent: "#ec4899",
    },
  },
  {
    id: "arctic-light",
    name: "Arctic Light",
    description: "Clean glacial daylight surface with crisp cobalt and teal contrast.",
    modeHint: "light",
    swatches: {
      background: "#f8fafc",
      surface: "#ffffff",
      primary: "#2563eb",
      accent: "#0891b2",
    },
  },
  {
    id: "graphite",
    name: "Graphite",
    description: "Minimalist monochrome charcoal with high-contrast silver steel.",
    modeHint: "dark",
    swatches: {
      background: "#111214",
      surface: "#1c1e22",
      primary: "#a1a1aa",
      accent: "#e4e4e7",
    },
  },
  {
    id: "sunset-glow",
    name: "Sunset Glow",
    description: "Warm twilight dusk with amber-orange and rose-coral accents.",
    modeHint: "dark",
    swatches: {
      background: "#180d12",
      surface: "#29161f",
      primary: "#f97316",
      accent: "#f43f5e",
    },
  },
] as const;

const THEME_ID_SET = new Set<string>(THEME_IDS);
const THEME_BY_ID = new Map<ThemeId, ThemeDefinition>(
  THEME_CATALOG.map((theme) => [theme.id, theme])
);

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_ID_SET.has(value);
}

export function getThemeDefinition(id: string | null | undefined): ThemeDefinition {
  if (isValidThemeId(id)) {
    return THEME_BY_ID.get(id) ?? THEME_CATALOG[0];
  }
  return THEME_BY_ID.get(DEFAULT_THEME_ID) ?? THEME_CATALOG[0];
}
