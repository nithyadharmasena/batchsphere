import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/supabase";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

const PUBLIC_PATHS = new Set(["/login", "/register", "/auth/callback", "/api/health", "/api/auth/register"]);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getAllowedOrigins(request: NextRequest): Set<string> {
  const allowed = new Set<string>([request.nextUrl.origin]);

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    request.nextUrl.protocol.replace(/:$/, "");
  if (forwardedHost && (forwardedProto === "http" || forwardedProto === "https")) {
    allowed.add(`${forwardedProto}://${forwardedHost}`);
  }

  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      allowed.add(new URL(configuredSiteUrl).origin);
    } catch {
      // Ignore malformed NEXT_PUBLIC_SITE_URL
    }
  }

  return allowed;
}

function isCrossSiteMutation(request: NextRequest): boolean {
  if (!MUTATING_METHODS.has(request.method)) {
    return false;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return true;
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) {
    return false;
  }

  try {
    const parsedOrigin = new URL(originHeader).origin;
    return !getAllowedOrigins(request).has(parsedOrigin);
  } catch {
    // Reject malformed or "null" origins on state-changing API requests.
    return true;
  }
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname === "/api" || pathname.startsWith("/api/");

  if (isApiRoute && isCrossSiteMutation(request)) {
    return NextResponse.json(
      { error: "Cross-site requests are not allowed." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  let supabaseResponse = NextResponse.next({ request });

  const { url, publishableKey } = getSupabasePublicConfig();

  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith("/_next");

  if (!user && !isPublic && pathname !== "/") {
    if (isApiRoute) {
      const unauthorizedRes = NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        unauthorizedRes.cookies.set(cookie);
      });
      return unauthorizedRes;
    }

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && (pathname === "/login" || pathname === "/register")) {
    const portalUrl = request.nextUrl.clone();
    portalUrl.pathname = "/portal";
    return NextResponse.redirect(portalUrl);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
