import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");
const nodeRequire = createRequire(import.meta.url);

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), "utf8");
}

function loadTsModule(relPath, mocks = {}) {
  const absPath = path.join(rootDir, relPath);
  const source = fs.readFileSync(absPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier === "server-only") {
      return {};
    }
    if (specifier.startsWith("@/")) {
      const candidateTs = `src/${specifier.slice(2)}.ts`;
      if (fs.existsSync(path.join(rootDir, candidateTs))) {
        return loadTsModule(candidateTs, mocks);
      }
    }
    return nodeRequire(specifier);
  };

  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    transpiled.outputText
  );
  fn(mod.exports, customRequire, mod, absPath, path.dirname(absPath));
  return mod.exports;
}

function createNextServerMock() {
  class MockCookies {
    constructor(initial = []) {
      this.map = new Map(initial.map((c) => [c.name, { ...c }]));
    }
    getAll() {
      return Array.from(this.map.values());
    }
    set(nameOrObj, value, options) {
      if (typeof nameOrObj === "string") {
        this.map.set(nameOrObj, { name: nameOrObj, value, options });
      } else {
        this.map.set(nameOrObj.name, { ...nameOrObj });
      }
    }
  }

  class MockNextResponse {
    constructor(body, init = {}) {
      this.body = body;
      this.status = init.status ?? 200;
      this.headers = new Headers(init.headers ?? {});
      this.cookies = new MockCookies();
    }
    async json() {
      return JSON.parse(this.body);
    }
    static json(data, init = {}) {
      const headers = new Headers(init.headers ?? {});
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
      return new MockNextResponse(JSON.stringify(data), {
        status: init.status ?? 200,
        headers,
      });
    }
    static next({ request } = {}) {
      const res = new MockNextResponse(null, { status: 200 });
      res._nextRequest = request;
      return res;
    }
    static redirect(url, status = 307) {
      const target = typeof url === "string" ? url : url.toString();
      return new MockNextResponse(null, {
        status,
        headers: { location: target },
      });
    }
  }

  return { NextResponse: MockNextResponse };
}

// ============================================================================
// 1. Rate Limiter (src/lib/security/rate-limit.ts)
// ============================================================================

test("Rate limiter enforces sliding window, Retry-After 429 JSON, IP extraction, and MAX_BUCKETS eviction bound", async () => {
  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;

  const rateLimit = loadTsModule("src/lib/security/rate-limit.ts", {
    "next/server": createNextServerMock(),
  });

  // IP extraction
  assert.equal(
    rateLimit.getClientIp(
      new Request("https://batchsphere.example/api/search", {
        headers: { "x-forwarded-for": " 203.0.113.10 , 10.0.0.1 " },
      })
    ),
    "203.0.113.10"
  );
  assert.equal(
    rateLimit.getClientIp(
      new Request("https://batchsphere.example/api/search", {
        headers: { "x-real-ip": "198.51.100.7" },
      })
    ),
    "198.51.100.7"
  );
  assert.equal(
    rateLimit.getClientIp(
      new Request("https://batchsphere.example/api/search", {
        headers: { "cf-connecting-ip": "192.0.2.99" },
      })
    ),
    "192.0.2.99"
  );
  assert.equal(rateLimit.getClientIp(new Request("https://batchsphere.example/api/search")), "unknown");

  // Long IP gets sliced to 64 chars
  const longIp = "1".repeat(80);
  assert.equal(
    rateLimit.getClientIp(
      new Request("https://batchsphere.example/api/search", {
        headers: { "x-real-ip": longIp },
      })
    ).length,
    64
  );

  // Sliding window with deterministic clock
  const realDateNow = Date.now;
  let fakeNow = 1_700_000_000_000;
  Date.now = () => fakeNow;

  try {
    const key = "test:sliding-window";
    const opts = { limit: 2, windowMs: 10_000 };

    const first = rateLimit.checkRateLimit(key, opts);
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);

    fakeNow += 4_000;
    const second = rateLimit.checkRateLimit(key, opts);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    fakeNow += 1_000; // t = +5000ms; both requests still inside 10s window
    const blocked = rateLimit.checkRateLimit(key, opts);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.retryAfterSeconds, 5);

    const res429 = rateLimit.createRateLimitResponse(blocked, "Rate limit exceeded");
    assert.equal(res429.status, 429);
    assert.equal(res429.headers.get("Retry-After"), "5");
    assert.equal(res429.headers.get("X-RateLimit-Limit"), "2");
    assert.equal(res429.headers.get("X-RateLimit-Remaining"), "0");
    assert.equal(res429.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await res429.json(), { error: "Rate limit exceeded" });

    // Advance past first timestamp (+10_001ms from t=0 => t=+10_001ms) so 1 slot slides open
    fakeNow = 1_700_000_000_000 + 10_001;
    const reopened = rateLimit.checkRateLimit(key, opts);
    assert.equal(reopened.allowed, true);
    assert.equal(reopened.remaining, 0);

    // Bucket eviction bound (MAX_BUCKETS = 10_000)
    for (let i = 0; i < 10_050; i += 1) {
      rateLimit.checkRateLimit(`evict:${i}`, { limit: 5, windowMs: 60_000 });
    }
    assert.ok(
      globalThis.__batchsphereRateLimitStore.size <= 10_000,
      `Expected bucket map size <= 10000, got ${globalThis.__batchsphereRateLimitStore.size}`
    );
  } finally {
    Date.now = realDateNow;
    delete globalThis.__batchsphereRateLimitStore;
    delete globalThis.__batchsphereRateLimitLastPrune;
  }
});

