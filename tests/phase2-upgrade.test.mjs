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
      jsx: ts.JsxEmit.ReactJSX,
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
  class MockNextResponse {
    constructor(body, init = {}) {
      this.body = body;
      this.status = init.status ?? 200;
      this.headers = new Headers(init.headers ?? {});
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
  }
  return { NextResponse: MockNextResponse };
}

function makeAuthCtx(overrides = {}) {
  return {
    userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    email: "admin@synthetic.test",
    fullName: "Synthetic Admin",
    avatarUrl: null,
    roles: ["batch_owner"],
    permissions: new Set(["*"]),
    isAdminOrRep: true,
    studentId: null,
    assignedDepartmentId: null,
    assignedDepartment: null,
    isDepartmentScoped: false,
    ...overrides,
  };
}

function makeDeptRepCtx(deptId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", overrides = {}) {
  return makeAuthCtx({
    userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    email: "deptrep@synthetic.test",
    fullName: "Synthetic Dept Rep",
    roles: ["department_representative"],
    permissions: new Set([
      "admin.access",
      "students.view",
      "students.create",
      "students.edit",
      "students.import_export",
      "announcements.manage",
      "events.manage",
      "tasks.manage",
      "surveys.manage",
      "requests.manage",
      "academics.manage",
    ]),
    assignedDepartmentId: deptId,
    assignedDepartment: deptId
      ? { id: deptId, code: "CSE", name: "Computer Science & Engineering" }
      : null,
    isDepartmentScoped: true,
    ...overrides,
  });
}

function makeSilentConsole(fn) {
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
// 1. Google-Only Admin Login UI & Auth + requirePermission Redirects
// ============================================================================

test("1. Google-only admin login UI & requirePermission redirect contracts hold", async () => {
  const loginFormSrc = readRepoFile("src/components/auth/login-form.tsx");
  assert.equal(loginFormSrc.includes("signInWithPassword"), false);
  assert.equal(loginFormSrc.includes("login-email"), false);
  assert.equal(loginFormSrc.includes("login-password"), false);
  assert.match(loginFormSrc, /Continue with Google/);
  assert.match(loginFormSrc, /signInWithOAuth/);
  assert.match(loginFormSrc, /provider:\s*"google"/);

  const adminLoginFormSrc = readRepoFile("src/components/auth/admin-login-form.tsx");
  assert.equal(adminLoginFormSrc.includes("signInWithPassword"), false);
  assert.match(adminLoginFormSrc, /Continue with Google/);
  assert.match(adminLoginFormSrc, /provider:\s*"google"/);

  const studentLoginSrc = readRepoFile("src/components/auth/student-login-form.tsx");
  assert.match(studentLoginSrc, /name="identifier"/);
  assert.match(studentLoginSrc, /name="nic"/);
  assert.match(studentLoginSrc, /name="date_of_birth"/);
  assert.equal(studentLoginSrc.includes("signInWithOAuth"), false);
  assert.equal(studentLoginSrc.includes('type="password"'), false);

  // Execute requirePermission directly with mocked redirect
  const redirectError = (url) => {
    const err = new Error(`REDIRECT:${url}`);
    err.redirectUrl = url;
    return err;
  };

  let mockUser = null;
  let mockUserRoles = [];
  const permissionsMod = loadTsModule("src/lib/auth/permissions.ts", {
    "next/navigation": {
      redirect: (url) => {
        throw redirectError(url);
      },
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: mockUser } }) },
        from: (table) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => {
                if (table === "profiles") {
                  return {
                    data: mockUser
                      ? { full_name: "Test User", avatar_url: null, email: mockUser.email }
                      : null,
                    error: null,
                  };
                }
                return { data: null, error: null };
              },
              then: (resolve) =>
                resolve({
                  data: table === "user_roles" ? mockUserRoles : [],
                  error: null,
                }),
            }),
          }),
        }),
      }),
    },
  });

  await assert.rejects(
    () => permissionsMod.requirePermission("admin.access"),
    (err) => err.redirectUrl === "/admin/login"
  );

  mockUser = { id: "user-1", email: "rep@synthetic.test" };
  mockUserRoles = [
    {
      department_id: "dept-1",
      department: { id: "dept-1", code: "CSE", name: "Computer Science" },
      role: {
        slug: "department_representative",
        role_permissions: [
          { permission: { key: "admin.access" } },
          { permission: { key: "students.view" } },
        ],
      },
    },
  ];

  // Re-load module cleanly because getAuthContext uses React.cache (no-op in mock)
  await assert.rejects(
    () => permissionsMod.requirePermission("settings.manage"),
    (err) => err.redirectUrl === "/admin?error=unauthorized"
  );

  mockUserRoles = [
    {
      department_id: null,
      department: null,
      role: {
        slug: "student",
        role_permissions: [{ permission: { key: "portal.access" } }],
      },
    },
  ];
  await assert.rejects(
    () => permissionsMod.requirePermission("admin.access"),
    (err) => err.redirectUrl === "/portal?error=unauthorized"
  );

  mockUserRoles = [
    {
      department_id: null,
      department: null,
      role: { slug: "student", role_permissions: [] },
    },
  ];
  await assert.rejects(
    () => permissionsMod.requirePermission("admin.access"),
    (err) => err.redirectUrl === "/admin/login?error=unauthorized_admin"
  );
});

// ============================================================================
// 2. Admin Profile Routing & API (/admin/profile, PATCH /api/admin/profile)
// ============================================================================

test("2. Admin profile routing, AppShell mode-aware links, and PATCH /api/admin/profile security hold", async () => {
  const appShellSrc = readRepoFile("src/components/layout/app-shell.tsx");
  assert.match(
    appShellSrc,
    /mode === "admin" \|\| user\.isAdminOrRep \? "\/admin\/profile" : "\/portal\/profile"/
  );
  assert.match(
    appShellSrc,
    /mode === "admin" \? "\/admin\/notifications" : "\/portal\/notifications"/
  );

  const adminProfilePageSrc = readRepoFile("src/app/admin/profile/page.tsx");
  assert.match(adminProfilePageSrc, /requirePermission\("admin\.access"\)/);
  assert.equal(adminProfilePageSrc.includes("/portal/profile"), false);

  const adminProfileClientSrc = readRepoFile("src/components/admin/admin-profile-client.tsx");
  assert.match(adminProfileClientSrc, /fetch\("\/api\/admin\/profile"/);
  assert.match(adminProfileClientSrc, /triggerSuccessFeedback/);

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const updatedPayloads = [];
  let currentCtx = null;

  const profileRoute = loadTsModule("src/app/api/admin/profile/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => currentCtx,
      hasPermission: (ctx, key) => Boolean(ctx && (ctx.permissions.has("*") || ctx.permissions.has(key))),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
      },
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: currentCtx?.userId,
                  full_name: "Old Admin Name",
                  theme_preference: "dark",
                },
                error: null,
              }),
            }),
          }),
          update: (payload) => {
            updatedPayloads.push(payload);
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: {
                      id: currentCtx?.userId,
                      email: currentCtx?.email,
                      full_name: payload.full_name,
                      avatar_url: null,
                      theme_preference: payload.theme_preference ?? "dark",
                      notification_preferences: {},
                      created_at: "2026-01-01T00:00:00Z",
                      updated_at: "2026-01-02T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              }),
            };
          },
        }),
      }),
    },
  });

  // 401 unauthenticated
  const unauthRes = await profileRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/profile", {
      method: "PATCH",
      body: JSON.stringify({ full_name: "New Name" }),
    })
  );
  assert.equal(unauthRes.status, 401);

  // 403 missing admin.access
  currentCtx = makeAuthCtx({ permissions: new Set(["portal.access"]), roles: ["student"] });
  const forbiddenRes = await profileRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/profile", {
      method: "PATCH",
      body: JSON.stringify({ full_name: "New Name" }),
    })
  );
  assert.equal(forbiddenRes.status, 403);

  // 400 strict Zod rejects unknown keys
  currentCtx = makeAuthCtx();
  const strictFailRes = await profileRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/profile", {
      method: "PATCH",
      body: JSON.stringify({ full_name: "Valid Admin", email: "hacked@synthetic.test" }),
    })
  );
  assert.equal(strictFailRes.status, 400);

  // 200 valid update + audit log + no-store
  const okRes = await profileRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/profile", {
      method: "PATCH",
      body: JSON.stringify({ full_name: "Updated Batch Admin", theme_preference: "light" }),
    })
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("cache-control"), "no-store");
  const okBody = await okRes.json();
  assert.equal(okBody.ok, true);
  assert.equal(okBody.profile.full_name, "Updated Batch Admin");
  assert.equal(updatedPayloads[0].full_name, "Updated Batch Admin");
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, "UPDATE_ADMIN_PROFILE");
  assert.equal(auditLogs[0].category, "auth_admin");
});

