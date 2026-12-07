import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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
    if (specifier === "react" && !Object.prototype.hasOwnProperty.call(mocks, "react")) {
      const actualReact = nodeRequire("react");
      return {
        ...actualReact,
        cache: (fn) => fn,
      };
    }
    if (specifier.startsWith("@/")) {
      const candidateTs = `src/${specifier.slice(2)}.ts`;
      if (fs.existsSync(path.join(rootDir, candidateTs))) {
        return loadTsModule(candidateTs, mocks);
      }
      const candidateTsx = `src/${specifier.slice(2)}.tsx`;
      if (fs.existsSync(path.join(rootDir, candidateTsx))) {
        return loadTsModule(candidateTsx, mocks);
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
    get(name) {
      return this.map.get(name);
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

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function createSilentConsole(fn) {
  return async (...args) => {
    const origError = console.error;
    const origWarn = console.warn;
    console.error = () => {};
    console.warn = () => {};
    try {
      return await fn(...args);
    } finally {
      console.error = origError;
      console.warn = origWarn;
    }
  };
}

// ============================================================================
// 1. Student 3-Field Login & Session Security
// ============================================================================

test("Student auth normalization handles identifier, NIC, and strict calendar DOB validation", () => {
  const sessionMod = loadTsModule("src/lib/auth/student-session.ts", {
    "next/headers": { cookies: async () => new Map() },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
  });

  assert.equal(sessionMod.normalizeStudentIdentifier("  eg/2027/0001  "), "EG/2027/0001");
  assert.equal(sessionMod.normalizeStudentIdentifier("bs  2027  042"), "BS 2027 042");

  assert.equal(sessionMod.normalizeNic(" 99123-4567 v "), "991234567V");
  assert.equal(sessionMod.normalizeNic(" 2001 1234 5678 "), "200112345678");

  assert.equal(sessionMod.normalizeDob(" 2001-05-14 "), "2001-05-14");
  assert.equal(sessionMod.normalizeDob("2000-02-29"), "2000-02-29");
  assert.equal(sessionMod.normalizeDob("2001-02-29"), null);
  assert.equal(sessionMod.normalizeDob("2025-02-30"), null);
  assert.equal(sessionMod.normalizeDob("2025-13-01"), null);
  assert.equal(sessionMod.normalizeDob("14/05/2001"), null);

  assert.equal(sessionMod.constantTimeEqual("200112345678", "200112345678"), true);
  assert.equal(sessionMod.constantTimeEqual("200112345678", "200112345679"), false);
  assert.equal(sessionMod.constantTimeEqual("short", "longer-string"), false);
});

test("POST /api/student-auth/login enforces 3-field schema, generic 401 enumeration protection, HTTP-only cookie, and rate limiting", async () => {
  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const insertedSessions = [];

  const mockStudents = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      registration_number: "EG/2027/0001",
      student_id: "STU-0001",
      full_name: "A. B. Perera",
      nic_normalized: "200112345678",
      date_of_birth: "2001-05-14",
      status: "active",
      verification_status: "verified",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      registration_number: "EG/2027/0002",
      student_id: "STU-0002",
      full_name: "Suspended Student",
      nic_normalized: "200199999999",
      date_of_birth: "2001-01-01",
      status: "suspended",
      verification_status: "verified",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      registration_number: "EG/2027/0003",
      student_id: "STU-0003",
      full_name: "Graduated Student",
      nic_normalized: "199988887777",
      date_of_birth: "1999-03-10",
      status: "graduated",
      verification_status: "verified",
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      registration_number: "EG/2027/0004",
      student_id: "STU-0004",
      full_name: "Withdrawn Student",
      nic_normalized: "199977776666",
      date_of_birth: "1999-04-12",
      status: "withdrawn",
      verification_status: "verified",
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      registration_number: "EG/2027/0005",
      student_id: "STU-0005",
      full_name: "Pending Student",
      nic_normalized: "200166665555",
      date_of_birth: "2001-06-15",
      status: "pending_verification",
      verification_status: "pending",
    },
    {
      id: "66666666-6666-4666-8666-666666666666",
      registration_number: "EG/2027/0006",
      student_id: "STU-0006",
      full_name: "Rejected Student",
      nic_normalized: "200155554444",
      date_of_birth: "2001-07-20",
      status: "active",
      verification_status: "rejected",
    },
  ];

  const loginRoute = loadTsModule("src/app/api/student-auth/login/route.ts", {
    "next/server": nextMock,
    "next/headers": { cookies: async () => new Map() },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          if (table === "students") {
            return {
              select: () => ({
                ilike: (col, val) => ({
                  maybeSingle: async () => {
                    const needle = val.toUpperCase();
                    const found =
                      mockStudents.find((s) => String(s[col] ?? "").toUpperCase() === needle) ??
                      null;
                    return { data: found, error: null };
                  },
                }),
              }),
            };
          }
          if (table === "student_sessions") {
            return {
              insert: (row) => {
                const record = { id: `sess-${insertedSessions.length + 1}`, ...row };
                insertedSessions.push(record);
                return {
                  select: () => ({
                    single: async () => ({ data: { id: record.id }, error: null }),
                  }),
                };
              },
            };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    },
  });

  function makeLoginReq(body, ip = "198.51.100.1") {
    return new Request("https://batchsphere.example/api/student-auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
        "user-agent": "BatchSphereTest/1.0",
      },
      body: JSON.stringify(body),
    });
  }

  // 1. Valid active student login (with lowercase/hyphenated input normalization)
  const okRes = await loginRoute.POST(
    makeLoginReq(
      {
        identifier: " eg/2027/0001 ",
        nic: "2001-1234-5678",
        date_of_birth: "2001-05-14",
      },
      "198.51.100.10"
    )
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("Cache-Control"), "no-store");
  const okBody = await okRes.json();
  assert.deepEqual(okBody, { ok: true, redirectTo: "/portal" });
  assert.equal(JSON.stringify(okBody).includes("nic_normalized"), false);
  assert.equal(JSON.stringify(okBody).includes("date_of_birth"), false);

  const sessionCookie = okRes.cookies.get("bs_student_session");
  assert.ok(sessionCookie, "bs_student_session cookie must be set");
  assert.ok(sessionCookie.value.length >= 32);
  assert.equal(sessionCookie.options.httpOnly, true);
  assert.equal(sessionCookie.options.sameSite, "lax");
  assert.equal(sessionCookie.options.path, "/");

  // Stored DB session hashes token (never stores raw cookie value)
  assert.equal(insertedSessions.length, 1);
  assert.notEqual(insertedSessions[0].token_hash, sessionCookie.value);
  assert.equal(insertedSessions[0].token_hash, sha256Hex(sessionCookie.value));

  // 2. Strict 3-field schema rejects extra fields (password, otp, google)
  for (const extraField of [
    { password: "secret" },
    { otp: "123456" },
    { google: true },
  ]) {
    const strictRes = await loginRoute.POST(
      makeLoginReq(
        {
          identifier: "EG/2027/0001",
          nic: "200112345678",
          date_of_birth: "2001-05-14",
          ...extraField,
        },
        "198.51.100.11"
      )
    );
    assert.equal(strictRes.status, 400);
  }

  // 3. Account enumeration protection: unknown, bad NIC, bad DOB, suspended, graduated, withdrawn, pending, rejected
  // all return the exact same generic 401 error message
  const expectedGeneric = { error: "Invalid student credentials or ineligible account." };
  const failureCases = [
    { identifier: "EG/2027/9999", nic: "200112345678", date_of_birth: "2001-05-14" },
    { identifier: "EG/2027/0001", nic: "200100000000", date_of_birth: "2001-05-14" },
    { identifier: "EG/2027/0001", nic: "200112345678", date_of_birth: "2001-05-15" },
    { identifier: "EG/2027/0002", nic: "200199999999", date_of_birth: "2001-01-01" },
    { identifier: "EG/2027/0003", nic: "199988887777", date_of_birth: "1999-03-10" },
    { identifier: "EG/2027/0004", nic: "199977776666", date_of_birth: "1999-04-12" },
    { identifier: "EG/2027/0005", nic: "200166665555", date_of_birth: "2001-06-15" },
    { identifier: "EG/2027/0006", nic: "200155554444", date_of_birth: "2001-07-20" },
  ];

  for (let idx = 0; idx < failureCases.length; idx += 1) {
    const res = await loginRoute.POST(makeLoginReq(failureCases[idx], `198.51.100.${20 + idx}`));
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), expectedGeneric);
  }

  // 4. Brute-force rate limiting returns 429 with Retry-After (ID limit = 5 per 15m)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const r = await loginRoute.POST(
      makeLoginReq(
        { identifier: "EG/2027/8888", nic: "200112345678", date_of_birth: "2001-05-14" },
        `203.0.113.${attempt + 1}`
      )
    );
    assert.equal(r.status, 401);
  }
  const rateLimited = await loginRoute.POST(
    makeLoginReq(
      { identifier: "EG/2027/8888", nic: "200112345678", date_of_birth: "2001-05-14" },
      "203.0.113.99"
    )
  );
  assert.equal(rateLimited.status, 429);
  assert.ok(Number(rateLimited.headers.get("Retry-After")) > 0);
  assert.ok(auditLogs.some((l) => l.action === "STUDENT_LOGIN"));
  assert.ok(auditLogs.some((l) => l.action === "STUDENT_LOGIN_FAILED"));

  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;
});

