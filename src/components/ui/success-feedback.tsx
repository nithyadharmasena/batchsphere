"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type FeedbackVariant = "success" | "error";

export interface SuccessFeedbackPayload {
  title: string;
  description?: string;
  durationMs?: number;
}

export interface FailureFeedbackPayload {
  title: string;
  description?: string;
  durationMs?: number;
}

export interface GlobalFeedbackPayload {
  variant: "success" | "error" | "failure";
  title: string;
  description?: string;
  durationMs?: number;
}

interface InternalGlobalFeedbackEvent {
  id: number;
  variant: FeedbackVariant;
  title: string;
  description?: string;
  durationMs?: number;
}

const DEFAULT_SUCCESS_DURATION_MS = 2200;
const DEFAULT_ERROR_DURATION_MS = 3200;
const DEDUP_WINDOW_MS = 600;
const SUCCESS_FEEDBACK_EVENT = "batchsphere:success-feedback";

const subscribers = new Set<(payload: InternalGlobalFeedbackEvent) => void>();
let lastTriggeredKey = "";
let lastTriggeredAt = 0;
let sequenceCounter = 0;

function normalizeVariant(variant?: "success" | "error" | "failure"): FeedbackVariant {
  return variant === "error" || variant === "failure" ? "error" : "success";
}

/**
 * Triggers the unified centered Midnight Aurora feedback overlay ("success" or "error")
 * from any client component. Deduplicates identical variant + title + description within 600ms.
 */
export function triggerGlobalFeedback(payload: GlobalFeedbackPayload): void {
  if (typeof window === "undefined") return;

  const title = payload.title.trim();
  if (!title) return;

  const variant = normalizeVariant(payload.variant);
  const description = payload.description?.trim() || undefined;
  const dedupKey = `${variant}::${title}::${description ?? ""}`;
  const now = Date.now();

  if (dedupKey === lastTriggeredKey && now - lastTriggeredAt < DEDUP_WINDOW_MS) {
    return;
  }

  lastTriggeredKey = dedupKey;
  lastTriggeredAt = now;
  sequenceCounter += 1;

  const eventPayload: InternalGlobalFeedbackEvent = {
    id: sequenceCounter,
    variant,
    title,
    description,
    durationMs: payload.durationMs,
  };

  if (subscribers.size > 0) {
    subscribers.forEach((listener) => listener(eventPayload));
    return;
  }

  window.dispatchEvent(
    new CustomEvent<InternalGlobalFeedbackEvent>(SUCCESS_FEEDBACK_EVENT, {
      detail: eventPayload,
    })
  );
}

/**
 * Triggers the global Midnight Aurora success feedback overlay from any client component
 * after a confirmed server mutation. Deduplicates identical payloads within 600ms.
 */
export function triggerSuccessFeedback(payload: SuccessFeedbackPayload): void {
  triggerGlobalFeedback({
    variant: "success",
    title: payload.title,
    description: payload.description,
    durationMs: payload.durationMs,
  });
}

/**
 * Triggers the global Midnight Aurora error/failure feedback overlay from any client component
 * when an action or request fails. Deduplicates identical payloads within 600ms.
 */
export function triggerFailureFeedback(payload: FailureFeedbackPayload): void {
  triggerGlobalFeedback({
    variant: "error",
    title: payload.title,
    description: payload.description,
    durationMs: payload.durationMs,
  });
}

export function SuccessFeedbackProvider() {
  const [activeFeedback, setActiveFeedback] =
    React.useState<InternalGlobalFeedbackEvent | null>(null);
  const [isLeaving, setIsLeaving] = React.useState(false);

  const dismiss = React.useCallback(() => {
    setIsLeaving(true);
  }, []);

  React.useEffect(() => {
    const handlePayload = (payload: InternalGlobalFeedbackEvent) => {
      setIsLeaving(false);
      setActiveFeedback({
        ...payload,
        variant: normalizeVariant(payload.variant),
      });
    };

    subscribers.add(handlePayload);

    const handleCustomEvent = (event: Event) => {
      const custom = event as CustomEvent<InternalGlobalFeedbackEvent>;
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

    const defaultDuration =
      activeFeedback.variant === "error"
        ? DEFAULT_ERROR_DURATION_MS
        : DEFAULT_SUCCESS_DURATION_MS;
    const duration = Math.max(800, activeFeedback.durationMs ?? defaultDuration);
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

  const isError = activeFeedback.variant === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      data-feedback-variant={activeFeedback.variant}
      onClick={dismiss}
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center bg-background/25 p-4 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none",
        isLeaving ? "opacity-0" : "opacity-100"
      )}
    >
      <div
        key={activeFeedback.id}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "glass-elevated aurora-feedback-enter relative w-full max-w-sm overflow-hidden rounded-2xl border px-6 py-7 text-center shadow-elevated transition-all duration-200 motion-reduce:animate-none motion-reduce:transition-none",
          isError
            ? "border-rose-500/40 ring-1 ring-destructive/25"
            : "border-aurora-cyan/30",
          isLeaving ? "scale-95 opacity-0" : "scale-100 opacity-100"
        )}
      >
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent",
            isError ? "via-rose-500/80" : "via-aurora-cyan/70"
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -top-12 left-1/2 h-28 w-28 -translate-x-1/2 rounded-full blur-2xl",
            isError ? "bg-rose-500/20" : "bg-aurora-cyan/15"
          )}
        />

        <button
          type="button"
          onClick={dismiss}
          aria-label={
            isError
              ? "Dismiss error notification"
              : "Dismiss success notification"
          }
          className="aurora-ring absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground motion-reduce:transition-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center">
          <div
            aria-hidden="true"
            className={cn(
              "absolute inset-0 rounded-full blur-md",
              isError
                ? "bg-gradient-to-br from-rose-500/25 via-destructive/20 to-amber-500/20"
                : "bg-gradient-to-br from-aurora-violet/20 via-aurora-blue/15 to-aurora-cyan/25"
            )}
          />
          {isError ? (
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
                stroke="hsl(var(--destructive) / 0.24)"
                strokeWidth="3"
              />
              <circle
                cx="32"
                cy="32"
                r="28"
                stroke="url(#aurora-error-grad)"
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
                d="M23 23L41 41"
                stroke="url(#aurora-error-grad)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="aurora-checkmark-check"
                style={{ strokeDasharray: 48 }}
              />
              <path
                d="M41 23L23 41"
                stroke="url(#aurora-error-grad)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="aurora-checkmark-check"
                style={{ strokeDasharray: 48, animationDelay: "430ms" }}
              />
              <defs>
                <linearGradient
                  id="aurora-error-grad"
                  x1="8"
                  y1="8"
                  x2="56"
                  y2="56"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#fb7185" />
                  <stop offset="0.55" stopColor="hsl(var(--destructive))" />
                  <stop offset="1" stopColor="#f97316" />
                </linearGradient>
              </defs>
            </svg>
          ) : (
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
          )}
        </div>

        <h2 className="break-words text-base font-semibold leading-snug tracking-tight text-foreground">
          {activeFeedback.title}
        </h2>
        {activeFeedback.description && (
          <p className="mt-1.5 break-words text-sm leading-relaxed text-muted-foreground">
            {activeFeedback.description}
          </p>
        )}
      </div>
    </div>
  );
}