// ============================================================================
// 3. Student Update Root-Cause Fix & CRUD
// ============================================================================

test("3. Student PATCH handles diff-only UI payload, nullableZScoreSchema, empty diff 200, and mapStudentDbError", async () => {
  const studentsMgrSrc = readRepoFile("src/components/admin/students-manager.tsx");
  assert.match(studentsMgrSrc, /const changedFields:\s*Record<string,\s*unknown>\s*=\s*\{\}/);
  assert.match(studentsMgrSrc, /id:\s*editingStudent\.id,\s*\.\.\.changedFields/);
  assert.match(studentsMgrSrc, /triggerSuccessFeedback/);

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const dbUpdates = [];
  let nextUpdateError = null;
  let existingStudent = {
    id: "11111111-1111-4111-8111-111111111111",
    registration_number: "EG/2099/0001",
    student_id: "STU-9001",
    index_number: "IDX-9001",
    name_with_initials: "S. D. Silva",
    full_name: "Synthetic Demo Silva",
    good_name: "Demo",
    email: "eg20990001@synthetic.test",
    nic_normalized: "200111122233",
    date_of_birth: "2001-04-12",
    gender: "Other",
    district: "Colombo",
    school: "Synthetic College",
    z_score: 1.85,
    phone: "0700000001",
    whatsapp: "0700000001",
    personal_email: "demo.personal@synthetic.test",
    guardian_name: "Guardian Demo",
    guardian_phone: "0700000002",
    department_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    status: "active",
    verification_status: "verified",
    bio: "",
    address: "100 Synthetic Rd",
    emergency_contact: "0700000003",
    custom_fields: { batch_club: "Robotics" },
  };

  const adminClientMock = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: existingStudent, error: null }),
        }),
      }),
      update: (payload) => {
        dbUpdates.push(payload);
        return {
          eq: () => ({
            select: () => ({
              single: async () => {
                if (nextUpdateError) {
                  return { data: null, error: nextUpdateError };
                }
                return { data: { ...existingStudent, ...payload }, error: null };
              },
            }),
          }),
        };
      },
    }),
  };

  const studentsRoute = loadTsModule("src/app/api/admin/students/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => makeAuthCtx(),
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () => adminClientMock,
    },
    "@/lib/supabase/admin": {
      createAdminClient: () => adminClientMock,
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
      },
    },
  });

  // 3a. Empty diff returns 200 without invoking DB update
  const noOpRes = await studentsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/students", {
      method: "PATCH",
      body: JSON.stringify({
        id: existingStudent.id,
        full_name: existingStudent.full_name,
        z_score: 1.85,
      }),
    })
  );
  assert.equal(noOpRes.status, 200);
  const noOpBody = await noOpRes.json();
  assert.equal(noOpBody.ok, true);
  assert.equal(dbUpdates.length, 0);

  // 3b. Empty string z_score preserves null (NOT 0!)
  const clearZRes = await studentsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/students", {
      method: "PATCH",
      body: JSON.stringify({
        id: existingStudent.id,
        z_score: "",
      }),
    })
  );
  assert.equal(clearZRes.status, 200);
  assert.equal(dbUpdates[0].z_score, null);
  assert.notEqual(dbUpdates[0].z_score, 0);

  // 3c. Out-of-range z_score (>= 100) rejected cleanly with 400
  const badZRes = await studentsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/students", {
      method: "PATCH",
      body: JSON.stringify({
        id: existingStudent.id,
        z_score: 100,
      }),
    })
  );
  assert.equal(badZRes.status, 400);

  // 3d. mapStudentDbError maps PG / PostgREST error codes safely with PII redaction
  const loggedDiagnostics = [];
  const origConsoleError = console.error;
  console.error = (...args) => loggedDiagnostics.push(JSON.stringify(args));
  try {
    const cases = [
      { code: "23505", message: "duplicate key value violates unique constraint", details: "Key (nic_normalized)=(200111122233) already exists.", expectedStatus: 409 },
      { code: "23503", message: "violates foreign key constraint", details: null, expectedStatus: 400 },
      { code: "23502", message: "null value in column", details: null, expectedStatus: 400 },
      { code: "23514", message: "check constraint", details: null, expectedStatus: 400 },
      { code: "22P02", message: "invalid input syntax", details: null, expectedStatus: 400 },
      { code: "22003", message: "numeric field overflow", details: null, expectedStatus: 400 },
      { code: "42501", message: "permission denied", details: null, expectedStatus: 403 },
      { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: null, expectedStatus: 404 },
    ];

    for (const tc of cases) {
      nextUpdateError = { code: tc.code, message: tc.message, details: tc.details, hint: null };
      const res = await studentsRoute.PATCH(
        new Request("https://batchsphere.example/api/admin/students", {
          method: "PATCH",
          body: JSON.stringify({ id: existingStudent.id, district: `Test-${tc.code}` }),
        })
      );
      assert.equal(res.status, tc.expectedStatus, `Expected ${tc.expectedStatus} for ${tc.code}`);
      const body = await res.json();
      assert.equal(body.error.includes("200111122233"), false);
    }
  } finally {
    console.error = origConsoleError;
  }

  const combinedLogs = loggedDiagnostics.join("\n");
  assert.equal(combinedLogs.includes("200111122233"), false);
  assert.match(combinedLogs, /\[REDACTED\]/);
});

// ============================================================================
// 4. Department Representative Immutability, Auto-Targeting & Cross-Dept Guard
// ============================================================================