test("getStudentSession enforces expiry/revocation, strips NIC/DOB, /api/student-auth/logout clears cookie & revokes DB, and student actor has no admin perms", async () => {
  const nextMock = createNextServerMock();
  const rawToken = "valid-student-session-token-with-entropy-123456";
  const tokenHash = sha256Hex(rawToken);
  const auditLogs = [];

  let mockCookieVal = rawToken;
  let mockSessionRow = {
    id: "sess-1",
    student_id: "stu-1",
    token_hash: tokenHash,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    revoked_at: null,
    last_seen_at: new Date().toISOString(),
    student: {
      id: "stu-1",
      profile_id: null,
      registration_number: "EG/2027/0001",
      student_id: "STU-0001",
      full_name: "A. B. Perera",
      name_with_initials: "A.B. Perera",
      email: "perera@uni.edu",
      department_id: "dept-1",
      status: "active",
      verification_status: "verified",
      department: { id: "dept-1", name: "Computer Engineering", code: "CE" },
    },
  };

  const sessionMocks = {
    "next/server": nextMock,
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === "bs_student_session" && mockCookieVal ? { value: mockCookieVal } : undefined,
      }),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          assert.equal(table, "student_sessions");
          return {
            select: () => ({
              eq: (_col, val) => ({
                is: () => ({
                  maybeSingle: async () => {
                    if (
                      mockSessionRow &&
                      mockSessionRow.token_hash === val &&
                      mockSessionRow.revoked_at === null
                    ) {
                      return { data: mockSessionRow, error: null };
                    }
                    return { data: null, error: null };
                  },
                }),
              }),
            }),
            update: (payload) => ({
              eq: (_col, val) => ({
                is: async () => {
                  if (mockSessionRow && mockSessionRow.token_hash === val) {
                    mockSessionRow = { ...mockSessionRow, ...payload };
                  }
                  return { error: null };
                },
                then: (cb) => {
                  if (cb) cb({ error: null });
                  return Promise.resolve({ error: null });
                },
              }),
            }),
          };
        },
      }),
    },
  };

  const sessionMod = loadTsModule("src/lib/auth/student-session.ts", sessionMocks);
  const portalAuthMod = loadTsModule("src/lib/auth/portal-auth.ts", {
    ...sessionMocks,
    "next/navigation": { redirect: (to) => { throw new Error(`REDIRECT:${to}`); } },
    "@/lib/auth/permissions": {
      getAuthContext: async () => null,
      hasPermission: (actor, perm) =>
        Boolean(actor && (actor.permissions?.has("*") || actor.permissions?.has(perm))),
    },
    "@/lib/supabase/server": { createClient: async () => ({}) },
    "@/lib/settings": { mergeAndValidateSetting: () => ({ value: {} }) },
  });

  // 1. Valid session returns identity without NIC or DOB
  const identity = await sessionMod.getStudentSession();
  assert.ok(identity);
  assert.equal(identity.studentId, "stu-1");
  assert.equal("nic_normalized" in identity, false);
  assert.equal("date_of_birth" in identity, false);
  assert.equal("token_hash" in identity, false);

  // 2. getPortalActor isolates student session with zero admin privileges
  const actor = await portalAuthMod.getPortalActor();
  assert.ok(actor);
  assert.equal(actor.authSource, "student_session");
  assert.equal(actor.isAdminOrRep, false);
  assert.equal(actor.permissions.size, 0);
  assert.deepEqual(actor.roles, ["student"]);
  assert.equal(portalAuthMod.hasPortalAdminBypass(actor), false);

  // 3. Expired session returns null
  mockSessionRow = {
    ...mockSessionRow,
    expires_at: new Date(Date.now() - 1000).toISOString(),
  };
  assert.equal(await sessionMod.getStudentSession(), null);

  // 4. Logout revokes DB session and clears cookie
  mockSessionRow = {
    ...mockSessionRow,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    revoked_at: null,
  };
  const logoutRoute = loadTsModule("src/app/api/student-auth/logout/route.ts", sessionMocks);
  const logoutRes = await logoutRoute.POST(
    new Request("https://batchsphere.example/api/student-auth/logout", { method: "POST" })
  );
  assert.equal(logoutRes.status, 200);
  const clearedCookie = logoutRes.cookies.get("bs_student_session");
  assert.ok(clearedCookie);
  assert.equal(clearedCookie.value, "");
  assert.equal(clearedCookie.options.maxAge, 0);
  assert.ok(mockSessionRow.revoked_at !== null);
  assert.equal(await sessionMod.getStudentSession(), null);
  assert.ok(auditLogs.some((l) => l.action === "STUDENT_LOGOUT"));

  // 5. Middleware blocks student-session-only access to /admin and /api/admin/*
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
        auth: { getUser: async () => ({ data: { user: null } }) },
      }),
    },
  });

  function makeStudentReq(urlString) {
    const parsed = new URL(urlString);
    return {
      method: "GET",
      headers: new Headers(),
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
        getAll: () => [{ name: "bs_student_session", value: rawToken }],
        set: () => {},
      },
    };
  }

  const adminPageRes = await middlewareMod.middleware(
    makeStudentReq("https://batchsphere.example/admin")
  );
  assert.equal(adminPageRes.status, 307);
  assert.equal(
    adminPageRes.headers.get("location"),
    "https://batchsphere.example/admin/login?redirectTo=%2Fadmin"
  );

  const adminApiRes = await middlewareMod.middleware(
    makeStudentReq("https://batchsphere.example/api/admin/students")
  );
  assert.equal(adminApiRes.status, 401);

  const portalPageRes = await middlewareMod.middleware(
    makeStudentReq("https://batchsphere.example/portal")
  );
  assert.equal(portalPageRes.status, 200);
});

