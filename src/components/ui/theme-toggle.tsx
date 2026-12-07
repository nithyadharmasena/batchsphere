"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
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
  resolveNextTheme?: (resolvedTheme: string | undefined) => "light" | "dark";
}

export function ThemeToggle({ className, resolveNextTheme }: ThemeToggleProps) {
  const { resolvedTheme, setTheme } = useTheme();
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

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={handleToggle}
      title={ariaLabel}
      aria-label={ariaLabel}
      className={cn(
        "relative overflow-hidden hover:bg-accent/70 aurora-ring",
        className
      )}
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
  );
}