test("4. Department scope helpers and API endpoints enforce Dept Rep isolation & auto-targeting", async () => {
  const deptScopeMod = loadTsModule("src/lib/auth/department-scope.ts");
  const deptA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const deptB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

  const superCtx = makeAuthCtx();
  assert.deepEqual(deptScopeMod.getDepartmentScope(superCtx), {
    scoped: false,
    departmentId: null,
    missingAssignment: false,
  });
  assert.deepEqual(deptScopeMod.enforceDepartmentScope(superCtx, deptB), {
    ok: true,
    departmentId: deptB,
  });
  assert.equal(deptScopeMod.canAccessDepartmentResource(superCtx, deptB), true);

  const unassignedRep = makeDeptRepCtx(null);
  assert.deepEqual(deptScopeMod.getDepartmentScope(unassignedRep), {
    scoped: true,
    departmentId: null,
    missingAssignment: true,
  });
  assert.equal(deptScopeMod.enforceDepartmentScope(unassignedRep, null).status, 403);
  assert.equal(deptScopeMod.canAccessDepartmentResource(unassignedRep, deptA), false);

  const assignedRep = makeDeptRepCtx(deptA);
  assert.deepEqual(deptScopeMod.enforceDepartmentScope(assignedRep, null), {
    ok: true,
    departmentId: deptA,
  });
  assert.deepEqual(deptScopeMod.enforceDepartmentScope(assignedRep, deptA), {
    ok: true,
    departmentId: deptA,
  });
  assert.equal(deptScopeMod.enforceDepartmentScope(assignedRep, deptB).status, 403);
  assert.equal(deptScopeMod.canAccessDepartmentResource(assignedRep, deptA), true);
  assert.equal(deptScopeMod.canAccessDepartmentResource(assignedRep, deptB), false);
  assert.equal(deptScopeMod.canAccessDepartmentResource(assignedRep, null), false);

  // Behavioral API checks for auto-targeting & cross-dept rejection across modules
  const nextMock = createNextServerMock();
  const insertedPayloads = [];
  let activeCtx = assignedRep;

  const makeModuleDbMock = (existingRecord) => ({
    from: (table) => ({
      insert: (payload) => {
        insertedPayloads.push({ table, payload });
        return {
          select: () => ({
            single: async () => ({
              data: { id: "99999999-9999-4999-8999-999999999999", ...payload },
              error: null,
            }),
          }),
        };
      },
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: existingRecord,
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          select: () => ({
            single: async () => ({ data: existingRecord, error: null }),
          }),
        }),
      }),
      delete: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
  });

  const announcementsRoute = loadTsModule("src/app/api/admin/announcements/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => activeCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () =>
        makeModuleDbMock({
          id: "12121212-1212-4121-8121-121212121212",
          visibility_status: "published",
          target_department_id: deptB,
          is_pinned: false,
        }),
    },
    "@/lib/audit": { recordAuditLog: async () => {} },
  });

  // Auto-targets deptA when target_department_id omitted
  const autoTargetRes = await announcementsRoute.POST(
    new Request("https://batchsphere.example/api/admin/announcements", {
      method: "POST",
      body: JSON.stringify({
        title: "Dept Notice",
        content: "Department scoped announcement body",
        category: "academic",
        priority: "normal",
        is_pinned: false,
      }),
    })
  );
  assert.equal(autoTargetRes.status, 201);
  assert.equal(insertedPayloads[0].payload.target_department_id, deptA);

  // Rejects cross-dept POST with 403
  const crossPostRes = await announcementsRoute.POST(
    new Request("https://batchsphere.example/api/admin/announcements", {
      method: "POST",
      body: JSON.stringify({
        title: "Cross Dept Notice",
        content: "Department scoped announcement body",
        category: "academic",
        priority: "normal",
        is_pinned: false,
        target_department_id: deptB,
      }),
    })
  );
  assert.equal(crossPostRes.status, 403);

  // Rejects cross-dept PATCH with 403
  const crossPatchRes = await announcementsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/announcements", {
      method: "PATCH",
      body: JSON.stringify({
        id: "12121212-1212-4121-8121-121212121212",
        visibility_status: "hidden",
      }),
    })
  );
  assert.equal(crossPatchRes.status, 403);

  // Cross-dept DELETE on events & tasks denied (403)
  const eventsRoute = loadTsModule("src/app/api/admin/events/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => activeCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () =>
        makeModuleDbMock({
          id: "34343434-3434-4343-8343-343434343434",
          title: "Other Dept Event",
          target_department_id: deptB,
        }),
    },
    "@/lib/audit": { recordAuditLog: async () => {} },
  });
  const crossEventDel = await eventsRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/events", {
      method: "DELETE",
      body: JSON.stringify({ id: "34343434-3434-4343-8343-343434343434" }),
    })
  );
  assert.equal(crossEventDel.status, 403);

  const tasksRoute = loadTsModule("src/app/api/admin/tasks/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => activeCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () =>
        makeModuleDbMock({
          id: "56565656-5656-4565-8565-565656565656",
          title: "Other Dept Task",
          target_department_id: deptB,
          module: { department_id: deptB },
        }),
    },
    "@/lib/audit": { recordAuditLog: async () => {} },
  });
  const crossTaskPatch = await tasksRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/tasks", {
      method: "PATCH",
      body: JSON.stringify({
        id: "56565656-5656-4565-8565-565656565656",
        visibility_status: "hidden",
      }),
    })
  );
  assert.equal(crossTaskPatch.status, 403);

  const requestsRoute = loadTsModule("src/app/api/admin/requests/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => activeCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () =>
        makeModuleDbMock({
          id: "78787878-7878-4787-8787-787878787878",
          status: "pending",
          admin_notes: null,
          student: { department_id: deptB },
        }),
    },
    "@/lib/audit": { recordAuditLog: async () => {} },
  });
  const crossReqPatch = await requestsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/requests", {
      method: "PATCH",
      body: JSON.stringify({
        id: "78787878-7878-4787-8787-787878787878",
        status: "approved",
      }),
    })
  );
  assert.equal(crossReqPatch.status, 403);

  // surveys-admin.tsx locks targetDepartmentId when isDepartmentScoped
  const surveysAdminSrc = readRepoFile("src/components/admin/surveys-admin.tsx");
  assert.match(surveysAdminSrc, /isDepartmentScoped\s*\?\s*assignedDepartmentId\s*\?\?\s*""/);

  // POST /api/admin/representatives requires active department_id for department_representative
  const repRoute = loadTsModule("src/app/api/admin/representatives/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => makeAuthCtx(),
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: (table) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => {
                if (table === "roles") {
                  return {
                    data: {
                      id: "11111111-1111-4111-8111-111111111111",
                      slug: "department_representative",
                      name: "Department Representative",
                    },
                    error: null,
                  };
                }
                if (table === "departments") {
                  return { data: { id: deptA, is_active: false }, error: null };
                }
                return { data: null, error: null };
              },
            }),
          }),
        }),
      }),
    },
    "@/lib/audit": { recordAuditLog: async () => {} },
  });

  const missingDeptRes = await repRoute.POST(
    new Request("https://batchsphere.example/api/admin/representatives", {
      method: "POST",
      body: JSON.stringify({
        profile_id: "22222222-2222-4222-8222-222222222222",
        role_id: "11111111-1111-4111-8111-111111111111",
      }),
    })
  );
  assert.equal(missingDeptRes.status, 400);

  const inactiveDeptRes = await repRoute.POST(
    new Request("https://batchsphere.example/api/admin/representatives", {
      method: "POST",
      body: JSON.stringify({
        profile_id: "22222222-2222-4222-8222-222222222222",
        role_id: "11111111-1111-4111-8111-111111111111",
        department_id: deptA,
      }),
    })
  );
  assert.equal(inactiveDeptRes.status, 400);
});

// ============================================================================
// 5. Super Admin Deletion Protection
// ============================================================================