test("Root / student login UI contains strictly 3 fields, entrance motion, and no password/OTP/Google OAuth", () => {
  const homePageSrc = readRepoFile("src/app/page.tsx");
  const studentFormSrc = readRepoFile("src/components/auth/student-login-form.tsx");

  assert.match(homePageSrc, /getStudentSession/);
  assert.match(homePageSrc, /StudentLoginForm/);

  assert.match(studentFormSrc, /name="identifier"/);
  assert.match(studentFormSrc, /name="nic"/);
  assert.match(studentFormSrc, /name="date_of_birth"/);
  assert.match(studentFormSrc, /type="date"/);
  assert.match(studentFormSrc, /aurora-logo-rise/);
  assert.match(studentFormSrc, /aurora-fade-up/);
  assert.match(studentFormSrc, /href="\/admin\/login"/);
  assert.equal(studentFormSrc.includes("signInWithOAuth"), false);
  assert.equal(studentFormSrc.includes("signInWithPassword"), false);
  assert.equal(/type="password"/i.test(studentFormSrc), false);
  assert.equal(/name="otp"/i.test(studentFormSrc), false);
});

// ============================================================================
// 2. Google OAuth Admin Auth & Super Admin RBAC
// ============================================================================

test("role-labels maps batch_owner to Super Admin and identifies Super Admin accurately", () => {
  const roleLabels = loadTsModule("src/lib/auth/role-labels.ts");

  assert.equal(roleLabels.formatRoleLabel("batch_owner"), "Super Admin");
  assert.equal(roleLabels.formatRoleLabel("batch_owner", "Batch Owner"), "Super Admin");
  assert.equal(roleLabels.formatRoleLabel("main_representative"), "Main Representative");
  assert.equal(roleLabels.formatRoleLabel("custom_lead"), "Custom Lead");
  assert.equal(roleLabels.isSuperAdmin(["batch_owner"]), true);
  assert.equal(roleLabels.isSuperAdmin(["main_representative"]), false);
  assert.equal(roleLabels.isSuperAdmin(null), false);
});

test("/auth/callback enforces non-student roles for /admin, signs out unauthorized users, and logs ADMIN_LOGIN / ADMIN_LOGIN_DENIED", async () => {
  const nextMock = createNextServerMock();
  const auditLogs = [];
  let signOutCalls = 0;
  let mockUser = {
    id: "admin-user-1",
    email: "user@example.com",
    email_confirmed_at: "2026-12-01T00:00:00Z",
  };
  let mockRoleSlugs = ["student"];

  const callbackRoute = loadTsModule("src/app/auth/callback/route.ts", {
    "next/server": nextMock,
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: {
          exchangeCodeForSession: async () => ({ error: null }),
          getUser: async () => ({ data: { user: mockUser } }),
          signOut: async () => {
            signOutCalls += 1;
            return { error: null };
          },
        },
      }),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          if (table === "students") {
            return {
              select: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { id: "s1" }, error: null }) }),
              }),
            };
          }
          if (table === "user_roles") {
            return {
              select: () => ({
                eq: async () => ({
                  data: mockRoleSlugs.map((slug) => ({ role: { slug } })),
                  error: null,
                }),
              }),
            };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    },
    "@/lib/auth/bootstrap": {
      attemptInitialSuperAdminBootstrap: async () => ({ status: "already_initialized" }),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
  });

  // 1. Student-only account attempting /admin login -> signed out + ADMIN_LOGIN_DENIED + redirect
  mockRoleSlugs = ["student"];
  const deniedRes = await callbackRoute.GET(
    new Request("https://batchsphere.example/auth/callback?code=abc&next=%2Fadmin")
  );
  assert.equal(deniedRes.status, 307);
  assert.equal(
    deniedRes.headers.get("location"),
    "https://batchsphere.example/admin/login?error=unauthorized_admin"
  );
  assert.equal(signOutCalls, 1);
  assert.equal(auditLogs[0].action, "ADMIN_LOGIN_DENIED");
  assert.equal(auditLogs[0].category, "security");
  assert.equal(auditLogs[0].status, "denied");

  // 2. Authorized admin/rep -> ADMIN_LOGIN audit log + redirect to /admin
  mockRoleSlugs = ["batch_owner"];
  const okRes = await callbackRoute.GET(
    new Request("https://batchsphere.example/auth/callback?code=abc&next=%2Fadmin")
  );
  assert.equal(okRes.status, 307);
  assert.equal(okRes.headers.get("location"), "https://batchsphere.example/admin");
  assert.equal(auditLogs[1].action, "ADMIN_LOGIN");
  assert.equal(auditLogs[1].category, "auth_admin");
  assert.equal(auditLogs[1].status, "success");

  // 3. Admin login page & logout contracts
  const adminLoginFormSrc = readRepoFile("src/components/auth/admin-login-form.tsx");
  assert.match(adminLoginFormSrc, /signInWithOAuth/);
  assert.match(adminLoginFormSrc, /provider:\s*"google"/);
  assert.match(adminLoginFormSrc, /Continue with Google/);
  const adminLogoutSrc = readRepoFile("src/app/api/auth/logout/route.ts");
  assert.match(adminLogoutSrc, /ADMIN_LOGOUT/);
});