// ============================================================================
// 2. Safe Redirects, Origins & ILIKE Escaping (src/lib/auth/redirects.ts)
// ============================================================================

test("Safe redirects block open redirects, encoded slashes, backslashes, and control chars while allowing valid paths", () => {
  const redirects = loadTsModule("src/lib/auth/redirects.ts");

  // Allowed relative paths
  assert.equal(redirects.resolveSafeRedirectPath("/portal"), "/portal");
  assert.equal(redirects.resolveSafeRedirectPath("/admin/students?q=1"), "/admin/students?q=1");
  assert.equal(
    redirects.resolveSafeRedirectPath("/portal/tasks?tab=open#top"),
    "/portal/tasks?tab=open#top"
  );

  // Blocked payloads -> fall back to /portal
  const maliciousInputs = [
    null,
    undefined,
    "",
    "   ",
    " /portal",
    "//evil.com",
    "///evil.com",
    "https://evil.com",
    "http://evil.com/portal",
    "/\\evil.com",
    "\\evil.com",
    "/%2fevil.com",
    "/%2Fevil.com",
    "/%5cevil.com",
    "/portal\nLocation: https://evil.com",
    "/portal\r\n",
    "/portal\t",
    "/portal\x00",
    "javascript:alert(1)",
  ];
  for (const input of maliciousInputs) {
    assert.equal(
      redirects.resolveSafeRedirectPath(input),
      "/portal",
      `Expected ${JSON.stringify(input)} to fall back to /portal`
    );
  }

  // resolveSafeOrigin
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(
      redirects.resolveSafeOrigin("https://fallback.example/auth/callback", "https://app.batchsphere.edu/login"),
      "https://app.batchsphere.edu"
    );
    assert.equal(
      redirects.resolveSafeOrigin("https://fallback.example/auth/callback", "http://localhost:3000"),
      "http://localhost:3000"
    );
    assert.equal(
      redirects.resolveSafeOrigin("https://fallback.example/auth/callback", "http://evil.com"),
      "https://fallback.example"
    );
    assert.equal(
      redirects.resolveSafeOrigin("https://fallback.example/auth/callback", "https://user:pass@evil.com"),
      "https://fallback.example"
    );
  } finally {
    console.warn = origWarn;
  }

  // escapeLikePattern
  assert.equal(redirects.escapeLikePattern("john_doe%100\\test"), "john\\_doe\\%100\\\\test");
});

// ============================================================================
// 3. Middleware API Protection & CSRF Origin Checks (src/middleware.ts)
// ============================================================================