test("5. Super Admin deletion protection enforced in UI, DELETE /api/admin/representatives, and 027 SQL trigger", async () => {
  const repMgrSrc = readRepoFile("src/components/admin/representatives-manager.tsx");
  assert.match(repMgrSrc, /const isOwnerRow = a\.role\?\.slug === "batch_owner"/);
  assert.match(repMgrSrc, /const canRevoke = !isOwnerRow/);
  assert.match(repMgrSrc, /Protected/);

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let targetAssignment = {
    id: "99999999-9999-4999-8999-999999999999",
    profile_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    role_id: "11111111-1111-4111-8111-111111111111",
    department_id: null,
    role: { slug: "batch_owner", name: "Super Admin", hierarchy_level: 1 },
  };
  const selfRoleId = "33333333-3333-4333-8333-333333333333";
  let ownRoles = [
    { id: selfRoleId, role: { slug: "main_representative", hierarchy_level: 2 } },
  ];

  const repRoute = loadTsModule("src/app/api/admin/representatives/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => makeAuthCtx({ userId: actorId }),
      hasPermission: () => true,
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        from: () => ({
          select: (cols) => ({
            eq: () => {
              if (cols.includes("profile_id, role_id")) {
                return {
                  maybeSingle: async () => ({ data: targetAssignment, error: null }),
                };
              }
              return Promise.resolve({ data: ownRoles, error: null });
            },
          }),
          delete: () => ({
            eq: async () => {
              throw new Error("delete should not execute on protected assignment");
            },
          }),
        }),
      }),
    },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
      },
    },
  });

  // Cannot revoke any batch_owner assignment
  const ownerDelRes = await repRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/representatives", {
      method: "DELETE",
      body: JSON.stringify({ id: targetAssignment.id }),
    })
  );
  assert.equal(ownerDelRes.status, 403);
  assert.equal(auditLogs[0].action, "REVOKE_ROLE_DENIED");
  assert.equal(auditLogs[0].metadata.reason, "super_admin_protected");

  // Cannot self-revoke own highest-level governance assignment
  targetAssignment = {
    id: selfRoleId,
    profile_id: actorId,
    role_id: "22222222-2222-4222-8222-222222222222",
    department_id: null,
    role: { slug: "main_representative", name: "Main Representative", hierarchy_level: 2 },
  };
  const selfDelRes = await repRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/representatives", {
      method: "DELETE",
      body: JSON.stringify({ id: selfRoleId }),
    })
  );
  assert.equal(selfDelRes.status, 403);
  assert.equal(auditLogs[1].action, "REVOKE_ROLE_DENIED");
  assert.equal(auditLogs[1].metadata.reason, "self_highest_governance_protected");
});

// ============================================================================
// 6. Portal-Transfer Permission (portal.access)
// ============================================================================

test("6. AppShell guards Switch to Student Portal behind Super Admin or portal.access, seeded without auto-grant", () => {
  const appShellSrc = readRepoFile("src/components/layout/app-shell.tsx");
  assert.match(
    appShellSrc,
    /const canSwitchPortal =\s*mode === "admin"\s*\?\s*isSuperAdmin\(user\.roles\) \|\| permSet\.has\("portal\.access"\)\s*:\s*user\.isAdminOrRep/
  );
  assert.match(appShellSrc, /\{canSwitchPortal && \(/);

  const sql027 = readRepoFile("supabase/migrations/027_phase2_rbac_themes_hardening.sql");
  assert.match(sql027, /INSERT INTO public\.permissions[\s\S]*?'portal\.access'/);
  assert.equal(sql027.includes("INSERT INTO public.role_permissions"), false);
});

// ============================================================================
// 7. Departments, Modules & Academic Years CRUD
// ============================================================================

test("7. /api/admin/academics enforces Dept Rep restrictions, 409 reference guards, is_current clearing, and UI CRUD", async () => {
  const academicsMgrSrc = readRepoFile("src/components/admin/academics-manager.tsx");
  assert.match(academicsMgrSrc, /method:\s*"PATCH"/);
  assert.match(academicsMgrSrc, /method:\s*"DELETE"/);
  assert.match(academicsMgrSrc, /Mark Inactive Instead/);
  assert.match(academicsMgrSrc, /triggerSuccessFeedback/);

  const nextMock = createNextServerMock();
  const auditLogs = [];
  const clearedCurrentCalls = [];
  let activeCtx = makeDeptRepCtx();
  let referencedTable = null;

  const makeAcademicsClient = () => ({
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === "departments") {
              return {
                data: {
                  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                  code: "CSE",
                  name: "Computer Science",
                  capacity: 100,
                  hod_name: null,
                  description: "",
                  is_active: true,
                },
                error: null,
              };
            }
            if (table === "modules") {
              return {
                data: {
                  id: "11111111-1111-4111-8111-111111111111",
                  code: "CS101",
                  title: "Intro",
                  credits: 3,
                  semester_id: null,
                  department_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
                  is_core: true,
                  description: "",
                },
                error: null,
              };
            }
            if (table === "academic_years") {
              return {
                data: {
                  id: "22222222-2222-4222-8222-222222222222",
                  name: "2026/2027",
                  start_date: "2026-01-01",
                  end_date: "2026-12-31",
                  is_current: false,
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          limit: async () => ({
            data: referencedTable === table ? [{ id: "ref-1" }] : [],
            error: null,
          }),
        }),
      }),
      update: (payload) => {
        if (table === "academic_years" && payload.is_current === false) {
          clearedCurrentCalls.push(payload);
        }
        return {
          neq: () => ({
            eq: async () => ({ error: null }),
          }),
          eq: () => ({
            select: () => ({
              single: async () => ({
                data: { id: "22222222-2222-4222-8222-222222222222", ...payload },
                error: null,
              }),
            }),
          }),
        };
      },
      delete: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
  });

  const academicsRoute = loadTsModule("src/app/api/admin/academics/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => activeCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": { createClient: async () => makeAcademicsClient() },
    "@/lib/supabase/admin": { createAdminClient: () => makeAcademicsClient() },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
      },
    },
  });

  // Dept Rep blocked from departments & academic_years (403)
  const deptPatchDenied = await academicsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "department",
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "Renamed",
      }),
    })
  );
  assert.equal(deptPatchDenied.status, 403);

  const yearDelDenied = await academicsRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "DELETE",
      body: JSON.stringify({
        kind: "academic_year",
        id: "22222222-2222-4222-8222-222222222222",
      }),
    })
  );
  assert.equal(yearDelDenied.status, 403);

  // Dept Rep blocked from editing another department's module (403)
  const modPatchDenied = await academicsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "module",
        id: "11111111-1111-4111-8111-111111111111",
        title: "Hacked Module",
      }),
    })
  );
  assert.equal(modPatchDenied.status, 403);

  // Super Admin reference-integrity 409 delete guards
  activeCtx = makeAuthCtx();
  referencedTable = "students";
  const deptConflictRes = await academicsRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "DELETE",
      body: JSON.stringify({
        kind: "department",
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      }),
    })
  );
  assert.equal(deptConflictRes.status, 409);

  referencedTable = "enrolments";
  const modConflictRes = await academicsRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "DELETE",
      body: JSON.stringify({
        kind: "module",
        id: "11111111-1111-4111-8111-111111111111",
      }),
    })
  );
  assert.equal(modConflictRes.status, 409);

  referencedTable = "semesters";
  const yearConflictRes = await academicsRoute.DELETE(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "DELETE",
      body: JSON.stringify({
        kind: "academic_year",
        id: "22222222-2222-4222-8222-222222222222",
      }),
    })
  );
  assert.equal(yearConflictRes.status, 409);

  // Academic year is_current: true clears other rows first
  const setCurrentRes = await academicsRoute.PATCH(
    new Request("https://batchsphere.example/api/admin/academics", {
      method: "PATCH",
      body: JSON.stringify({
        kind: "academic_year",
        id: "22222222-2222-4222-8222-222222222222",
        is_current: true,
      }),
    })
  );
  assert.equal(setCurrentRes.status, 200);
  assert.equal(clearedCurrentCalls.length, 1);
  assert.equal(clearedCurrentCalls[0].is_current, false);
});