test("/api/admin/roles and /api/admin/representatives enforce 401/403, block privilege escalation, and protect is_system roles", async () => {
  const nextMock = createNextServerMock();
  const auditLogs = [];
  let mockCtx = null;
  let mockRoles = [
    {
      id: "00000000-0000-4000-8000-000000000001",
      slug: "batch_owner",
      name: "Super Admin",
      description: "Owner",
      hierarchy_level: 1,
      is_system: true,
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      slug: "main_representative",
      name: "Main Representative",
      description: "Main Rep",
      hierarchy_level: 10,
      is_system: true,
    },
    {
      id: "00000000-0000-4000-8000-000000000003",
      slug: "media_lead",
      name: "Media Lead",
      description: "Custom",
      hierarchy_level: 30,
      is_system: false,
    },
  ];
  let lastUpdatedRolePayload = null;

  const rolesRoute = loadTsModule("src/app/api/admin/roles/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => mockCtx,
      hasPermission: (ctx, perm) =>
        Boolean(ctx && (ctx.permissions.has("*") || ctx.permissions.has(perm))),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          if (table === "roles") {
            return {
              select: () => ({
                order: async () => ({ data: mockRoles, error: null }),
                eq: (_c, id) => ({
                  maybeSingle: async () => ({
                    data: mockRoles.find((r) => r.id === id) ?? null,
                    error: null,
                  }),
                }),
              }),
              insert: (row) => ({
                select: () => ({
                  single: async () => ({
                    data: { id: "00000000-0000-4000-8000-000000000099", ...row },
                    error: null,
                  }),
                }),
              }),
              update: (payload) => {
                lastUpdatedRolePayload = payload;
                return {
                  eq: (_c, id) => ({
                    select: () => ({
                      single: async () => ({
                        data: { ...mockRoles.find((r) => r.id === id), ...payload },
                        error: null,
                      }),
                    }),
                  }),
                };
              },
              delete: () => ({
                eq: async () => ({ error: null }),
              }),
            };
          }
          if (table === "permissions") {
            return {
              select: () => ({
                order: async () => ({ data: [], error: null }),
                in: async () => ({ data: [], error: null }),
                eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              }),
            };
          }
          if (table === "role_permissions") {
            return {
              select: async () => ({ data: [], error: null }),
            };
          }
          if (table === "user_roles") {
            return {
              select: () => ({
                eq: async () => ({ count: 0, error: null }),
              }),
            };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    },
  });

  // 401 unauthenticated
  assert.equal((await rolesRoute.GET()).status, 401);

  // 403 missing roles.manage
  mockCtx = { userId: "rep-1", roles: ["academic_representative"], permissions: new Set(["students.view"]) };
  assert.equal((await rolesRoute.GET()).status, 403);

  // Non-Super-Admin with roles.manage cannot create/modify/delete roles
  mockCtx = { userId: "rep-2", roles: ["main_representative"], permissions: new Set(["roles.manage"]) };
  const escPost = await rolesRoute.POST(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "POST",
      body: JSON.stringify({ slug: "shadow_admin", name: "Shadow Admin" }),
    })
  );
  assert.equal(escPost.status, 403);

  const escPatch = await rolesRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "toggle_permission",
        role_id: "00000000-0000-4000-8000-000000000002",
        permission_id: "11111111-1111-4111-8111-111111111111",
        enabled: true,
      }),
    })
  );
  assert.equal(escPatch.status, 403);

  // Super Admin protections: cannot delete is_system role, cannot edit batch_owner, cannot alter hierarchy_level of is_system role
  mockCtx = { userId: "owner-1", roles: ["batch_owner"], permissions: new Set(["*"]) };

  const delSystem = await rolesRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "DELETE",
      body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000002" }),
    })
  );
  assert.equal(delSystem.status, 400);

  const patchBatchOwner = await rolesRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "metadata",
        id: "00000000-0000-4000-8000-000000000001",
        name: "Renamed",
      }),
    })
  );
  assert.equal(patchBatchOwner.status, 400);

  const patchSystemHierarchyOnly = await rolesRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "metadata",
        id: "00000000-0000-4000-8000-000000000002",
        hierarchy_level: 2,
      }),
    })
  );
  assert.equal(patchSystemHierarchyOnly.status, 400);
  assert.equal(lastUpdatedRolePayload, null);

  // Super Admin can create and delete custom non-system role
  const createCustom = await rolesRoute.POST(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "POST",
      body: JSON.stringify({ slug: "media_coordinator", name: "Media Coordinator", hierarchy_level: 25 }),
    })
  );
  assert.equal(createCustom.status, 201);

  const deleteCustom = await rolesRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/roles", {
      method: "DELETE",
      body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000003" }),
    })
  );
  assert.equal(deleteCustom.status, 200);

  // Representatives endpoint blocks non-Super-Admin from assigning batch_owner or toggling permissions
  const repsSrc = readRepoFile("src/app/api/admin/representatives/route.ts");
  assert.match(repsSrc, /role\.slug === "batch_owner" && !ctx\.roles\.includes\("batch_owner"\)/);
  assert.match(repsSrc, /!hasPermission\(ctx, "roles\.manage"\) \|\| !ctx\.roles\.includes\("batch_owner"\)/);
});

// ============================================================================
// 3. Flexible CSV Import & Custom Fields
// ============================================================================

test("Column mapper auto-detects varied headers, normalizes NIC/dates, rejects invalid calendar dates, and isolates custom_fields", () => {
  const mapper = loadTsModule("src/lib/import/column-mapper.ts");

  const headers = [
    "Reg No",
    "Student ID",
    "Full Name",
    "NIC",
    "DOB",
    "WhatsApp No",
    "A/L Z-Score",
    "Hostel Room",
    "Random Internal Col",
  ];

  const customDefs = [
    {
      id: "cf-1",
      key: "hostel_room",
      label: "Hostel Room",
      field_type: "text",
      options: [],
      is_searchable: true,
      is_visible_to_student: true,
      sort_order: 1,
      created_at: "",
      updated_at: "",
    },
  ];

  const detected = mapper.autoDetectColumnMappings(headers, customDefs);
  assert.equal(detected.mapping["Reg No"], "registration_number");
  assert.equal(detected.mapping["Student ID"], "student_id");
  assert.equal(detected.mapping["Full Name"], "full_name");
  assert.equal(detected.mapping["NIC"], "nic");
  assert.equal(detected.mapping["DOB"], "date_of_birth");
  assert.equal(detected.mapping["WhatsApp No"], "whatsapp");
  assert.equal(detected.mapping["A/L Z-Score"], "z_score");
  assert.equal(detected.mapping["Hostel Room"], "custom:hostel_room");
  assert.equal(detected.mapping["Random Internal Col"], mapper.IGNORE_MAPPING_VALUE);

  assert.equal(mapper.normalizeNicValue(" 99123-4567 v "), "991234567V");
  assert.equal(mapper.normalizeDateValue("14/05/2001"), "2001-05-14");
  assert.equal(mapper.normalizeDateValue("2025-02-30"), null);
  assert.equal(mapper.normalizeDateValue("2023-02-29"), null);

  const applied = mapper.applyColumnMapping(
    [
      {
        "Reg No": "eg/2027/0010",
        "Student ID": "stu-10",
        "Full Name": "Nimali Silva",
        NIC: "2001 4444 5555",
        DOB: "14/05/2001",
        "Hostel Room": "Block B-12",
        "Random Internal Col": "ignored-val",
      },
    ],
    detected.mapping,
    ["hostel_room"]
  );

  assert.equal(applied.rows.length, 1);
  assert.equal(applied.rows[0].record.registration_number, "eg/2027/0010");
  assert.equal(applied.rows[0].record.nic_normalized, "200144445555");
  assert.equal(applied.rows[0].record.date_of_birth, "2001-05-14");
  assert.deepEqual(applied.rows[0].record.custom_fields, { hostel_room: "Block B-12" });
  assert.deepEqual(applied.unmappedColumns, ["Random Internal Col"]);
});