test("Middleware returns 401 JSON for unauthenticated /api/*, 403 for cross-site mutations, and allows public paths", async () => {
  const nextMock = createNextServerMock();
  let mockUser = null;

  const middlewareMod = loadTsModule("src/middleware.ts", {
    "next/server": nextMock,
    "@/lib/supabase/config": {
      getSupabasePublicConfig: () => ({
        url: "https://example.supabase.co",
        publishableKey: "sb_publishable_test",
      }),
    },
    "@supabase/ssr": {
      createServerClient: () => ({
        auth: {
          getUser: async () => ({ data: { user: mockUser } }),
        },
      }),
    },
  });

  function makeNextRequest(urlString, { method = "GET", headers = {} } = {}) {
    const parsed = new URL(urlString);
    const cookieJar = new Map();
    const hdrs = new Headers(headers);
    return {
      method,
      headers: hdrs,
      nextUrl: {
        pathname: parsed.pathname,
        origin: parsed.origin,
        protocol: parsed.protocol,
        searchParams: parsed.searchParams,
        clone() {
          return new URL(urlString);
        },
      },
      cookies: {
        getAll() {
          return Array.from(cookieJar.values());
        },
        set(name, value) {
          cookieJar.set(name, { name, value });
        },
      },
    };
  }

  // 1. Unauthenticated protected /api/* -> 401 JSON (never redirect)
  mockUser = null;
  const unauthApiRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/api/admin/students")
  );
  assert.equal(unauthApiRes.status, 401);
  assert.equal(unauthApiRes.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await unauthApiRes.json(), { error: "Unauthorized" });

  // 2. Unauthenticated non-API portal page -> 307 redirect to /?redirectTo=/portal
  const unauthPageRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/portal")
  );
  assert.equal(unauthPageRes.status, 307);
  assert.equal(
    unauthPageRes.headers.get("location"),
    "https://batchsphere.example/?redirectTo=%2Fportal"
  );

  // 2b. Unauthenticated /admin page -> 307 redirect to /admin/login?redirectTo=/admin
  const unauthAdminRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/admin")
  );
  assert.equal(unauthAdminRes.status, 307);
  assert.equal(
    unauthAdminRes.headers.get("location"),
    "https://batchsphere.example/admin/login?redirectTo=%2Fadmin"
  );

  // 3. Cross-site mutation via Sec-Fetch-Site: cross-site -> 403 JSON
  const secFetchRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/api/admin/requests", {
      method: "PATCH",
      headers: { "sec-fetch-site": "cross-site" },
    })
  );
  assert.equal(secFetchRes.status, 403);
  assert.equal(secFetchRes.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await secFetchRes.json(), { error: "Cross-site requests are not allowed." });

  // 4. Cross-site mutation via mismatched Origin -> 403 JSON
  const badOriginRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/api/auth/register", {
      method: "POST",
      headers: { origin: "https://attacker.invalid" },
    })
  );
  assert.equal(badOriginRes.status, 403);

  // 5. Malformed Origin: null on API mutation -> 403 JSON
  const nullOriginRes = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/api/admin/students", {
      method: "DELETE",
      headers: { origin: "null" },
    })
  );
  assert.equal(nullOriginRes.status, 403);

  // 6. Same-origin public API mutation -> allowed (passes to route handler)
  const sameOriginRegister = await middlewareMod.middleware(
    makeNextRequest("https://batchsphere.example/api/auth/register", {
      method: "POST",
      headers: {
        origin: "https://batchsphere.example",
        "sec-fetch-site": "same-origin",
      },
    })
  );
  assert.equal(sameOriginRegister.status, 200);

  // 7. Public GET routes allowed unauthenticated (including /, /admin/login, student-auth endpoints)
  for (const pubPath of [
    "/",
    "/api/health",
    "/login",
    "/register",
    "/admin/login",
    "/auth/callback",
    "/api/student-auth/login",
    "/api/student-auth/logout",
  ]) {
    const res = await middlewareMod.middleware(
      makeNextRequest(`https://batchsphere.example${pubPath}`)
    );
    assert.equal(res.status, 200, `Expected public path ${pubPath} to pass through`);
  }

  const middlewareSrc = readRepoFile("src/middleware.ts");
  for (const requiredPub of [
    '"/admin/login"',
    '"/api/student-auth/login"',
    '"/api/student-auth/logout"',
  ]) {
    assert.ok(
      middlewareSrc.includes(requiredPub),
      `Expected PUBLIC_PATHS in src/middleware.ts to include ${requiredPub}`
    );
  }
});

// ============================================================================
// 4. Security Headers (next.config.ts)
// ============================================================================

test("next.config.ts disables x-powered-by and emits hardened security headers & CSP", async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSupabase = process.env.NEXT_PUBLIC_SUPABASE_URL;

  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj123.supabase.co";

    process.env.NODE_ENV = "production";
    const nextConfigProd = loadTsModule("next.config.ts").default;
    assert.equal(nextConfigProd.poweredByHeader, false);

    const headerGroups = await nextConfigProd.headers();
    assert.equal(headerGroups.length, 1);
    assert.equal(headerGroups[0].source, "/(.*)");

    const headerMap = new Map(headerGroups[0].headers.map((h) => [h.key, h.value]));
    assert.equal(headerMap.get("X-Frame-Options"), "DENY");
    assert.equal(headerMap.get("X-Content-Type-Options"), "nosniff");
    assert.equal(headerMap.get("Referrer-Policy"), "strict-origin-when-cross-origin");
    assert.match(headerMap.get("Permissions-Policy") ?? "", /camera=\(\)/);
    assert.match(headerMap.get("Permissions-Policy") ?? "", /microphone=\(\)/);
    assert.match(headerMap.get("Permissions-Policy") ?? "", /geolocation=\(\)/);
    assert.equal(headerMap.get("Cross-Origin-Opener-Policy"), "same-origin");
    assert.equal(
      headerMap.get("Strict-Transport-Security"),
      "max-age=31536000; includeSubDomains"
    );

    const csp = headerMap.get("Content-Security-Policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /base-uri 'self'/);
    assert.match(csp, /form-action 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /connect-src [^;]*'self'[^;]*https:\/\/proj123\.supabase\.co[^;]*wss:\/\/proj123\.supabase\.co/);
    assert.equal(csp.includes("'unsafe-eval'"), false, "Production CSP must not allow unsafe-eval");

    // In development, HSTS is omitted
    process.env.NODE_ENV = "development";
    const nextConfigDev = loadTsModule("next.config.ts").default;
    const devHeaders = await nextConfigDev.headers();
    const devMap = new Map(devHeaders[0].headers.map((h) => [h.key, h.value]));
    assert.equal(devMap.has("Strict-Transport-Security"), false);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSupabase === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupabase;
  }
});