// ============================================================================
// 8. 7-Theme Catalog, Authorization & Persistence
// ============================================================================

test("8. 7-theme catalog, settings clamping, CSS palettes, ThemeProvider, and SettingsManager hold", () => {
  const catalogMod = loadTsModule("src/lib/themes/catalog.ts");
  const expectedThemes = [
    "midnight-aurora",
    "ocean-depth",
    "emerald-night",
    "royal-violet",
    "arctic-light",
    "graphite",
    "sunset-glow",
  ];
  assert.deepEqual([...catalogMod.THEME_IDS], expectedThemes);
  assert.equal(catalogMod.DEFAULT_THEME_ID, "midnight-aurora");
  assert.equal(catalogMod.THEME_CATALOG.length, 7);
  assert.equal(catalogMod.isValidThemeId("ocean-depth"), true);
  assert.equal(catalogMod.isValidThemeId("invalid-theme"), false);
  assert.equal(catalogMod.getThemeDefinition("unknown").id, "midnight-aurora");
  assert.equal(catalogMod.getThemeDefinition("arctic-light").modeHint, "light");

  const settingsMod = loadTsModule("src/lib/settings.ts", {
    "@/lib/supabase/server": { createClient: async () => ({}) },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
  });
  const defaultThemeSettings = settingsMod.pickThemeSettings(undefined);
  assert.equal(defaultThemeSettings.themePalette, "midnight-aurora");
  assert.deepEqual(defaultThemeSettings.enabledThemes, expectedThemes);

  const clampedThemeSettings = settingsMod.pickThemeSettings({
    app_name: "BatchSphere",
    batch_name: "Batch 27",
    university_name: "Univ",
    academic_year: "2026",
    tagline: "Tagline",
    logo_url: null,
    default_theme: "dark",
    theme_palette: "sunset-glow",
    enabled_themes: ["midnight-aurora", "ocean-depth"],
    student_enabled_themes: ["midnight-aurora", "sunset-glow"],
  });
  assert.equal(clampedThemeSettings.themePalette, "midnight-aurora");
  assert.deepEqual(clampedThemeSettings.enabledThemes, ["midnight-aurora", "ocean-depth"]);
  assert.deepEqual(clampedThemeSettings.studentEnabledThemes, ["midnight-aurora"]);

  const globalsCss = readRepoFile("src/app/globals.css");
  for (const themeId of expectedThemes) {
    assert.match(globalsCss, new RegExp(`:root\\[data-theme="${themeId}"\\]`));
    assert.match(globalsCss, new RegExp(`html\\.dark\\[data-theme="${themeId}"\\]`));
  }

  const themeProviderSrc = readRepoFile("src/components/theme-provider.tsx");
  assert.match(themeProviderSrc, /studentEnabledThemes/);
  assert.match(themeProviderSrc, /clampPalette/);
  assert.match(themeProviderSrc, /document\.documentElement\.dataset\.theme/);

  const themeToggleSrc = readRepoFile("src/components/ui/theme-toggle.tsx");
  assert.match(themeToggleSrc, /useThemePalette/);
  assert.match(themeToggleSrc, /Select theme palette/);

  const settingsMgrSrc = readRepoFile("src/components/admin/settings-manager.tsx");
  assert.match(settingsMgrSrc, /THEME_CATALOG/);
  assert.match(settingsMgrSrc, /fetch\("\/api\/admin\/settings"/);
  assert.match(settingsMgrSrc, /triggerSuccessFeedback/);
});

// ============================================================================
// 9. Coordination Calendar Upgrade & Permissions
// ============================================================================

test("9. Coordination Calendar supports all_day, department targeting, search/filters, and /api/admin/events routing", () => {
  const aggMod = loadTsModule("src/lib/calendar/aggregator.ts");
  const deptA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const items = aggMod.aggregateCoordinationCalendarItems({
    events: [
      {
        id: "ev-1",
        title: "Orientation Day",
        description: "Full day orientation",
        event_type: "meeting",
        location: "Main Hall",
        meeting_url: null,
        start_time: "2026-06-15T00:00:00Z",
        end_time: "2026-06-15T23:59:59Z",
        all_day: true,
        status: "upcoming",
        target_department_id: deptA,
      },
    ],
    surveys: [],
    announcements: [],
    tasks: [
      {
        id: "tk-1",
        title: "Lab Report Due",
        description: "Submit report",
        priority: "high",
        due_date: "2026-06-16T12:00:00Z",
        visibility_status: "published",
        target_department_id: deptA,
      },
    ],
    deptById: new Map([[deptA, { id: deptA, code: "CSE", name: "Computer Science" }]]),
    timeZone: "Asia/Colombo",
    now: new Date("2026-06-10T00:00:00Z"),
  });

  assert.equal(items.length, 2);
  const evItem = items.find((i) => i.sourceType === "event");
  assert.equal(evItem.allDay, true);
  assert.equal(evItem.targetDepartmentId, deptA);
  assert.equal(evItem.targetDepartmentCode, "CSE");

  const calClientSrc = readRepoFile("src/components/admin/coordination-calendar.tsx");
  assert.match(calClientSrc, /fetch\("\/api\/admin\/events"/);
  assert.equal(/\.from\("events"\)\.(insert|update)\(/.test(calClientSrc), false);
  assert.match(calClientSrc, /target_department_id/);
  assert.match(calClientSrc, /all_day/);
  assert.match(calClientSrc, /searchQuery/);
  assert.match(calClientSrc, /departmentFilter/);
  assert.match(calClientSrc, /"past"/);
  assert.match(calClientSrc, /"upcoming"/);

  const calPageSrc = readRepoFile("src/app/admin/calendar/page.tsx");
  assert.match(calPageSrc, /unassignedDeptRep/);
  assert.match(calPageSrc, /isDepartmentScoped/);
});

// ============================================================================
// 10. CSV Data Integrity Fixtures (Synthetic PII-Free Data)
// ============================================================================

test("10. CSV data integrity: reordered columns, non-destructive empty cells, multi-student conflicts, invalid dates, Dept Rep scope, and rollback", async () => {
  const deptA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const deptB = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

  const mapperMod = loadTsModule("src/lib/import/column-mapper.ts");
  const csvValidatorMod = loadTsModule("src/lib/import/csv-students.ts", {
    "@/lib/import/column-mapper": mapperMod,
  });

  // Synthetic reordered CSV fixture with missing optional columns & invalid calendar date
  const reorderedRawRows = [
    {
      "Phone": "0700001001",
      "Full Name": "Synthetic Student One",
      "Reg No": "EG/2099/0001",
      "DOB": "2001-05-14",
      "NIC": "200113400001",
      "Dept Code": "CSE",
    },
    {
      "Phone": "0700001002",
      "Full Name": "Synthetic Invalid Date",
      "Reg No": "EG/2099/0002",
      "DOB": "2025-02-30",
      "NIC": "200113400002",
      "Dept Code": "CSE",
    },
  ];
  const autoMap = mapperMod.autoDetectColumnMappings(Object.keys(reorderedRawRows[0]), [
    { key: "club", label: "Club", field_type: "text", is_required: false },
  ]);
  assert.equal(autoMap.mapping["Reg No"], "registration_number");
  assert.equal(autoMap.mapping["Full Name"], "full_name");
  assert.equal(autoMap.mapping["DOB"], "date_of_birth");
  assert.equal(autoMap.mapping["NIC"], "nic");

  const mapped = mapperMod.applyColumnMapping(reorderedRawRows, autoMap.mapping, []);
  const validated = csvValidatorMod.validateStudentImportRows(
    mapped.rows.map((r) => r.record),
    new Set(),
    new Set(),
    new Set(),
    new Set(["CSE"]),
    { existingNics: new Set(), existingStudentIds: new Set() }
  );
  assert.equal(validated.validRows.length, 1);
  assert.equal(validated.errors.length, 1);
  assert.match(validated.errors[0].message, /date/i);

  // Behavioral tests on /api/students/import/preview and /api/students/import
  const nextMock = createNextServerMock();
  const auditLogs = [];
  const batchRecords = [];
  const updatedRows = [];
  const deletedIds = [];
  const restoredSnapshots = [];
  let currentCtx = makeAuthCtx();
  let failOnSecondUpdate = false;
  let updateAttemptCount = 0;

  const studentA = {
    id: "aaaa0001-0001-4001-8001-000000000001",
    registration_number: "EG/2099/0101",
    student_id: "STU-2099-0101",
    index_number: "IDX-101",
    name_with_initials: "S. A. One",
    full_name: "Synthetic Student A",
    good_name: "Alpha",
    email: "alpha@synthetic.test",
    personal_email: "alpha.personal@synthetic.test",
    nic_normalized: "200150000001",
    date_of_birth: "2001-03-10",
    gender: "Female",
    district: "Kandy",
    school: "Existing Synthetic High",
    z_score: 1.92,
    phone: "0700000101",
    whatsapp: "0700000101",
    address: "10 Alpha Lane",
    guardian_name: "Guardian Alpha",
    guardian_phone: "0700000199",
    department_id: deptA,
    status: "active",
    custom_fields: { existing_note: "KeepMe", club: "Chess" },
  };
  const studentB = {
    id: "bbbb0002-0002-4002-8002-000000000002",
    registration_number: "EG/2099/0102",
    student_id: "STU-2099-0102",
    index_number: "IDX-102",
    name_with_initials: "S. B. Two",
    full_name: "Synthetic Student B",
    good_name: "Beta",
    email: "beta@synthetic.test",
    personal_email: null,
    nic_normalized: "200150000002",
    date_of_birth: "2001-06-20",
    gender: "Male",
    district: "Galle",
    school: "Beta College",
    z_score: 1.75,
    phone: "0700000102",
    whatsapp: null,
    address: null,
    guardian_name: null,
    guardian_phone: null,
    department_id: deptB,
    status: "active",
    custom_fields: {},
  };
  const allDbStudents = [studentA, studentB];

  const makeImportClient = () => ({
    from: (table) => {
      if (table === "departments") {
        return {
          select: async () => ({
            data: [
              { id: deptA, code: "CSE" },
              { id: deptB, code: "ECE" },
            ],
            error: null,
          }),
        };
      }
      if (table === "student_custom_field_definitions") {
        return {
          select: () => ({
            order: async () => ({
              data: [{ key: "club", label: "Club", field_type: "text", is_required: false }],
              error: null,
            }),
          }),
        };
      }
      if (table === "student_import_batches") {
        return {
          insert: async (row) => {
            batchRecords.push(row);
            return { error: null };
          },
        };
      }
      if (table === "students") {
        return {
          select: () => ({
            in: async (col, values) => {
              const set = new Set(values.map((v) => String(v).toUpperCase()));
              const matches = allDbStudents.filter((s) => {
                const val = s[col];
                return val != null && set.has(String(val).toUpperCase());
              });
              return { data: matches, error: null };
            },
          }),
          insert: (rows) => ({
            select: async () => ({
              data: rows.map((_, i) => ({ id: `new-stu-${i + 1}` })),
              error: null,
            }),
          }),
          update: (payload) => ({
            eq: async (_col, id) => {
              updateAttemptCount += 1;
              if (failOnSecondUpdate && updateAttemptCount === 2) {
                return { error: { code: "50000", message: "Simulated mid-batch DB failure" } };
              }
              if (payload.full_name === studentA.full_name && payload.district === studentA.district) {
                restoredSnapshots.push({ id, payload });
              } else {
                updatedRows.push({ id, payload });
              }
              return { error: null };
            },
          }),
          delete: () => ({
            in: async (_col, ids) => {
              deletedIds.push(...ids);
              return { error: null };
            },
          }),
        };
      }
      return {};
    },
  });

  const previewRoute = loadTsModule("src/app/api/students/import/preview/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => currentCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": { createClient: async () => makeImportClient() },
  });

  const importRoute = loadTsModule("src/app/api/students/import/route.ts", {
    "next/server": nextMock,
    "@/lib/auth/permissions": {
      getAuthContext: async () => currentCtx,
      hasPermission: () => true,
    },
    "@/lib/supabase/server": { createClient: async () => makeImportClient() },
    "@/lib/supabase/admin": { createAdminClient: () => makeImportClient() },
    "@/lib/audit": {
      recordAuditLog: async (entry) => {
        auditLogs.push(entry);
      },
    },
  });

  // 10a. Ambiguous multi-student identifier conflict (reg=A, nic=B) blocked as error in preview & import
  const conflictPreviewRes = await previewRoute.POST(
    new Request("https://batchsphere.example/api/students/import/preview", {
      method: "POST",
      body: JSON.stringify({
        filename: "conflict.csv",
        rows: [
          {
            registration_number: studentA.registration_number,
            full_name: "Conflict Row",
            nic_normalized: studentB.nic_normalized,
            department_code: "CSE",
          },
        ],
      }),
    })
  );
  assert.equal(conflictPreviewRes.status, 200);
  const conflictPreviewBody = await conflictPreviewRes.json();
  const conflictErrRows = conflictPreviewBody.rows.filter((r) => r.action === "error");
  assert.equal(conflictErrRows.length, 1);
  assert.match(conflictErrRows[0].message, /Identifier conflict/i);

  const conflictImportRes = await importRoute.POST(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({
        filename: "conflict.csv",
        confirmOverwrite: false,
        rows: [
          {
            registration_number: studentA.registration_number,
            full_name: "Conflict Row",
            nic_normalized: studentB.nic_normalized,
            department_code: "CSE",
          },
        ],
      }),
    })
  );
  assert.equal(conflictImportRes.status, 200);
  const conflictImportBody = await conflictImportRes.json();
  assert.equal(conflictImportBody.updated, 0);
  assert.equal(conflictImportBody.errors.length, 1);
  assert.match(conflictImportBody.errors[0].message, /Identifier conflict/i);

  // 10b. Empty cells do NOT overwrite existing non-empty student data & missing students never deleted
  const mergeRes = await importRoute.POST(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({
        filename: "merge.csv",
        confirmOverwrite: true,
        mapping: {
          "Reg No": "registration_number",
          "Full Name": "full_name",
          "Phone": "phone",
          "District": "district",
          "Status": "status",
          "Club": "custom:club",
        },
        rows: [
          {
            "Reg No": studentA.registration_number,
            "Full Name": studentA.full_name,
            "Phone": "",
            "District": "Matara",
            "Status": "",
            "Club": "",
          },
        ],
      }),
    })
  );
  assert.equal(mergeRes.status, 200);
  const mergeBody = await mergeRes.json();
  assert.equal(mergeBody.updated, 1);
  assert.equal(mergeBody.nonDestructive, true);
  assert.equal(deletedIds.length, 0);
  assert.equal(updatedRows[0].payload.district, "Matara");
  assert.equal("phone" in updatedRows[0].payload, false);
  assert.equal("status" in updatedRows[0].payload, false);
  assert.equal("custom_fields" in updatedRows[0].payload, false);

  // 10c. Dept Rep scope enforced on preview & import
  currentCtx = makeDeptRepCtx(null);
  const unassignedImportRes = await importRoute.POST(
    new Request("https://batchsphere.example/api/students/import", {
      method: "POST",
      body: JSON.stringify({
        filename: "unassigned.csv",
        rows: [{ registration_number: "EG/2099/0999", full_name: "New Student" }],
      }),
    })
  );
  assert.equal(unassignedImportRes.status, 403);

  currentCtx = makeDeptRepCtx(deptA);
  const crossDeptImportRes = await previewRoute.POST(
    new Request("https://batchsphere.example/api/students/import/preview", {
      method: "POST",
      body: JSON.stringify({
        filename: "cross-dept.csv",
        rows: [
          {
            registration_number: "EG/2099/0888",
            full_name: "Cross Dept Student",
            department_code: "ECE",
          },
        ],
      }),
    })
  );
  assert.equal(crossDeptImportRes.status, 200);
  const crossDeptPreviewBody = await crossDeptImportRes.json();
  const crossDeptErrRows = crossDeptPreviewBody.rows.filter((r) => r.action === "error");
  assert.equal(crossDeptErrRows.length, 1);
  assert.match(crossDeptErrRows[0].message, /another department/i);

  // 10d. Rollback on partial failure deletes newly inserted rows and restores updated snapshots
  currentCtx = makeAuthCtx();
  failOnSecondUpdate = true;
  updateAttemptCount = 0;
  await makeSilentConsole(async () => {
    const rollbackRes = await importRoute.POST(
      new Request("https://batchsphere.example/api/students/import", {
        method: "POST",
        body: JSON.stringify({
          filename: "rollback.csv",
          confirmOverwrite: true,
          rows: [
            {
              registration_number: "EG/2099/0777",
              full_name: "Synthetic New Before Fail",
              department_code: "CSE",
            },
            {
              registration_number: studentA.registration_number,
              full_name: studentA.full_name,
              district: "Gampaha",
            },
            {
              registration_number: studentB.registration_number,
              full_name: studentB.full_name,
              district: "Jaffna",
            },
          ],
        }),
      })
    );
    assert.equal(rollbackRes.status, 500);
  })();

  assert.deepEqual(deletedIds, ["new-stu-1"]);
  assert.equal(restoredSnapshots.length, 1);
  assert.equal(restoredSnapshots[0].id, studentA.id);
  assert.equal(batchRecords[batchRecords.length - 1].status, "rolled_back");
});