test("Import preview performs zero DB writes; import requires confirmOverwrite and rolls back on partial failure", async () => {
  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;

  const nextMock = createNextServerMock();
  const dbWrites = { inserts: [], updates: [], deletes: [], batches: [] };
  const auditLogs = [];
  let failSecondInsertChunk = false;

  const existingStudents = [
    {
      id: "existing-stu-1",
      registration_number: "EG/2027/0001",
      full_name: "Old Name",
      student_id: "STU-1",
      nic_normalized: "200112345678",
      email: null,
      index_number: null,
      custom_fields: { existing_note: "keep-me" },
    },
  ];

  const makeMockSupabase = () => ({
    from: (table) => {
      if (table === "departments") {
        return { select: async () => ({ data: [{ id: "dept-ce", code: "CE" }], error: null }) };
      }
      if (table === "student_custom_field_definitions") {
        return {
          select: () => ({
            order: async () => ({
              data: [
                {
                  id: "cf-1",
                  key: "hostel_room",
                  label: "Hostel Room",
                  field_type: "text",
                  options: [],
                  is_searchable: true,
                  is_visible_to_student: true,
                  sort_order: 1,
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "students") {
        return {
          select: () => ({
            in: async (_col, values) => ({
              data: existingStudents.filter((s) =>
                values.some((v) => String(v).toUpperCase() === s.registration_number)
              ),
              error: null,
            }),
          }),
          insert: (chunk) => {
            dbWrites.inserts.push(chunk);
            return {
              select: async () => {
                if (failSecondInsertChunk) {
                  return { data: null, error: { code: "XX000", message: "simulated db error" } };
                }
                return {
                  data: chunk.map((_, idx) => ({ id: `new-stu-${idx + 1}` })),
                  error: null,
                };
              },
            };
          },
          update: (payload) => {
            dbWrites.updates.push(payload);
            return {
              eq: async () => ({ error: null }),
            };
          },
          delete: () => ({
            in: async (_col, ids) => {
              dbWrites.deletes.push(ids);
              return { error: null };
            },
          }),
        };
      }
      if (table === "student_import_batches") {
        return {
          insert: async (batch) => {
            dbWrites.batches.push(batch);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  });

  const mocks = {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => ({
        userId: "admin-1",
        permissions: new Set(["students.import_export"]),
      }),
      hasPermission: (ctx, p) => Boolean(ctx && ctx.permissions.has(p)),
    },
    "@/lib/supabase/server": { createClient: async () => makeMockSupabase() },
    "@/lib/supabase/admin": { createAdminClient: () => makeMockSupabase() },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
  };

  const previewRoute = loadTsModule("src/app/api/students/import/preview/route.ts", mocks);
  const importRoute = loadTsModule("src/app/api/students/import/route.ts", mocks);

  const sampleRows = [
    { "Reg No": "EG/2027/0001", "Full Name": "Updated Name", "Hostel Room": "A-1" },
    { "Reg No": "EG/2027/0002", "Full Name": "New Student", "Hostel Room": "B-2" },
    { "Reg No": "EG/2027/0002", "Full Name": "Dup In File", "Hostel Room": "B-3" },
    { "Reg No": "EG/2027/0003", "Full Name": "Bad Date Student", DOB: "2025-02-30" },
  ];
  const mapping = {
    "Reg No": "registration_number",
    "Full Name": "full_name",
    "Hostel Room": "custom:hostel_room",
    DOB: "date_of_birth",
  };

  // 1. Dry-run preview: returns counts and writes ZERO rows
  const prevRes = await previewRoute.POST(
    new Request("https://batchsphere.example/api/students/import/preview", {
      method: "POST",
      body: JSON.stringify({ filename: "students.csv", rows: sampleRows, mapping }),
    })
  );
  assert.equal(prevRes.status, 200);
  const prevData = await prevRes.json();
  assert.equal(prevData.summary.newInserts, 1);
  assert.equal(prevData.summary.existingMatches, 1);
  assert.equal(prevData.summary.inFileDuplicates, 1);
  assert.equal(prevData.summary.errors, 1);
  assert.equal(dbWrites.inserts.length, 0);
  assert.equal(dbWrites.updates.length, 0);

  // 2. Import without confirmOverwrite skips existing match
  const impSkipRes = await importRoute.POST(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({
        filename: "students.csv",
        rows: sampleRows.slice(0, 2),
        mapping,
        confirmOverwrite: false,
      }),
    })
  );
  assert.equal(impSkipRes.status, 200);
  const impSkipBody = await impSkipRes.json();
  assert.equal(impSkipBody.imported, 1);
  assert.equal(impSkipBody.updated, 0);
  assert.equal(impSkipBody.skippedExisting, 1);
  assert.equal(dbWrites.updates.length, 0);
  assert.equal(dbWrites.deletes.length, 0);

  // 3. Import with confirmOverwrite updates existing and merges custom_fields
  const impOverwriteRes = await importRoute.POST(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({
        filename: "students.csv",
        rows: [sampleRows[0]],
        mapping,
        confirmOverwrite: true,
      }),
    })
  );
  assert.equal(impOverwriteRes.status, 200);
  const impOverwriteBody = await impOverwriteRes.json();
  assert.equal(impOverwriteBody.updated, 1);
  assert.deepEqual(dbWrites.updates[0].custom_fields, {
    existing_note: "keep-me",
    hostel_room: "A-1",
  });

  // 4. Import rollback on write failure after partial writes
  const manyNewRows = Array.from({ length: 205 }, (_, i) => ({
    "Reg No": `EG/2027/${String(1000 + i)}`,
    "Full Name": `Student ${i}`,
  }));
  let chunkCall = 0;
  const rollbackMocks = {
    ...mocks,
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: (table) => {
          if (table === "students") {
            return {
              select: () => ({ in: async () => ({ data: [], error: null }) }),
              insert: (chunk) => {
                chunkCall += 1;
                return {
                  select: async () => {
                    if (chunkCall === 2) {
                      return { data: null, error: { code: "XX000", message: "chunk 2 fail" } };
                    }
                    return {
                      data: chunk.map((_, idx) => ({ id: `rb-${idx + 1}` })),
                      error: null,
                    };
                  },
                };
              },
            };
          }
          return makeMockSupabase().from(table);
        },
      }),
    },
  };
  const rollbackImportRoute = loadTsModule("src/app/api/students/import/route.ts", rollbackMocks);
  const silentPost = createSilentConsole((req) => rollbackImportRoute.POST(req));
  const rbRes = await silentPost(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({ filename: "big.csv", rows: manyNewRows, mapping }),
    })
  );
  assert.equal(rbRes.status, 500);
  assert.ok(dbWrites.deletes.length > 0, "Partial inserts must be rolled back");
  assert.equal(dbWrites.batches.at(-1).status, "rolled_back");
  assert.equal(auditLogs.at(-1).action, "BULK_IMPORT_STUDENTS_ROLLED_BACK");

  // 5. Verify custom-fields, import-mappings, and CsvImportWizard contracts
  assert.match(readRepoFile("src/app/api/admin/import-mappings/route.ts"), /students\.import_export/);
  assert.match(readRepoFile("src/app/api/admin/custom-fields/route.ts"), /student_custom_field_definitions/);
  const wizardSrc = readRepoFile("src/components/admin/csv-import-wizard.tsx");
  assert.match(wizardSrc, /Dry-Run Preview/);
  assert.match(wizardSrc, /confirmOverwrite/);

  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;
});

// ============================================================================
// 4. Intelligent Search & Privacy Separation
// ============================================================================

test("Admin students search includes search_text & nic_normalized while portal directory enforces privacy & hides NIC/DOB/guardian", async () => {
  const adminStudentsSrc = readRepoFile("src/app/api/admin/students/route.ts");
  assert.match(adminStudentsSrc, /search_text\.ilike\./);
  assert.match(adminStudentsSrc, /nic_normalized\.ilike\./);

  const adminStudentsPageSrc = readRepoFile("src/app/admin/students/page.tsx");
  assert.match(adminStudentsPageSrc, /search_text\.ilike\./);
  assert.match(adminStudentsPageSrc, /nic_normalized\.ilike\./);

  let mockPrivacyPolicy = {
    directory_visibility: "verified_only",
    show_email_in_directory: false,
    show_phone_in_directory: true,
  };

  const rawStudents = [
    {
      id: "s-1",
      registration_number: "EG/2027/0001",
      student_id: "STU-001",
      full_name: "Kasun Perera",
      name_with_initials: "K. Perera",
      email: "kasun@uni.edu",
      phone: "0771234567",
      district: "Colombo",
      school: "Royal College",
      department_id: "d-1",
      nic_normalized: "200112345678",
      date_of_birth: "2001-05-14",
      guardian_name: "Secret Parent",
      guardian_phone: "0779999999",
      custom_fields: {
        club: "Robotics",
        internal_flag: "scholarship_tier_1",
      },
      department: { code: "CE", name: "Computer Engineering" },
    },
  ];

  const portalAuthMod = loadTsModule("src/lib/auth/portal-auth.ts", {
    "next/navigation": { redirect: () => {} },
    "next/headers": { cookies: async () => new Map() },
    "@/lib/auth/permissions": {
      getAuthContext: async () => null,
      hasPermission: () => false,
    },
    "@/lib/supabase/server": { createClient: async () => ({}) },
    "@/lib/settings": {
      mergeAndValidateSetting: () => ({ value: mockPrivacyPolicy }),
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          if (table === "system_settings") {
            return {
              select: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { value: mockPrivacyPolicy }, error: null }) }),
              }),
            };
          }
          if (table === "departments") {
            return {
              select: () => ({
                eq: () => ({ order: async () => ({ data: [{ id: "d-1", code: "CE", name: "Computer Engineering" }], error: null }) }),
              }),
            };
          }
          if (table === "student_custom_field_definitions") {
            return {
              select: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [{ key: "club", label: "Club", is_visible_to_student: true }],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "students") {
            const chain = {
              eq: () => chain,
              order: () => chain,
              limit: () => chain,
              then: (resolve, reject) =>
                Promise.resolve({ data: rawStudents, error: null }).then(resolve, reject),
            };
            return { select: () => chain };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    },
  });

  const actor = {
    authSource: "student_session",
    sessionId: "sess-1",
    userId: "s-1",
    studentId: "s-1",
    profileId: null,
    registrationNumber: "EG/2027/0001",
    studentCode: "STU-001",
    fullName: "Kasun Perera",
    nameWithInitials: "K. Perera",
    email: "",
    avatarUrl: null,
    departmentId: "d-1",
    departmentName: "Computer Engineering",
    departmentCode: "CE",
    roles: ["student"],
    permissions: new Set(),
    isAdminOrRep: false,
    studentStatus: "active",
    verificationStatus: "verified",
  };

  const dirRes = await portalAuthMod.getPortalDirectoryEntries(actor, { query: "Robotics" });
  assert.equal(dirRes.entries.length, 1);
  const entry = dirRes.entries[0];
  assert.equal(entry.email, null, "show_email_in_directory=false must redact email");
  assert.equal(entry.phone, "0771234567");
  assert.equal("nic_normalized" in entry, false);
  assert.equal("date_of_birth" in entry, false);
  assert.equal("guardian_name" in entry, false);
  assert.equal("guardian_phone" in entry, false);
  assert.deepEqual(entry.visible_custom_fields, [{ key: "club", label: "Club", value: "Robotics" }]);

  // Hidden directory returns empty for students
  mockPrivacyPolicy = { ...mockPrivacyPolicy, directory_visibility: "hidden" };
  const hiddenRes = await portalAuthMod.getPortalDirectoryEntries(actor);
  assert.equal(hiddenRes.entries.length, 0);
  assert.equal(hiddenRes.privacyVisibility, "hidden");
});