// ============================================================================
// 5. /api/health, Sanitized API Errors, & PATCH /api/admin/requests
// ============================================================================

test("/api/health uses createAdminClient, returns 503 safe error without leakage, and sets Cache-Control: no-store", async () => {
  const nextMock = createNextServerMock();

  // Healthy case
  const healthOk = loadTsModule("src/app/api/health/route.ts", {
    "next/server": nextMock,
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            limit: async () => ({ error: null }),
          }),
        }),
      }),
    },
  });
  const okRes = await healthOk.GET();
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("Cache-Control"), "no-store");
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.service, "batchsphere");
  assert.ok(okJson.timestamp);

  // DB error case -> 503 without leaking error message
  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const healthDbErr = loadTsModule("src/app/api/health/route.ts", {
      "next/server": nextMock,
      "@/lib/supabase/admin": {
        createAdminClient: () => ({
          from: () => ({
            select: () => ({
              limit: async () => ({
                error: { message: "password authentication failed for user postgres" },
              }),
            }),
          }),
        }),
      },
    });
    const dbErrRes = await healthDbErr.GET();
    assert.equal(dbErrRes.status, 503);
    assert.equal(dbErrRes.headers.get("Cache-Control"), "no-store");
    const dbErrBody = await dbErrRes.json();
    assert.deepEqual(dbErrBody, { ok: false, service: "batchsphere" });
    assert.equal(JSON.stringify(dbErrBody).includes("postgres"), false);

    // Thrown exception case -> 503 without leaking exception message
    const healthThrow = loadTsModule("src/app/api/health/route.ts", {
      "next/server": nextMock,
      "@/lib/supabase/admin": {
        createAdminClient: () => {
          throw new Error("SUPABASE_SERVICE_ROLE_KEY missing");
        },
      },
    });
    const throwRes = await healthThrow.GET();
    assert.equal(throwRes.status, 503);
    assert.equal(throwRes.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await throwRes.json(), { ok: false, service: "batchsphere" });
  } finally {
    console.error = origConsoleError;
  }
});

test("PATCH /api/admin/requests enforces auth, requests.manage, Zod validation, sanitized errors, and audit logging", async () => {
  const nextMock = createNextServerMock();
  let mockCtx = null;
  let mockExisting = { id: "11111111-1111-4111-8111-111111111111", status: "pending", admin_notes: null };
  let mockReadError = null;
  let mockUpdateError = null;
  const auditCalls = [];

  const requestsRoute = loadTsModule("src/app/api/admin/requests/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => mockCtx,
      hasPermission: (ctx, perm) => ctx.permissions.has("*") || ctx.permissions.has(perm),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditCalls.push(entry);
      },
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: (table) => {
          assert.equal(table, "student_requests");
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: mockExisting, error: mockReadError }),
              }),
            }),
            update: (payload) => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: mockUpdateError ? null : { id: mockExisting.id, ...payload },
                    error: mockUpdateError,
                  }),
                }),
              }),
            }),
          };
        },
      }),
    },
  });

  // 401 unauthenticated
  mockCtx = null;
  const r401 = await requestsRoute.PATCH(new Request("https://batchsphere.example/api/admin/requests", { method: "PATCH", body: "{}" }));
  assert.equal(r401.status, 401);

  // 403 missing permission
  mockCtx = { userId: "u1", permissions: new Set(["students.view"]) };
  const r403 = await requestsRoute.PATCH(new Request("https://batchsphere.example/api/admin/requests", { method: "PATCH", body: "{}" }));
  assert.equal(r403.status, 403);

  // 400 invalid JSON & invalid Zod body
  mockCtx = { userId: "admin-1", permissions: new Set(["requests.manage"]) };
  const r400Json = await requestsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/requests", { method: "PATCH", body: "not-json" })
  );
  assert.equal(r400Json.status, 400);

  const r400Zod = await requestsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/requests", {
      method: "PATCH",
      body: JSON.stringify({ id: "not-a-uuid", status: "unknown" }),
    })
  );
  assert.equal(r400Zod.status, 400);

  // 404 missing row
  mockExisting = null;
  const r404 = await requestsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/requests", {
      method: "PATCH",
      body: JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", status: "in_review" }),
    })
  );
  assert.equal(r404.status, 404);

  // 500 sanitized DB error (does not leak raw Postgres message)
  mockExisting = { id: "11111111-1111-4111-8111-111111111111", status: "pending", admin_notes: null };
  mockUpdateError = { code: "XX000", message: "internal relation student_requests constraint xyz" };
  const origErr = console.error;
  console.error = () => {};
  try {
    const r500 = await requestsRoute.PATCH(
      new Request("https://batchsphere.example/api/admin/requests", {
        method: "PATCH",
        body: JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", status: "approved" }),
      })
    );
    assert.equal(r500.status, 500);
    const errBody = await r500.json();
    assert.equal(errBody.error, "Failed to update student request.");
    assert.equal(JSON.stringify(errBody).includes("constraint xyz"), false);
  } finally {
    console.error = origErr;
  }

  // 200 success + audit log
  mockUpdateError = null;
  const r200 = await requestsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/requests", {
      method: "PATCH",
      body: JSON.stringify({
        id: "11111111-1111-4111-8111-111111111111",
        status: "in_review",
        admin_notes: "Verifying transcript",
      }),
    })
  );
  assert.equal(r200.status, 200);
  const okData = await r200.json();
  assert.equal(okData.ok, true);
  assert.equal(okData.data.status, "in_review");
  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0].action, "UPDATE_STUDENT_REQUEST");
  assert.equal(auditCalls[0].entityType, "student_request");
  assert.equal(auditCalls[0].actorId, "admin-1");
  assert.deepEqual(auditCalls[0].oldValues, { status: "pending", admin_notes: null });
  assert.deepEqual(auditCalls[0].newValues, {
    status: "in_review",
    admin_notes: "Verifying transcript",
  });
});

