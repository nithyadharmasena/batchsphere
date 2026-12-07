const SAFE_FALLBACK_PATH = "/portal";
const DUMMY_ORIGIN = "https://batchsphere.invalid";

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function resolveSafeOrigin(
  requestUrl: string,
  configuredSiteUrl?: string | null,
  logPrefix = "[auth]"
): string {
  const configured = configuredSiteUrl?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      const isHttps = parsed.protocol === "https:";
      const isLocalHttp =
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
      if ((isHttps || isLocalHttp) && !parsed.username && !parsed.password) {
        return parsed.origin;
      }
      console.warn(
        `${logPrefix} Ignoring invalid NEXT_PUBLIC_SITE_URL protocol/credentials.`
      );
    } catch {
      console.warn(
        `${logPrefix} Invalid NEXT_PUBLIC_SITE_URL format, falling back to request origin.`
      );
    }
  }
  return new URL(requestUrl).origin;
}

export function resolveSafeRedirectPath(
  rawNext: string | null | undefined,
  fallback = SAFE_FALLBACK_PATH
): string {
  if (!rawNext) return fallback;
  if (rawNext !== rawNext.trim()) return fallback;
  if (/[\x00-\x1f\x7f]/.test(rawNext)) return fallback;
  if (!rawNext.startsWith("/") || rawNext.startsWith("//") || rawNext.includes("\\")) {
    return fallback;
  }
  if (/^\/(%2f|%5c|\\|\/)/i.test(rawNext)) {
    return fallback;
  }

  try {
    const parsed = new URL(rawNext, DUMMY_ORIGIN);
    if (
      parsed.origin !== DUMMY_ORIGIN ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//") ||
      parsed.pathname.includes("\\")
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