// ============================================================================
// 5. Dynamic Portal Content, Department Targeting & Empty States
// ============================================================================

test("Portal module visibility, department targeting, PortalEmptyState, /api/portal/actions, and document downloads work securely", async () => {
  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const surveyInserts = [];

  const portalAuthMod = loadTsModule("src/lib/auth/portal-auth.ts", {
    "next/navigation": { redirect: () => {} },
    "next/headers": { cookies: async () => new Map() },
    "@/lib/auth/permissions": {
      getAuthContext: async () => null,
      hasPermission: (actor, perm) =>
        Boolean(actor && (actor.permissions?.has("*") || actor.permissions?.has(perm))),
    },
    "@/lib/supabase/server": { createClient: async () => ({}) },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
    "@/lib/settings": { mergeAndValidateSetting: () => ({ value: {} }) },
  });

  const studentActor = {
    authSource: "student_session",
    sessionId: "sess-1",
    userId: "stu-1",
    studentId: "stu-1",
    profileId: null,
    registrationNumber: "EG/2027/0001",
    studentCode: "STU-1",
    fullName: "Student One",
    nameWithInitials: "S. One",
    email: "",
    avatarUrl: null,
    departmentId: "dept-ce",
    departmentName: "CE",
    departmentCode: "CE",
    roles: ["student"],
    permissions: new Set(),
    isAdminOrRep: false,
    studentStatus: "active",
    verificationStatus: "verified",
  };

  const policy = {
    portal_maintenance_mode: false,
    maintenance_message: "",
    allow_unverified_announcements: true,
    allow_unverified_document_access: false,
    portal_modules: {
      events: { enabled: true, visibility: "read_only" },
      tasks: { enabled: false, visibility: "visible" },
      surveys: { enabled: true, visibility: "visible" },
    },
  };

  assert.equal(portalAuthMod.getPortalModuleState(policy, "events").isReadOnly, true);
  assert.equal(portalAuthMod.getPortalModuleState(policy, "tasks").isHidden, true);
  assert.equal(portalAuthMod.getPortalModuleState(policy, "announcements").visibility, "visible");

  const now = Date.now();
  assert.equal(
    portalAuthMod.isPortalContentVisible(
      { visibility_status: "published", target_department_id: "dept-ce", published_at: new Date(now - 1000).toISOString() },
      studentActor,
      now
    ),
    true
  );
  assert.equal(
    portalAuthMod.isPortalContentVisible(
      { visibility_status: "draft", target_department_id: null },
      studentActor,
      now
    ),
    false
  );
  assert.equal(
    portalAuthMod.isPortalContentVisible(
      { visibility_status: "published", target_department_id: "dept-ee" },
      studentActor,
      now
    ),
    false
  );
  assert.equal(
    portalAuthMod.isPortalContentVisible(
      { visibility_status: "published", expires_at: new Date(now - 1000).toISOString() },
      studentActor,
      now
    ),
    false
  );

  // PortalEmptyState contract
  const emptyStateSrc = readRepoFile("src/components/portal/portal-empty-state.tsx");
  assert.match(emptyStateSrc, /You're all caught up!/);

  // /api/portal/actions enforces portal_modules & anonymous survey privacy
  let currentPolicy = {
    ...policy,
    portal_modules: {
      events: { enabled: true, visibility: "read_only" },
      surveys: { enabled: true, visibility: "visible" },
    },
  };

  const actionsRoute = loadTsModule("src/app/api/portal/actions/route.ts", {
    "next/server": nextMock,
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
    "@/lib/auth/portal-auth": {
      ...portalAuthMod,
      getPortalActor: async () => studentActor,
    },
    "@/lib/settings": {
      getPortalPolicy: async () => currentPolicy,
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: (table) => {
          if (table === "surveys") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: "11111111-1111-4111-8111-111111111111",
                      status: "active",
                      closes_at: null,
                      is_anonymous: true,
                      allow_response_editing: false,
                      editable_by_roles: [],
                      target_department_id: "dept-ce",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "survey_questions") {
            return {
              select: () => ({
                eq: async () => ({
                  data: [
                    {
                      id: "22222222-2222-4222-8222-222222222222",
                      question_type: "text",
                      is_required: true,
                      options: [],
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          if (table === "survey_responses") {
            return {
              insert: async (rows) => {
                surveyInserts.push(rows);
                return { error: null };
              },
            };
          }
          throw new Error(`Unexpected table: ${table}`);
        },
      }),
    },
  });

  // Read-only events module blocks RSVP
  const readOnlyRes = await actionsRoute.POST(
    new Request("https://batchsphere.example/api/portal/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "rsvp_event",
        eventId: "11111111-1111-4111-8111-111111111111",
      }),
    })
  );
  assert.equal(readOnlyRes.status, 403);

  // Anonymous survey strips respondent_id and audit actor identity
  const anonSurveyRes = await actionsRoute.POST(
    new Request("https://batchsphere.example/api/portal/actions", {
      method: "POST",
      body: JSON.stringify({
        action: "submit_survey",
        surveyId: "11111111-1111-4111-8111-111111111111",
        answers: [
          {
            question_id: "22222222-2222-4222-8222-222222222222",
            answer: "Great session",
          },
        ],
      }),
    })
  );
  assert.equal(anonSurveyRes.status, 200);
  assert.equal(surveyInserts[0][0].respondent_id, null);
  assert.equal(auditLogs.at(-1).actorId, null);
  assert.equal(auditLogs.at(-1).studentActorId, null);

  // /api/documents/[id]/download supports bs_student_session and logs DOCUMENT_DOWNLOAD
  const docDownloadRoute = loadTsModule("src/app/api/documents/[id]/download/route.ts", {
    "next/server": nextMock,
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
        return { ok: true };
      },
    },
    "@/lib/auth/permissions": {
      getAuthContext: async () => null,
      hasPermission: () => false,
    },
    "@/lib/auth/student-session": {
      getStudentSession: async () => ({
        sessionId: "sess-1",
        studentId: "stu-1",
        profileId: null,
        registrationNumber: "EG/2027/0001",
        studentCode: "STU-1",
        fullName: "Student One",
        nameWithInitials: "S. One",
        email: null,
        departmentId: "dept-ce",
        departmentName: "CE",
        departmentCode: "CE",
        status: "active",
        verificationStatus: "verified",
      }),
    },
    "@/lib/auth/portal-auth": portalAuthMod,
    "@/lib/settings": {
      getPortalPolicy: async () => ({
        portal_maintenance_mode: false,
        allow_unverified_document_access: false,
        portal_modules: { documents: { enabled: true, visibility: "visible" } },
      }),
    },
    "@/lib/supabase/server": { createClient: async () => ({}) },
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "33333333-3333-4333-8333-333333333333",
                  file_path: "ce/syllabus.pdf",
                  file_name: "syllabus.pdf",
                  visibility: "verified_only",
                  department_id: "dept-ce",
                },
                error: null,
              }),
            }),
          }),
        }),
        storage: {
          from: () => ({
            createSignedUrl: async () => ({
              data: { signedUrl: "https://storage.example/signed" },
              error: null,
            }),
          }),
        },
      }),
    },
  });

  const dlRes = await docDownloadRoute.GET(
    new Request("https://batchsphere.example/api/documents/33333333-3333-4333-8333-333333333333/download"),
    { params: Promise.resolve({ id: "33333333-3333-4333-8333-333333333333" }) }
  );
  assert.equal(dlRes.status, 200);
  const dlBody = await dlRes.json();
  assert.equal(dlBody.signedUrl, "https://storage.example/signed");
  assert.equal(auditLogs.at(-1).action, "DOCUMENT_DOWNLOAD");
  assert.equal(auditLogs.at(-1).actorType, "student");
  assert.equal(auditLogs.at(-1).studentActorId, "stu-1");

  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;
});