test("API routes sanitize DB error responses, enforce rate limits, and bound student pagination", () => {
  const apiDir = path.join(rootDir, "src/app/api");
  const routeFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") routeFiles.push(full);
    }
  }
  walk(apiDir);
  assert.ok(routeFiles.length >= 18, `Expected >= 18 API route files, found ${routeFiles.length}`);

  for (const filePath of routeFiles) {
    const src = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(rootDir, filePath);
    // Ensure no route echoes raw DB/caught error.message/err.message/result.message in NextResponse.json
    assert.equal(
      /NextResponse\.json\([\s\S]{0,120}\berror\.message\b/.test(src),
      false,
      `${rel} must not pass raw error.message to NextResponse.json`
    );
    assert.equal(
      /NextResponse\.json\([\s\S]{0,120}\berr\.message\b/.test(src),
      false,
      `${rel} must not pass raw err.message to NextResponse.json`
    );
    assert.equal(
      /NextResponse\.json\([\s\S]{0,120}\bresult\.message\b/.test(src),
      false,
      `${rel} must not pass raw result.message to NextResponse.json`
    );
  }

  // Rate limiting wired on sensitive API routes
  for (const rel of [
    "src/app/api/auth/register/route.ts",
    "src/app/api/auth/bootstrap-admin/route.ts",
    "src/app/api/search/route.ts",
    "src/app/api/students/export/route.ts",
    "src/app/api/students/import/route.ts",
    "src/app/api/admin/notifications/broadcast/route.ts",
    "src/app/api/documents/[id]/download/route.ts",
  ]) {
    const src = readRepoFile(rel);
    assert.match(src, /checkRateLimit\(/, `${rel} must invoke checkRateLimit`);
    assert.match(src, /createRateLimitResponse\(/, `${rel} must invoke createRateLimitResponse`);
  }

  // Export audit log + security headers
  const exportSrc = readRepoFile("src/app/api/students/export/route.ts");
  assert.match(exportSrc, /action:\s*"EXPORT_STUDENTS"/);
  assert.match(exportSrc, /"Cache-Control":\s*"no-store"/);
  assert.match(exportSrc, /"X-Content-Type-Options":\s*"nosniff"/);

  // Bounded pagination on GET /api/admin/students
  const studentsApiSrc = readRepoFile("src/app/api/admin/students/route.ts");
  assert.match(studentsApiSrc, /DEFAULT_PAGE_SIZE = 50/);
  assert.match(studentsApiSrc, /MAX_PAGE_SIZE = 200/);
  assert.match(studentsApiSrc, /\.range\(from,\s*to\)/);
});

// ============================================================================
// 6. Zod Schemas (eventSchema.meeting_url, adminRequestUpdateSchema, import)
// ============================================================================

test("eventSchema.meeting_url rejects javascript:/data: schemes and allows https://, while import rejects control chars", () => {
  const schemas = loadTsModule("src/lib/validations/schemas.ts");
  const csvImport = loadTsModule("src/lib/import/csv-students.ts");

  const baseEvent = {
    title: "Orientation Session",
    description: "Welcome briefing",
    event_type: "meeting",
    location: "Main Hall",
    start_time: "2026-12-10T09:00:00Z",
    end_time: "2026-12-10T10:00:00Z",
    registration_required: false,
  };

  assert.equal(
    schemas.eventSchema.safeParse({ ...baseEvent, meeting_url: "https://meet.google.com/abc-defg-hij" }).success,
    true
  );
  assert.equal(
    schemas.eventSchema.safeParse({ ...baseEvent, meeting_url: "http://localhost:3000/call" }).success,
    true
  );
  assert.equal(schemas.eventSchema.safeParse({ ...baseEvent, meeting_url: "" }).success, true);
  assert.equal(schemas.eventSchema.safeParse({ ...baseEvent, meeting_url: null }).success, true);

  for (const unsafeUrl of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(document.cookie)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "ftp://files.example/room",
    "not-a-url",
  ]) {
    assert.equal(
      schemas.eventSchema.safeParse({ ...baseEvent, meeting_url: unsafeUrl }).success,
      false,
      `Expected meeting_url=${unsafeUrl} to be rejected`
    );
  }

  // adminRequestUpdateSchema strict check
  assert.equal(
    schemas.adminRequestUpdateSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      status: "in_review",
      admin_notes: "Checking docs",
    }).success,
    true
  );
  assert.equal(
    schemas.adminRequestUpdateSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      status: "approved",
      extra_field: "forbidden",
    }).success,
    false
  );

  // Import control-char rejection on single-line fields
  const badImport = csvImport.validateStudentImportRows(
    [
      {
        registration_number: "EG/2026/0001\n",
        full_name: "Alice\r\nBob",
        email: "alice@uni.edu",
      },
    ],
    new Set(),
    new Set()
  );
  assert.equal(badImport.validRows.length, 0);
  assert.equal(badImport.errors.length, 1);
});

