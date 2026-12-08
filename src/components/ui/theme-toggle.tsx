"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { useTheme } from "next-themes";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, Moon, Palette, Sun } from "lucide-react";
import { useThemePalette, type ThemeMode } from "@/components/theme-provider";
import { getThemeDefinition, type ThemeId } from "@/lib/themes/catalog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

export interface ThemeToggleProps {
  className?: string;
  mode?: ThemeMode;
  resolveNextTheme?: (resolvedTheme: string | undefined) => "light" | "dark";
}

export function ThemeToggle({ className, mode, resolveNextTheme }: ThemeToggleProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const { palette, setPalette, availableThemes } = useThemePalette(mode);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === "dark";
  const nextTheme = resolveNextTheme
    ? resolveNextTheme(mounted ? resolvedTheme : undefined)
    : isDark
      ? "light"
      : "dark";
  const ariaLabel = mounted
    ? isDark
      ? "Switch to light mode"
      : "Switch to dark mode"
    : "Toggle theme";

  const handleToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const doc = document as DocumentWithViewTransition;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!doc.startViewTransition || prefersReducedMotion) {
      setTheme(nextTheme);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x =
      event.clientX > 0 || event.clientY > 0
        ? event.clientX
        : rect.left + rect.width / 2;
    const y =
      event.clientX > 0 || event.clientY > 0
        ? event.clientY
        : rect.top + rect.height / 2;

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const root = document.documentElement;
    root.style.setProperty("--theme-toggle-x", `${x}px`);
    root.style.setProperty("--theme-toggle-y", `${y}px`);
    root.style.setProperty("--theme-toggle-r", `${endRadius}px`);
    root.dataset.themeTransition = "active";

    const applyThemeDom = () => {
      flushSync(() => {
        setTheme(nextTheme);
      });
      // Ensure class and colorScheme update synchronously before ViewTransition captures the new snapshot.
      root.classList.remove("light", "dark");
      root.classList.add(nextTheme);
      root.style.colorScheme = nextTheme;
    };

    try {
      const transition = doc.startViewTransition(applyThemeDom);
      transition.finished.finally(() => {
        delete root.dataset.themeTransition;
      });
    } catch {
      delete root.dataset.themeTransition;
      setTheme(nextTheme);
    }
  };

  const activeThemeDef = getThemeDefinition(palette);
  const showPalettePicker = mounted && availableThemes.length > 1;

  return (
    <div className={cn("inline-flex items-center gap-1", className)}>
      {showPalettePicker && (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title={`Theme palette: ${activeThemeDef.name}`}
              aria-label={`Select theme palette (current: ${activeThemeDef.name})`}
              className="relative hover:bg-accent/70 aurora-ring"
            >
              <Palette className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className="glass-elevated z-50 w-64 rounded-xl border p-1.5 shadow-elevated animate-in fade-in-0 zoom-in-95"
            >
              <DropdownMenu.Label className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Theme Palette
              </DropdownMenu.Label>
              <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

              <DropdownMenu.RadioGroup
                value={palette}
                onValueChange={(value) =>
                  setPalette(value as ThemeId, { userOverride: true })
                }
              >
                {availableThemes.map((themeId) => {
                  const def = getThemeDefinition(themeId);
                  const selected = palette === themeId;
                  return (
                    <DropdownMenu.RadioItem
                      key={themeId}
                      value={themeId}
                      className={cn(
                        "aurora-ring flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs outline-none transition-colors",
                        selected
                          ? "bg-primary/12 text-foreground"
                          : "text-foreground/85 hover:bg-accent/70 focus:bg-accent/70"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex shrink-0 items-center -space-x-1"
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/25 shadow-sm"
                            style={{ backgroundColor: def.swatches.background }}
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/25 shadow-sm"
                            style={{ backgroundColor: def.swatches.primary }}
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-white/25 shadow-sm"
                            style={{ backgroundColor: def.swatches.accent }}
                          />
                        </span>
                        <span className="truncate font-medium">{def.name}</span>
                      </span>

                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-muted/80 px-1.5 py-0.5 text-[10px] capitalize text-muted-foreground">
                          {def.modeHint}
                        </span>
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        )}
                      </span>
                    </DropdownMenu.RadioItem>
                  );
                })}
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={handleToggle}
        title={ariaLabel}
        aria-label={ariaLabel}
        className="relative overflow-hidden hover:bg-accent/70 aurora-ring"
      >
        <Sun
          aria-hidden="true"
          className="h-4 w-4 rotate-0 scale-100 transition-transform duration-300 dark:-rotate-90 dark:scale-0"
        />
        <Moon
          aria-hidden="true"
          className="absolute h-4 w-4 rotate-90 scale-0 transition-transform duration-300 dark:rotate-0 dark:scale-100"
        />
      </Button>
    </div>
  );
}