// ============================================================================
// 6. Comprehensive Audit Logging & PII Redaction
// ============================================================================

test("recordAuditLog deeply redacts PII/secrets and GET /api/admin/audit-logs scopes Super Admin vs Rep", async () => {
  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;

  const insertedLogs = [];
  const auditMod = loadTsModule("src/lib/audit.ts", {
    "@/lib/supabase/admin": {
      createAdminClient: () => ({
        from: () => ({
          insert: async (row) => {
            insertedLogs.push(row);
            return { error: null };
          },
        }),
      }),
    },
  });

  await auditMod.recordAuditLog({
    actorId: "admin-1",
    action: "UPDATE_STUDENT",
    entityType: "student",
    oldValues: {
      full_name: "Student A",
      nic: "991234567V",
      nic_normalized: "991234567V",
      nested: {
        dob: "2000-01-01",
        date_of_birth: "2000-01-01",
        authToken: "tok-123",
      },
    },
    newValues: {
      password: "secret",
      items: [{ secret: "s1", cookie: "c1", authorization: "Bearer abc", safe: "ok" }],
    },
    metadata: {
      studentToken: "raw-token",
      note: "keep-this",
    },
  });

  assert.equal(insertedLogs.length, 1);
  const log = insertedLogs[0];
  assert.equal(log.old_values.full_name, "Student A");
  assert.equal(log.old_values.nic, "[REDACTED]");
  assert.equal(log.old_values.nic_normalized, "[REDACTED]");
  assert.equal(log.old_values.nested.dob, "[REDACTED]");
  assert.equal(log.old_values.nested.date_of_birth, "[REDACTED]");
  assert.equal(log.old_values.nested.authToken, "[REDACTED]");
  assert.equal(log.new_values.password, "[REDACTED]");
  assert.equal(log.new_values.items[0].secret, "[REDACTED]");
  assert.equal(log.new_values.items[0].cookie, "[REDACTED]");
  assert.equal(log.new_values.items[0].authorization, "[REDACTED]");
  assert.equal(log.new_values.items[0].safe, "ok");
  assert.equal(log.metadata.studentToken, "[REDACTED]");
  assert.equal(log.metadata.note, "keep-this");

  // GET /api/admin/audit-logs scoping
  const nextMock = createNextServerMock();
  let mockCtx = null;
  let capturedNotFilters = [];

  const auditRoute = loadTsModule("src/app/api/admin/audit-logs/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => mockCtx,
      hasPermission: (ctx, p) =>
        Boolean(ctx && (ctx.permissions.has("*") || ctx.permissions.has(p))),
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: () => {
          const chain = {
            select: () => chain,
            order: () => chain,
            not: (col, op, val) => {
              capturedNotFilters.push({ col, op, val });
              return chain;
            },
            eq: () => chain,
            or: () => chain,
            gte: () => chain,
            lte: () => chain,
            range: async () => ({ data: [], count: 0, error: null }),
          };
          return chain;
        },
      }),
    },
  });

  // Non-Super-Admin rep excludes security/rbac/auth_admin & restricted actions
  mockCtx = {
    userId: "rep-1",
    roles: ["main_representative"],
    permissions: new Set(["audit_logs.view"]),
  };
  capturedNotFilters = [];
  const repRes = await auditRoute.GET(
    new Request("https://batchsphere.example/api/admin/audit-logs")
  );
  assert.equal(repRes.status, 200);
  const repBody = await repRes.json();
  assert.equal(repBody.meta.isSuperAdmin, false);
  assert.equal(capturedNotFilters.length, 2);
  assert.equal(capturedNotFilters[0].col, "category");
  assert.match(capturedNotFilters[0].val, /security,rbac,auth_admin/);
  assert.equal(capturedNotFilters[1].col, "action");
  assert.match(capturedNotFilters[1].val, /ADMIN_LOGIN_DENIED/);

  // Super Admin sees all logs without exclusion filters
  mockCtx = {
    userId: "owner-1",
    roles: ["batch_owner"],
    permissions: new Set(["*"]),
  };
  capturedNotFilters = [];
  const ownerRes = await auditRoute.GET(
    new Request("https://batchsphere.example/api/admin/audit-logs")
  );
  assert.equal(ownerRes.status, 200);
  const ownerBody = await ownerRes.json();
  assert.equal(ownerBody.meta.isSuperAdmin, true);
  assert.equal(capturedNotFilters.length, 0);

  delete globalThis.__batchsphereRateLimitStore;
  delete globalThis.__batchsphereRateLimitLastPrune;
});

