"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SuccessFeedbackPayload {
  title: string;
  description?: string;
  durationMs?: number;
}

interface InternalSuccessFeedbackEvent extends SuccessFeedbackPayload {
  id: number;
}

const DEFAULT_DURATION_MS = 2200;
const DEDUP_WINDOW_MS = 600;
const SUCCESS_FEEDBACK_EVENT = "batchsphere:success-feedback";

const subscribers = new Set<(payload: InternalSuccessFeedbackEvent) => void>();
let lastTriggeredKey = "";
let lastTriggeredAt = 0;
let sequenceCounter = 0;

/**
 * Triggers the global Midnight Aurora success feedback overlay from any client component
 * after a confirmed server mutation. Deduplicates identical payloads within 600ms.
 */
export function triggerSuccessFeedback(payload: SuccessFeedbackPayload): void {
  if (typeof window === "undefined") return;

  const title = payload.title.trim();
  if (!title) return;

  const description = payload.description?.trim() || undefined;
  const dedupKey = `${title}::${description ?? ""}`;
  const now = Date.now();

  if (dedupKey === lastTriggeredKey && now - lastTriggeredAt < DEDUP_WINDOW_MS) {
    return;
  }

  lastTriggeredKey = dedupKey;
  lastTriggeredAt = now;
  sequenceCounter += 1;

  const eventPayload: InternalSuccessFeedbackEvent = {
    id: sequenceCounter,
    title,
    description,
    durationMs: payload.durationMs,
  };

  if (subscribers.size > 0) {
    subscribers.forEach((listener) => listener(eventPayload));
    return;
  }

  window.dispatchEvent(
    new CustomEvent<InternalSuccessFeedbackEvent>(SUCCESS_FEEDBACK_EVENT, {
      detail: eventPayload,
    })
  );
}

export function SuccessFeedbackProvider() {
  const [activeFeedback, setActiveFeedback] =
    React.useState<InternalSuccessFeedbackEvent | null>(null);
  const [isLeaving, setIsLeaving] = React.useState(false);

  const dismiss = React.useCallback(() => {
    setIsLeaving(true);
  }, []);

  React.useEffect(() => {
    const handlePayload = (payload: InternalSuccessFeedbackEvent) => {
      setIsLeaving(false);
      setActiveFeedback(payload);
    };

    subscribers.add(handlePayload);

    const handleCustomEvent = (event: Event) => {
      const custom = event as CustomEvent<InternalSuccessFeedbackEvent>;
      if (custom.detail?.title) {
        handlePayload(custom.detail);
      }
    };

    window.addEventListener(SUCCESS_FEEDBACK_EVENT, handleCustomEvent);
    return () => {
      subscribers.delete(handlePayload);
      window.removeEventListener(SUCCESS_FEEDBACK_EVENT, handleCustomEvent);
    };
  }, []);

  React.useEffect(() => {
    if (!activeFeedback) return;

    const duration = Math.max(800, activeFeedback.durationMs ?? DEFAULT_DURATION_MS);
    const hideTimer = window.setTimeout(() => {
      setIsLeaving(true);
    }, duration);

    return () => {
      window.clearTimeout(hideTimer);
    };
  }, [activeFeedback]);

  React.useEffect(() => {
    if (!activeFeedback || !isLeaving) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const cleanupTimer = window.setTimeout(
      () => {
        setActiveFeedback(null);
        setIsLeaving(false);
      },
      prefersReducedMotion ? 0 : 180
    );

    return () => {
      window.clearTimeout(cleanupTimer);
    };
  }, [activeFeedback, isLeaving]);

  React.useEffect(() => {
    if (!activeFeedback) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeFeedback, dismiss]);

  if (!activeFeedback) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      />
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      onClick={dismiss}
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center bg-background/25 p-4 backdrop-blur-[2px] transition-opacity duration-200",
        isLeaving ? "opacity-0" : "opacity-100"
      )}
    >
      <div
        key={activeFeedback.id}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "glass-elevated aurora-feedback-enter relative w-full max-w-sm overflow-hidden rounded-2xl border border-aurora-cyan/30 px-6 py-7 text-center shadow-elevated transition-all duration-200",
          isLeaving ? "scale-95 opacity-0" : "scale-100 opacity-100"
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aurora-cyan/70 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 h-28 w-28 -translate-x-1/2 rounded-full bg-aurora-cyan/15 blur-2xl"
        />

        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss success notification"
          className="aurora-ring absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/25 blur-md"
          />
          <svg
            viewBox="0 0 64 64"
            fill="none"
            className="relative h-16 w-16"
            aria-hidden="true"
          >
            <circle
              cx="32"
              cy="32"
              r="28"
              stroke="hsl(var(--aurora-cyan) / 0.25)"
              strokeWidth="3"
            />
            <circle
              cx="32"
              cy="32"
              r="28"
              stroke="url(#aurora-success-grad)"
              strokeWidth="3"
              strokeLinecap="round"
              className="aurora-checkmark-circle"
              style={{
                strokeDasharray: 176,
                transform: "rotate(-90deg)",
                transformOrigin: "32px 32px",
              }}
            />
            <path
              d="M20 33.5L28.5 41.5L44.5 23.5"
              stroke="url(#aurora-success-grad)"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="aurora-checkmark-check"
              style={{ strokeDasharray: 48 }}
            />
            <defs>
              <linearGradient
                id="aurora-success-grad"
                x1="8"
                y1="8"
                x2="56"
                y2="56"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="hsl(var(--aurora-violet))" />
                <stop offset="0.5" stopColor="hsl(var(--aurora-blue))" />
                <stop offset="1" stopColor="hsl(var(--aurora-cyan))" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {activeFeedback.title}
        </h2>
        {activeFeedback.description && (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {activeFeedback.description}
          </p>
        )}
      </div>
    </div>
  );
}