// ============================================================================
// 11 & 12. Global Success Feedback System & Root Loading Experience
// ============================================================================

test("11 & 12. SuccessFeedback deduplication, RootLayout mount, res.ok wiring, and smooth root login entrance hold", () => {
  const feedbackSrc = readRepoFile("src/components/ui/success-feedback.tsx");
  assert.match(feedbackSrc, /role="status"/);
  assert.match(feedbackSrc, /aria-live="polite"/);
  assert.match(feedbackSrc, /<Dialog/);
  assert.match(feedbackSrc, /onOpenChange=\{\(open\)/);
  assert.match(feedbackSrc, /prefers-reduced-motion: reduce/);

  // Behavioral test of triggerSuccessFeedback 600ms deduplication
  const events = [];
  const origWindow = globalThis.window;
  globalThis.window = {
    dispatchEvent: (ev) => events.push(ev),
  };
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  try {
    const sfMod = loadTsModule("src/components/ui/success-feedback.tsx", {
      react: nodeRequire("react"),
      "lucide-react": { X: () => null },
      "@/lib/utils": { cn: (...args) => args.filter(Boolean).join(" ") },
    });
    sfMod.triggerSuccessFeedback({ title: "Saved", description: "Record updated" });
    sfMod.triggerSuccessFeedback({ title: "Saved", description: "Record updated" }); // deduped within 600ms
    sfMod.triggerSuccessFeedback({ title: "   " }); // ignored empty title
    sfMod.triggerSuccessFeedback({ title: "Deleted", description: "Record removed" });
    sfMod.triggerDeclineFeedback({
      title: "Verification Declined",
      description: "The student verification request was rejected.",
    });
    assert.equal(events.length, 3);
    assert.equal(events[0].detail.title, "Saved");
    assert.equal(events[1].detail.title, "Deleted");
    assert.equal(events[2].detail.variant, "decline");
    assert.equal(events[2].detail.title, "Verification Declined");
  } finally {
    globalThis.window = origWindow;
  }
  assert.match(feedbackSrc, /<DialogContent/);
  assert.match(feedbackSrc, /activeFeedback\.variant === "decline"/);

  const layoutSrc = readRepoFile("src/app/layout.tsx");
  assert.match(layoutSrc, /<SuccessFeedbackProvider \/>/);
  assert.match(layoutSrc, /data-theme=\{themeSettings\.themePalette\}/);

  const studentLoginSrc = readRepoFile("src/components/auth/student-login-form.tsx");
  assert.match(studentLoginSrc, /aurora-entrance-logo/);
  assert.match(studentLoginSrc, /aurora-entrance-card/);
  assert.equal(studentLoginSrc.includes("setTimeout"), false);

  const globalsCss = readRepoFile("src/app/globals.css");
  assert.match(globalsCss, /@keyframes aurora-entrance-logo/);
  assert.match(globalsCss, /@keyframes aurora-entrance-card/);
  assert.match(globalsCss, /@keyframes aurora-feedback-particle/);
  assert.match(globalsCss, /@media \(prefers-reduced-motion:\s*reduce\)/);

  // Admin managers trigger feedback after res.ok
  const managersWithFeedback = [
    "src/components/admin/students-manager.tsx",
    "src/components/admin/representatives-manager.tsx",
    "src/components/admin/academics-manager.tsx",
    "src/components/admin/announcements-manager.tsx",
    "src/components/admin/settings-manager.tsx",
    "src/components/admin/coordination-calendar.tsx",
    "src/components/admin/events-admin.tsx",
    "src/components/admin/csv-import-wizard.tsx",
    "src/components/admin/admin-profile-client.tsx",
    "src/components/admin/requests-admin.tsx",
    "src/components/admin/dept-selection-manager.tsx",
    "src/components/admin/tasks-admin.tsx",
    "src/components/admin/surveys-admin.tsx",
    "src/components/admin/verification-queue.tsx",
  ];
  for (const file of managersWithFeedback) {
    const src = readRepoFile(file);
    assert.match(src, /triggerSuccessFeedback\(/, `${file} must call triggerSuccessFeedback`);
  }
});

test("Feedback focus restoration handles surviving triggers and removed controls", () => {
  const originalDocument = globalThis.document;
  const originalHTMLElement = globalThis.HTMLElement;
  const originalWindow = globalThis.window;
  const originalCustomEvent = globalThis.CustomEvent;
  const feedbackModule = loadTsModule("src/components/ui/success-feedback.tsx", {
    react: nodeRequire("react"),
    "@/lib/utils": { cn: (...args) => args.filter(Boolean).join(" ") },
    "@/components/ui/dialog": {
      Dialog: () => null,
      DialogContent: () => null,
      DialogDescription: () => null,
      DialogTitle: () => null,
    },
  });

  const makeTarget = ({ connected = true, disabled = false, tabIndex = 0 } = {}) => {
    const attributes = new Map();
    const listeners = new Map();
    return {
      isConnected: connected,
      disabled,
      tabIndex,
      matches(selector) {
        return selector === ":disabled" && this.disabled;
      },
      hasAttribute(name) {
        return attributes.has(name);
      },
      getAttribute(name) {
        return attributes.get(name) ?? null;
      },
      setAttribute(name, value) {
        attributes.set(name, value);
      },
      removeAttribute(name) {
        attributes.delete(name);
      },
      addEventListener(name, listener) {
        listeners.set(name, listener);
      },
      focus() {
        if (this.isConnected && !this.disabled) {
          globalThis.document.activeElement = this;
        }
      },
      blur() {
        listeners.get("blur")?.();
      },
    };
  };

  try {
    const trigger = makeTarget();
    const fallback = makeTarget({ tabIndex: -1 });
    globalThis.document = {
      activeElement: null,
      body: makeTarget({ tabIndex: -1 }),
    };

    feedbackModule.restoreFeedbackFocus({ target: trigger, fallback });
    assert.equal(globalThis.document.activeElement, trigger);

    const removedTrigger = makeTarget({ connected: false });
    feedbackModule.restoreFeedbackFocus({ target: removedTrigger, fallback });
    assert.equal(globalThis.document.activeElement, fallback);
    assert.equal(fallback.getAttribute("tabindex"), "-1");
    fallback.blur();
    assert.equal(fallback.hasAttribute("tabindex"), false);

    const disabledTrigger = makeTarget({ disabled: true });
    feedbackModule.restoreFeedbackFocus({ target: disabledTrigger, fallback });
    assert.equal(globalThis.document.activeElement, fallback);

    class MockHTMLElement {}
    const activeElement = new MockHTMLElement();
    const focusFallback = new MockHTMLElement();
    const events = [];
    globalThis.HTMLElement = MockHTMLElement;
    globalThis.document = {
      activeElement,
      body: new MockHTMLElement(),
      querySelector: () => focusFallback,
    };
    globalThis.window = {
      dispatchEvent: (event) => events.push(event),
    };
    globalThis.CustomEvent = class MockCustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    };

    feedbackModule.triggerSuccessFeedback({ title: "Focus capture" });
    assert.equal(events[0].detail.focusContext.target, activeElement);
    assert.equal(events[0].detail.focusContext.fallback, focusFallback);
  } finally {
    globalThis.document = originalDocument;
    globalThis.HTMLElement = originalHTMLElement;
    globalThis.window = originalWindow;
    globalThis.CustomEvent = originalCustomEvent;
  }
});

test("Manual close and Escape use Radix focus restoration; auto-dismiss reaches the same close callback", () => {
  const feedbackSrc = readRepoFile("src/components/ui/success-feedback.tsx");
  const dialogSrc = readRepoFile("src/components/ui/dialog.tsx");

  assert.match(feedbackSrc, /onOpenChange=\{\(open\) => \{\s*if \(!open\) dismiss\(\);/);
  assert.match(feedbackSrc, /onCloseAutoFocus=\{\(\) => \{\s*if \(!isLeaving \|\| activeFeedbackIdRef\.current !== activeFeedback\.id\) return;\s*restoreFeedbackFocus/);
  assert.match(dialogSrc, /<DialogPrimitive\.Close/);
  assert.match(dialogSrc, /<DialogPrimitive\.Content/);
  assert.match(feedbackSrc, /window\.setTimeout\(\(\) => \{\s*setIsLeaving\(true\);/);
  assert.match(feedbackSrc, /setActiveFeedback\(null\);/);
});

test("Feedback dialog keeps fixed positioning and stacks above the Radix backdrop", () => {
  const feedbackSrc = readRepoFile("src/components/ui/success-feedback.tsx");
  const dialogSrc = readRepoFile("src/components/ui/dialog.tsx");
  const dialogContentSrc = dialogSrc.slice(dialogSrc.indexOf("const DialogContent ="));
  const baseClass = dialogContentSrc.match(/className=\{cn\(\s*"([^"]+)"/)?.[1];
  const feedbackClass = feedbackSrc.match(/"aurora-feedback-enter[^"]+"/)?.[0]?.slice(1, -1);

  assert.ok(baseClass, "DialogContent must define its fixed positioning classes");
  assert.ok(feedbackClass, "feedback content must define its visual classes");

  const mergedClass = nodeRequire("tailwind-merge").twMerge(baseClass, feedbackClass);
  assert.match(mergedClass, /(?:^|\s)fixed(?:\s|$)/);
  assert.match(mergedClass, /(?:^|\s)z-\[51\](?:\s|$)/);
  assert.doesNotMatch(mergedClass, /(?:^|\s)relative(?:\s|$)/);
});

test("Consumers using global feedback do not also emit duplicate toasts for the same action", () => {
  const consumers = [
    "src/components/admin/announcements-manager.tsx",
    "src/components/admin/coordination-calendar.tsx",
    "src/components/admin/csv-import-wizard.tsx",
    "src/components/admin/events-admin.tsx",
    "src/components/admin/representatives-manager.tsx",
    "src/components/admin/requests-admin.tsx",
    "src/components/admin/settings-manager.tsx",
    "src/components/admin/students-manager.tsx",
    "src/components/admin/surveys-admin.tsx",
    "src/components/admin/tasks-admin.tsx",
  ];

  for (const file of consumers) {
    const src = readRepoFile(file);
    assert.equal(
      /toast\.success\([\s\S]{0,180}?\);\s*triggerSuccessFeedback\(/.test(src),
      false,
      `${file} has a success toast duplicating global feedback`
    );
    assert.equal(
      /toast\.error\([\s\S]{0,180}?\);\s*triggerFailureFeedback\(/.test(src),
      false,
      `${file} has an error toast duplicating global feedback`
    );
  }

  const csvImportSrc = readRepoFile("src/components/admin/csv-import-wizard.tsx");
  assert.match(csvImportSrc, /toast\.info\("Import completed with 0 records modified\."\)/);
  assert.match(csvImportSrc, /toast\.success\(`Saved mapping preset/);
  assert.match(csvImportSrc, /toast\.success\(`Created custom field/);
  assert.match(
    readRepoFile("src/components/admin/settings-manager.tsx"),
    /toast\.info\("Unsaved changes discarded\."\)/
  );
});

// ============================================================================
// 13. Migration 027 Safety Invariants
// ============================================================================

test("13. Migration 027_phase2_rbac_themes_hardening.sql enforces transaction, idempotency, search_path, triggers & least-privilege grants", () => {
  const sql027 = readRepoFile("supabase/migrations/027_phase2_rbac_themes_hardening.sql");

  assert.match(sql027, /^\s*--[\s\S]*?BEGIN;/);
  assert.match(sql027, /COMMIT;\s*$/);
  assert.match(sql027, /ON CONFLICT \(key\) DO NOTHING/);
  assert.match(sql027, /ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql027, /CREATE OR REPLACE FUNCTION public\.current_assigned_department_id\(\)/);
  assert.match(sql027, /CREATE OR REPLACE FUNCTION public\.is_department_rep_only\(\)/);
  assert.match(sql027, /CREATE OR REPLACE FUNCTION public\.guard_super_admin_role_protection\(\)/);
  assert.match(sql027, /CREATE OR REPLACE FUNCTION public\.sync_student_search_text\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = ''/);
  assert.equal((sql027.match(/SET search_path = ''/g) ?? []).length >= 4, true);

  assert.equal(/GRANT\s+(ALL|UPDATE)\b[^;]*\bpublic\.students\b/i.test(sql027), false);
});