// ============================================================================
// 7. Midnight Aurora Motion, Theme Toggle & AppShell
// ============================================================================

test("ThemeToggle View Transitions circular reveal, globals.css reduced-motion, and AppShell Super Admin + dual logout contracts hold", () => {
  const themeToggleSrc = readRepoFile("src/components/ui/theme-toggle.tsx");
  assert.match(themeToggleSrc, /startViewTransition/);
  assert.match(themeToggleSrc, /--theme-toggle-x/);
  assert.match(themeToggleSrc, /--theme-toggle-y/);
  assert.match(themeToggleSrc, /--theme-toggle-r/);
  assert.match(themeToggleSrc, /prefers-reduced-motion: reduce/);

  const globalsCss = readRepoFile("src/app/globals.css");
  assert.match(globalsCss, /@keyframes aurora-theme-reveal/);
  assert.match(globalsCss, /::view-transition-new\(root\)/);
  assert.match(globalsCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(globalsCss, /\.aurora-logo-rise/);
  assert.match(globalsCss, /\.aurora-fade-up/);

  const appShellSrc = readRepoFile("src/components/layout/app-shell.tsx");
  assert.match(appShellSrc, /avatarUrl\?: string \| null/);
  assert.match(appShellSrc, /formatRoleLabel/);
  assert.match(appShellSrc, /Super Admin/);
  assert.match(appShellSrc, /\/api\/student-auth\/logout/);
  assert.match(appShellSrc, /\/api\/auth\/logout/);
});

// ============================================================================
// 8. Migration 026 Safety Invariants
// ============================================================================

test("Migration 026_student_auth_and_flexible_fields.sql enforces transaction, idempotency, search_path, grants, search_text & guard invariants", () => {
  const sql026 = readRepoFile("supabase/migrations/026_student_auth_and_flexible_fields.sql");

  assert.match(sql026, /^BEGIN;/m);
  assert.match(sql026, /^COMMIT;/m);

  assert.equal(
    /GRANT\s+(?:ALL|UPDATE)\b[^;]*\bpublic\.students\b/i.test(sql026),
    false,
    "026 must never grant ALL or UPDATE on public.students"
  );

  // Nullable email & idempotent indexes/tables
  assert.match(sql026, /ALTER TABLE public\.students[\s\S]*?ALTER COLUMN email DROP NOT NULL/);
  assert.match(sql026, /CREATE UNIQUE INDEX IF NOT EXISTS idx_students_student_id_unique/);
  assert.match(sql026, /CREATE UNIQUE INDEX IF NOT EXISTS idx_students_nic_normalized_unique/);
  assert.match(sql026, /CREATE INDEX IF NOT EXISTS idx_students_search_text_trgm/);
  assert.match(sql026, /CREATE TABLE IF NOT EXISTS public\.student_sessions/);
  assert.match(sql026, /CREATE TABLE IF NOT EXISTS public\.student_custom_field_definitions/);
  assert.match(sql026, /CREATE TABLE IF NOT EXISTS public\.student_import_mappings/);

  // student_sessions is strictly service_role only
  assert.match(sql026, /ALTER TABLE public\.student_sessions ENABLE ROW LEVEL SECURITY/);
  assert.match(sql026, /REVOKE ALL ON TABLE public\.student_sessions FROM PUBLIC, anon, authenticated/);
  assert.match(
    sql026,
    /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.student_sessions TO service_role/
  );

  // Functions use SET search_path = '' and REVOKE ALL FROM PUBLIC, anon, authenticated
  for (const fnName of ["sync_student_search_text", "guard_students_protected_columns"]) {
    const fnMatch = sql026.match(
      new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\([\\s\\S]*?\\$\\$;`)
    );
    assert.ok(fnMatch, `Function public.${fnName} must exist in 026`);
    assert.match(fnMatch[0], /SET search_path = ''/);
    assert.match(
      sql026,
      new RegExp(`REVOKE ALL ON FUNCTION public\\.${fnName}\\(\\) FROM PUBLIC, anon, authenticated`)
    );
  }

  // sync_student_search_text() must NOT include NEW.nic_normalized or NEW.date_of_birth
  const syncFn = sql026.match(
    /CREATE OR REPLACE FUNCTION public\.sync_student_search_text\(\)[\s\S]*?\$\$;/
  )[0];
  assert.equal(/NEW\.nic_normalized/.test(syncFn), false);
  assert.equal(/NEW\.date_of_birth/.test(syncFn), false);

  // guard_students_protected_columns() guards new identity & custom_fields columns
  const guardFn = sql026.match(
    /CREATE OR REPLACE FUNCTION public\.guard_students_protected_columns\(\)[\s\S]*?\$\$;/
  )[0];
  for (const col of ["student_id", "nic_normalized", "date_of_birth", "custom_fields"]) {
    assert.match(guardFn, new RegExp(`NEW\\.${col} IS DISTINCT FROM OLD\\.${col}`));
  }

  // Super Admin display name update
  assert.match(
    sql026,
    /UPDATE public\.roles\s+SET name = 'Super Admin'\s+WHERE slug = 'batch_owner'/
  );
});