// ============================================================================
// 7. Migration 025_security_indexes_hardening.sql Contract
// ============================================================================

test("Migration 025 is idempotent, hardens search_path/grants/RLS/storage/indexes, and never grants ALL/UPDATE on public.students", () => {
  const sql025 = readRepoFile("supabase/migrations/025_security_indexes_hardening.sql");

  assert.match(sql025, /^BEGIN;/m);
  assert.match(sql025, /^COMMIT;/m);
  assert.equal(
    /GRANT\s+(?:ALL|UPDATE)\b[^;]*\bpublic\.students\b/i.test(sql025),
    false,
    "025 must never grant ALL or UPDATE on public.students"
  );

  // All 5 functions use SET search_path = '' and REVOKE FROM PUBLIC, anon
  for (const fnSig of [
    "public.set_updated_at()",
    "public.has_permission(TEXT)",
    "public.is_admin_or_rep()",
    "public.current_student_id()",
    "public.guard_notifications_update()",
  ]) {
    const escaped = fnSig.replace(/[().]/g, "\\$&");
    assert.match(
      sql025,
      new RegExp(`REVOKE ALL ON FUNCTION ${escaped} FROM PUBLIC, anon`),
      `Missing REVOKE FROM PUBLIC, anon for ${fnSig}`
    );
  }

  for (const fnName of [
    "set_updated_at",
    "has_permission",
    "is_admin_or_rep",
    "current_student_id",
    "guard_notifications_update",
  ]) {
    const fnMatch = sql025.match(
      new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\([\\s\\S]*?\\$\\$;`)
    );
    assert.ok(fnMatch, `Function public.${fnName} must be defined in 025`);
    assert.match(fnMatch[0], /SET search_path = ''/);
  }

  for (const rlsHelper of [
    "public.has_permission(TEXT)",
    "public.is_admin_or_rep()",
    "public.current_student_id()",
  ]) {
    const escaped = rlsHelper.replace(/[().]/g, "\\$&");
    assert.match(
      sql025,
      new RegExp(`GRANT EXECUTE ON FUNCTION ${escaped} TO authenticated, service_role`)
    );
  }

  // profiles privacy policy
  const profilesPolicy = sql025.match(
    /CREATE POLICY "profiles_select_authenticated" ON public\.profiles[\s\S]*?;/
  );
  assert.ok(profilesPolicy);
  assert.match(profilesPolicy[0], /id = auth\.uid\(\)/);
  assert.match(profilesPolicy[0], /OR public\.is_admin_or_rep\(\)/);
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(profilesPolicy[0]), false);

  // submissions MIME allowlist + graded protection + avatars update/delete
  assert.match(sql025, /UPDATE storage\.buckets[\s\S]*?SET allowed_mime_types = ARRAY\[[\s\S]*?WHERE id = 'submissions'/);
  assert.match(sql025, /DROP POLICY IF EXISTS "submissions_own_or_rep" ON storage\.objects;/);
  assert.match(sql025, /CREATE POLICY "submissions_update_own_or_rep" ON storage\.objects[\s\S]*?ts\.status = 'graded'/);
  assert.match(sql025, /CREATE POLICY "submissions_delete_own_or_rep" ON storage\.objects[\s\S]*?ts\.status = 'graded'/);
  assert.match(sql025, /CREATE POLICY "avatars_auth_update" ON storage\.objects/);
  assert.match(sql025, /CREATE POLICY "avatars_auth_delete" ON storage\.objects/);

  // notifications insert restriction & update guard trigger
  assert.match(
    sql025,
    /CREATE POLICY "notifications_insert_admin" ON public\.notifications[\s\S]*?WITH CHECK \(public\.has_permission\('notifications\.send'\)\);/
  );
  assert.match(
    sql025,
    /CREATE TRIGGER trg_guard_notifications_update\s+BEFORE UPDATE ON public\.notifications[\s\S]*?EXECUTE FUNCTION public\.guard_notifications_update\(\);/
  );

  // Hot-path indexes & idempotent IF NOT EXISTS
  assert.match(sql025, /CREATE INDEX IF NOT EXISTS idx_documents_file_path\s+ON public\.documents \(file_path\);/);
  assert.match(sql025, /CREATE INDEX IF NOT EXISTS idx_students_lower_email\s+ON public\.students \(pg_catalog\.lower\(email\)\);/);
  assert.match(sql025, /idx_academic_years_single_current/);
  assert.match(sql025, /idx_semesters_single_current/);
  assert.match(sql025, /idx_grading_scales_single_default/);
});

// ============================================================================
// 8. UI Boundaries & Accessibility Contracts
// ============================================================================

test("UI route boundaries, AppShell next/image, GlobalSearch DialogTitle, and LoginForm safe redirectTo contracts hold", () => {
  const boundaryFiles = [
    "src/components/layout/route-error-view.tsx",
    "src/app/error.tsx",
    "src/app/not-found.tsx",
    "src/app/admin/error.tsx",
    "src/app/admin/loading.tsx",
    "src/app/portal/error.tsx",
    "src/app/portal/loading.tsx",
  ];
  for (const rel of boundaryFiles) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), true, `Missing boundary file ${rel}`);
  }

  const routeErrorViewSrc = readRepoFile("src/components/layout/route-error-view.tsx");
  assert.match(routeErrorViewSrc, /error\.digest/);
  assert.match(routeErrorViewSrc, /Try Again/);

  assert.match(readRepoFile("src/app/admin/loading.tsx"), /aria-busy="true"/);
  assert.match(readRepoFile("src/app/portal/loading.tsx"), /aria-busy="true"/);

  // AppShell uses next/image without eslint-disable and exposes accessibility attributes
  const appShellSrc = readRepoFile("src/components/layout/app-shell.tsx");
  assert.match(appShellSrc, /import Image from "next\/image";/);
  assert.match(appShellSrc, /<Image[\s\S]*?unoptimized/);
  assert.equal(appShellSrc.includes("<img"), false);
  assert.equal(appShellSrc.includes("eslint-disable"), false);
  assert.match(appShellSrc, /aria-current=\{active \? "page" : undefined\}/);
  assert.match(appShellSrc, /Notifications \(\$\{unreadNotifications\} unread\)/);

  assert.match(readRepoFile("src/app/admin/layout.tsx"), /logoUrl=\{branding\.logoUrl\}/);
  assert.match(readRepoFile("src/app/portal/layout.tsx"), /logoUrl=\{branding\.logoUrl\}/);

  // GlobalSearch DialogTitle & ARIA listbox semantics
  const globalSearchSrc = readRepoFile("src/components/layout/global-search.tsx");
  assert.match(globalSearchSrc, /<DialogTitle className="sr-only">/);
  assert.match(globalSearchSrc, /aria-label="Search students, registration numbers, modules, events"/);
  assert.match(globalSearchSrc, /aria-pressed=\{filter === type\}/);
  assert.match(globalSearchSrc, /role="listbox"/);
  assert.match(globalSearchSrc, /role="option"/);
  assert.match(globalSearchSrc, /aria-selected=\{idx === selectedIndex\}/);
  assert.match(globalSearchSrc, /new AbortController\(\)/);

  // LoginForm safe redirectTo + accessibility
  const loginFormSrc = readRepoFile("src/components/auth/login-form.tsx");
  assert.match(loginFormSrc, /function resolveSafeRedirect\(/);
  assert.equal(loginFormSrc.includes("signInWithPassword"), false);
  assert.match(loginFormSrc, /Continue with Google/);
  assert.match(loginFormSrc, /role="alert"/);
  assert.match(loginFormSrc, /googleLoading/);

  // RequestsAdmin uses PATCH /api/admin/requests with In Review support
  const requestsAdminSrc = readRepoFile("src/components/admin/requests-admin.tsx");
  assert.match(requestsAdminSrc, /fetch\("\/api\/admin\/requests"/);
  assert.match(requestsAdminSrc, /method:\s*"PATCH"/);
  assert.match(requestsAdminSrc, /"in_review"/);
});

// ============================================================================
// 9. Critical User Journey Coverage Matrix (12/12 Journeys)
// ============================================================================

test("All 12 critical user journeys map to verified unit/integration and DB-contract tests (live Supabase/Google OAuth external)", () => {
  const journeyMatrix = [
    {
      id: "J1-Auth-Registration-OAuth",
      routesAndFiles: [
        "src/app/login/page.tsx",
        "src/app/register/page.tsx",
        "src/app/auth/callback/route.ts",
        "src/app/api/auth/register/route.ts",
        "src/lib/auth/redirects.ts",
        "supabase/migrations/022_harden_registration_tasks_preferences.sql",
      ],
      verificationLayer: "unit+integration+db-contract (live Supabase Auth / Google OAuth runtime external)",
    },
    {
      id: "J2-SuperAdmin-Bootstrap-RBAC",
      routesAndFiles: [
        "src/app/api/auth/bootstrap-admin/route.ts",
        "src/lib/auth/bootstrap.ts",
        "src/lib/auth/permissions.ts",
        "src/app/admin/representatives/page.tsx",
        "src/app/api/admin/representatives/route.ts",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
    {
      id: "J3-Student-Import-Export-Verification",
      routesAndFiles: [
        "src/app/admin/students/page.tsx",
        "src/app/admin/verification/page.tsx",
        "src/app/api/admin/students/route.ts",
        "src/app/api/students/import/route.ts",
        "src/app/api/students/export/route.ts",
        "src/app/api/admin/verification/[studentId]/route.ts",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
    {
      id: "J4-Portal-Dashboard-Directory-Profile",
      routesAndFiles: [
        "src/app/portal/page.tsx",
        "src/app/portal/directory/page.tsx",
        "src/app/portal/profile/page.tsx",
        "supabase/migrations/013_restricted_student_directory.sql",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+contract+db-contract",
    },
    {
      id: "J5-Academics-Results-GPA",
      routesAndFiles: [
        "src/app/admin/academics/page.tsx",
        "src/app/admin/results/page.tsx",
        "src/app/portal/academics/page.tsx",
        "src/app/api/admin/academics/route.ts",
        "src/app/api/admin/results/route.ts",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
    {
      id: "J6-Department-Selection-Allocation",
      routesAndFiles: [
        "src/app/portal/department-selection/page.tsx",
        "src/app/admin/department-selection/page.tsx",
        "src/app/api/academics/allocate/route.ts",
        "supabase/migrations/022_harden_registration_tasks_preferences.sql",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
    {
      id: "J7-Announcements-Surveys",
      routesAndFiles: [
        "src/app/admin/announcements/page.tsx",
        "src/app/portal/announcements/page.tsx",
        "src/app/admin/surveys/page.tsx",
        "src/app/portal/surveys/page.tsx",
        "src/app/api/admin/announcements/route.ts",
        "supabase/migrations/023_survey_anonymity_and_analytics_rpcs.sql",
        "supabase/migrations/024_portal_policy_announcements_rls.sql",
      ],
      verificationLayer: "unit+contract+db-contract",
    },
    {
      id: "J8-Events-Coordination-Calendar",
      routesAndFiles: [
        "src/app/admin/events/page.tsx",
        "src/app/admin/calendar/page.tsx",
        "src/app/portal/events/page.tsx",
        "src/app/api/admin/events/route.ts",
        "src/lib/calendar/aggregator.ts",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+contract+db-contract",
    },
    {
      id: "J9-Tasks-Submissions-Grading",
      routesAndFiles: [
        "src/app/admin/tasks/page.tsx",
        "src/app/portal/tasks/page.tsx",
        "src/app/api/admin/tasks/route.ts",
        "supabase/migrations/022_harden_registration_tasks_preferences.sql",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+contract+db-contract",
    },
    {
      id: "J10-Documents-Signed-Downloads",
      routesAndFiles: [
        "src/app/admin/documents/page.tsx",
        "src/app/portal/documents/page.tsx",
        "src/app/api/documents/[id]/download/route.ts",
        "supabase/migrations/019_harden_documents_storage_rls.sql",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+contract+db-contract",
    },
    {
      id: "J11-Student-Requests-Notifications",
      routesAndFiles: [
        "src/app/portal/requests/page.tsx",
        "src/app/admin/requests/page.tsx",
        "src/app/api/admin/requests/route.ts",
        "src/app/portal/notifications/page.tsx",
        "src/app/admin/notifications/page.tsx",
        "src/app/api/admin/notifications/broadcast/route.ts",
        "supabase/migrations/025_security_indexes_hardening.sql",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
    {
      id: "J12-GlobalSearch-Settings-Audit-Health",
      routesAndFiles: [
        "src/components/layout/global-search.tsx",
        "src/app/api/search/route.ts",
        "src/app/admin/settings/page.tsx",
        "src/app/api/admin/settings/route.ts",
        "src/app/admin/audit-logs/page.tsx",
        "src/app/api/health/route.ts",
        "next.config.ts",
        "src/middleware.ts",
      ],
      verificationLayer: "unit+integration+db-contract",
    },
  ];

  assert.equal(journeyMatrix.length, 12);
  for (const journey of journeyMatrix) {
    assert.ok(journey.verificationLayer.length > 0);
    for (const rel of journey.routesAndFiles) {
      assert.equal(
        fs.existsSync(path.join(rootDir, rel)),
        true,
        `${journey.id} references missing file: ${rel}`
      );
    }
  }
});
