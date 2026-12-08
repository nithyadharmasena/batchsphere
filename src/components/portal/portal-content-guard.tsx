"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const INTERACTIVE_OR_EDITABLE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "option",
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[data-allow-copy="true"]',
  "a[href]",
].join(", ");

/**
 * Checks whether an event originated inside a form field, editable region,
 * explicit `[data-allow-copy="true"]` container, or anchor link so copy/context
 * deterrence never interferes with normal form input or accessible interaction.
 */
export function isInteractiveOrEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;

  const maybeNode = target as {
    nodeType?: number;
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => Element | null;
    parentElement?: {
      isContentEditable?: boolean;
      closest?: (selector: string) => Element | null;
    } | null;
  };

  if (maybeNode.isContentEditable === true || maybeNode.parentElement?.isContentEditable === true) {
    return true;
  }

  const tag = typeof maybeNode.tagName === "string" ? maybeNode.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select" || tag === "option") {
    return true;
  }

  if (typeof maybeNode.closest === "function") {
    return Boolean(maybeNode.closest(INTERACTIVE_OR_EDITABLE_SELECTOR));
  }

  if (maybeNode.parentElement && typeof maybeNode.parentElement.closest === "function") {
    return Boolean(maybeNode.parentElement.closest(INTERACTIVE_OR_EDITABLE_SELECTOR));
  }

  return false;
}

export interface PortalContentGuardProps {
  enabled: boolean;
  children: React.ReactNode;
  className?: string;
}

/**
 * Accessible content copy deterrence wrapper for read-only student portal views.
 * - When `enabled === false`, renders `{children}` untouched.
 * - When `enabled === true`, scopes `onContextMenu`, `onCopy`, `onCut`, and
 *   `onDragStart` deterrence strictly to non-editable portal content while leaving
 *   keyboard navigation (`Tab`, `Enter`, `Escape`, screen readers), links, and
 *   form controls completely unobstructed.
 */
export function PortalContentGuard({
  enabled,
  children,
  className,
}: PortalContentGuardProps) {
  const handleProtectedEvent = React.useCallback(
    (event: React.SyntheticEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if (isInteractiveOrEditableTarget(event.target)) {
        return;
      }
      event.preventDefault();
    },
    [enabled]
  );

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <div
      data-protected-content="true"
      className={cn("min-w-0 select-none", className)}
      onContextMenu={handleProtectedEvent}
      onCopy={handleProtectedEvent}
      onCut={handleProtectedEvent}
      onDragStart={handleProtectedEvent}
    >
      {children}
    </div>
  );
}
