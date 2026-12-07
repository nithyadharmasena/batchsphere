import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/supabase";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

const PUBLIC_PATHS = new Set([
  "/login",
  "/register",
  "/admin/login",
  "/auth/callback",
  "/api/health",
  "/api/auth/register",
  "/api/student-auth/login",
  "/api/student-auth/logout"
]);
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const STUDENT_SESSION_COOKIE_NAME = "bs_student_session";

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

function isStudentAccessibleApiPath(pathname: string): boolean {
  return (
    pathname === "/api/search" ||
    pathname.startsWith("/api/portal/") ||
    pathname.startsWith("/api/documents/") ||
    pathname.startsWith("/api/academics/")
  );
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

  const hasStudentSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name === STUDENT_SESSION_COOKIE_NAME && Boolean(cookie.value));

  const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith("/_next");
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const isPortalPath = pathname === "/portal" || pathname.startsWith("/portal/");

  if (!isPublic && pathname !== "/") {
    if (isApiRoute) {
      const apiAuthed =
        Boolean(user) || (hasStudentSessionCookie && isStudentAccessibleApiPath(pathname));
      if (!apiAuthed) {
        const unauthorizedRes = NextResponse.json(
          { error: "Unauthorized" },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
        supabaseResponse.cookies.getAll().forEach((cookie) => {
          unauthorizedRes.cookies.set(cookie);
        });
        return unauthorizedRes;
      }
    } else if (isAdminPath && !user) {
      const adminLoginUrl = request.nextUrl.clone();
      adminLoginUrl.pathname = "/admin/login";
      adminLoginUrl.searchParams.set("redirectTo", pathname);
      return NextResponse.redirect(adminLoginUrl);
    } else if (isPortalPath && !user && !hasStudentSessionCookie) {
      const studentLoginUrl = request.nextUrl.clone();
      studentLoginUrl.pathname = "/";
      studentLoginUrl.searchParams.set("redirectTo", pathname);
      return NextResponse.redirect(studentLoginUrl);
    } else if (!isAdminPath && !isPortalPath && !user && !hasStudentSessionCookie) {
      const homeLoginUrl = request.nextUrl.clone();
      homeLoginUrl.pathname = "/";
      homeLoginUrl.searchParams.set("redirectTo", pathname);
      return NextResponse.redirect(homeLoginUrl);
    }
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
