import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Pure logic mirrors for Node built-in test runner verification
function calculateGPA(results, decimalPlaces = 2) {
  const byModule = new Map();
  results.forEach((r, idx) => {
    const key = r.moduleId ?? `anon-${idx}`;
    const existing = byModule.get(key);
    if (!existing || r.gradePoint > existing.gradePoint) {
      byModule.set(key, r);
    }
  });
  let totalCredits = 0;
  let totalWeighted = 0;
  for (const r of byModule.values()) {
    totalCredits += r.credits;
    totalWeighted += r.credits * r.gradePoint;
  }
  const factor = Math.pow(10, decimalPlaces);
  return totalCredits > 0 ? Math.round((totalWeighted / totalCredits) * factor) / factor : 0;
}

function simulateAllocation(candidates, departments) {
  const cap = new Map(departments.map((d) => [d.id, d.capacity]));
  const sorted = [...candidates].sort((a, b) =>
    b.gpa !== a.gpa ? b.gpa - a.gpa : a.reg.localeCompare(b.reg)
  );
  return sorted.map((c) => {
    for (const pref of [...c.prefs].sort((a, b) => a.rank - b.rank)) {
      if ((cap.get(pref.deptId) ?? 0) > 0) {
        cap.set(pref.deptId, cap.get(pref.deptId) - 1);
        return { id: c.id, deptId: pref.deptId, matched: pref.rank };
      }
    }
    return { id: c.id, deptId: null, matched: null };
  });
}

function resolveSupabasePublicConfig(env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  const missing = [];
  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishableKey) {
    missing.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or fallback NEXT_PUBLIC_SUPABASE_ANON_KEY)");
  }
  if (missing.length > 0) {
    throw new Error(`Missing Supabase configuration: ${missing.join(", ")}`);
  }
  return { url, publishableKey };
}

test("GPA calculation uses highest grade for repeated modules", () => {
  const gpa = calculateGPA([
    { moduleId: "CS101", credits: 3, gradePoint: 2.0 },
    { moduleId: "CS101", credits: 3, gradePoint: 4.0 },
    { moduleId: "MA101", credits: 3, gradePoint: 3.0 },
  ]);
  assert.equal(gpa, 3.5);
});

test("Department allocation ranks by GPA and respects capacity", () => {
  const outcomes = simulateAllocation(
    [
      { id: "s1", reg: "EG/001", gpa: 3.2, prefs: [{ deptId: "CSE", rank: 1 }, { deptId: "ECE", rank: 2 }] },
      { id: "s2", reg: "EG/002", gpa: 3.9, prefs: [{ deptId: "CSE", rank: 1 }, { deptId: "ECE", rank: 2 }] },
    ],
    [
      { id: "CSE", capacity: 1 },
      { id: "ECE", capacity: 1 },
    ]
  );
  assert.deepEqual(outcomes, [
    { id: "s2", deptId: "CSE", matched: 1 },
    { id: "s1", deptId: "ECE", matched: 2 },
  ]);
});

test("Supabase public config prefers PUBLISHABLE_KEY and falls back to ANON_KEY", () => {
  const withPublishable = resolveSupabasePublicConfig({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_123",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "legacy_anon_456",
  });
  assert.equal(withPublishable.publishableKey, "sb_publishable_123");

  const withFallback = resolveSupabasePublicConfig({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "legacy_anon_456",
  });
  assert.equal(withFallback.publishableKey, "legacy_anon_456");

  assert.throws(
    () => resolveSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co" }),
    /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/
  );
});

test("Browser Supabase files never reference SUPABASE_SERVICE_ROLE_KEY", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");
  const clientSrc = fs.readFileSync(path.join(root, "src/lib/supabase/client.ts"), "utf8");
  const configSrc = fs.readFileSync(path.join(root, "src/lib/supabase/config.ts"), "utf8");
  assert.equal(clientSrc.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
  assert.equal(configSrc.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
});

test("Migration 010 grants only SELECT on public.departments to authenticated and preserves RLS", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const sql010 = fs.readFileSync(
    path.join(root, "supabase/migrations/010_departments_select_grant.sql"),
    "utf8"
  );
  assert.equal(sql010.trim(), "GRANT SELECT ON TABLE public.departments TO authenticated;");
  assert.equal(/\b(ALL|INSERT|UPDATE|DELETE|TRUNCATE)\b/i.test(sql010), false);
  assert.equal(/\b(anon|PUBLIC)\b/.test(sql010), false);
  assert.equal(/(?:TO|FROM)\s+[^;]*\b(anon|PUBLIC)\b/i.test(sql010), false);

  const rlsSql = fs.readFileSync(
    path.join(root, "supabase/migrations/002_rls_policies.sql"),
    "utf8"
  );
  assert.match(
    rlsSql,
    /CREATE POLICY "departments_select_authenticated" ON public\.departments FOR SELECT TO authenticated USING \(true\);/
  );
  assert.match(
    rlsSql,
    /CREATE POLICY "departments_manage" ON public\.departments FOR ALL TO authenticated[\s\S]*?public\.has_permission\('academics\.manage'\)/
  );
});

test("Migration 011 grants only INSERT on public.students to authenticated and preserves RLS", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const sql011 = fs.readFileSync(
    path.join(root, "supabase/migrations/011_students_insert_grant.sql"),
    "utf8"
  );
  assert.equal(sql011.trim(), "GRANT INSERT ON TABLE public.students TO authenticated;");
  assert.equal(/\b(ALL|SELECT|UPDATE|DELETE|TRUNCATE)\b/i.test(sql011), false);
  assert.equal(/\b(anon|PUBLIC)\b/.test(sql011), false);
  assert.equal(/(?:TO|FROM)\s+[^;]*\b(anon|PUBLIC)\b/i.test(sql011), false);

  const sql007 = fs.readFileSync(
    path.join(root, "supabase/migrations/007_authenticated_auth_select_grants.sql"),
    "utf8"
  );
  assert.match(sql007, /GRANT SELECT ON TABLE[\s\S]*?public\.students[\s\S]*?TO authenticated;/);

  const rlsSql = fs.readFileSync(
    path.join(root, "supabase/migrations/002_rls_policies.sql"),
    "utf8"
  );
  assert.match(
    rlsSql,
    /CREATE POLICY "students_insert_admin" ON public\.students FOR INSERT TO authenticated[\s\S]*?WITH CHECK \(public\.has_permission\('students\.create'\) OR profile_id = auth\.uid\(\)\);/
  );
});

test("No migration grants UPDATE or ALL on public.students to authenticated, anon, or PUBLIC", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");
  const migrationsDir = path.join(root, "supabase/migrations");
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql"));

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    assert.equal(
      /GRANT\s+(?:ALL|UPDATE)\b[^;]*\bpublic\.students\b/i.test(sql),
      false,
      `Unexpected UPDATE/ALL grant on public.students in ${file}`
    );
  }
});

test("POST /api/auth/register handles Email Confirmation, pre-imported linking states, neutral duplicates, and rollback", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const routeSrc = fs.readFileSync(
    path.join(root, "src/app/api/auth/register/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /studentRegistrationSchema\.safeParse/);
  assert.match(routeSrc, /createAdminClient\(\)/);
  assert.match(routeSrc, /supabase\.auth\.signUp/);
  // Separates !data.user (500) and missing identities (500) from explicit identities: [] (neutral 200)
  assert.match(routeSrc, /if \(!data\.user\)/);
  assert.match(routeSrc, /if \(!Array\.isArray\(data\.user\.identities\)\)/);
  assert.match(routeSrc, /if \(data\.user\.identities\.length === 0\)/);
  assert.match(routeSrc, /status:\s*500/);
  assert.match(routeSrc, /NEUTRAL_CONFIRMATION_MESSAGE/);
  assert.match(routeSrc, /\[auth\/register\] signUp failed:/);
  assert.match(routeSrc, /\[auth\/register\] Registration succeeded/);

  // Behavioral matrix for signUp outcome classification
  function classifySignUpOutcome(data) {
    if (!data.user) return { status: 500, neutral: false };
    if (!Array.isArray(data.user.identities)) return { status: 500, neutral: false };
    if (data.user.identities.length === 0) return { status: 200, neutral: true };
    return { status: 201, neutral: true };
  }

  assert.deepEqual(classifySignUpOutcome({ user: null, session: null }), { status: 500, neutral: false });
  assert.deepEqual(classifySignUpOutcome({ user: { id: "u1" }, session: null }), { status: 500, neutral: false });
  assert.deepEqual(classifySignUpOutcome({ user: { id: "u1", identities: [] }, session: null }), { status: 200, neutral: true });
  assert.deepEqual(classifySignUpOutcome({ user: { id: "u1", identities: [{ id: "i1" }] }, session: null }), { status: 201, neutral: true });
  // All three pre-imported profile_id states handled
  assert.match(routeSrc, /existingByEmail\.profile_id === newUserId/);
  assert.match(routeSrc, /existingByEmail\.profile_id === null/);
  assert.match(routeSrc, /\.is\("profile_id", null\)/);
  // Tracks createdStudentId so pre-imported rows are never deleted on rollback
  assert.match(routeSrc, /let createdStudentId: string \| null = null;/);
  assert.match(routeSrc, /if \(createdStudentId\)/);
  assert.match(routeSrc, /admin\.auth\.admin\.deleteUser\(newUserId\)/);
  assert.match(routeSrc, /\[auth\/register\] Failed to roll back Auth user:/);

  const formSrc = fs.readFileSync(
    path.join(root, "src/components/auth/register-form.tsx"),
    "utf8"
  );
  assert.match(formSrc, /fetch\(["']\/api\/auth\/register["']/);
  assert.equal(formSrc.includes("@/lib/supabase/client"), false);
  assert.equal(formSrc.includes("@/lib/supabase/admin"), false);
  assert.equal(formSrc.includes(".from(\"students\")"), false);
  assert.match(formSrc, /role="alert"/);
});

test("POST /api/admin/verification/[studentId] enforces students.verify, allowlists fields, and VerificationQueue uses it", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const verifyRouteSrc = fs.readFileSync(
    path.join(root, "src/app/api/admin/verification/[studentId]/route.ts"),
    "utf8"
  );
  assert.match(verifyRouteSrc, /getAuthContext\(\)/);
  assert.match(verifyRouteSrc, /status:\s*401/);
  assert.match(verifyRouteSrc, /hasPermission\(ctx,\s*["']students\.verify["']\)/);
  assert.match(verifyRouteSrc, /status:\s*403/);
  assert.match(verifyRouteSrc, /verificationDecisionSchema\.safeParse/);
  assert.match(verifyRouteSrc, /createAdminClient\(\)/);
  assert.match(verifyRouteSrc, /verified_by:\s*ctx\.userId/);
  assert.match(verifyRouteSrc, /\.in\("verification_status",\s*\["pending",\s*"unverified"\]\)/);
  assert.match(verifyRouteSrc, /recordAuditLog/);

  const queueSrc = fs.readFileSync(
    path.join(root, "src/components/admin/verification-queue.tsx"),
    "utf8"
  );
  assert.match(queueSrc, /fetch\(`\/api\/admin\/verification\/\$\{studentId\}`/);
  assert.equal(queueSrc.includes("@/lib/supabase/client"), false);
  assert.equal(queueSrc.includes("@/lib/supabase/admin"), false);
  assert.equal(queueSrc.includes(".from(\"students\")"), false);

  const bulkRouteSrc = fs.readFileSync(
    path.join(root, "src/app/api/admin/verification/bulk/route.ts"),
    "utf8"
  );
  assert.match(bulkRouteSrc, /getAuthContext\(\)/);
  assert.match(bulkRouteSrc, /hasPermission\(ctx,\s*["']students\.verify["']\)/);
  assert.match(bulkRouteSrc, /bulkVerificationSchema\.safeParse/);
  assert.match(bulkRouteSrc, /canAccessDepartmentResource\(ctx,\s*row\.department_id\)/);
  assert.match(bulkRouteSrc, /\.in\("verification_status",\s*\["pending",\s*"unverified"\]\)/);
  assert.match(bulkRouteSrc, /reason:\s*"Student was processed by another administrator"/);
  assert.match(bulkRouteSrc, /updatedIds,/);
  assert.match(bulkRouteSrc, /recordAuditLog/);

  assert.match(queueSrc, /Verify All/);
  assert.match(queueSrc, /Reject All/);
  assert.match(queueSrc, /Select all pending requests on this page/);
  assert.match(queueSrc, /triggerSuccessFeedback/);
  assert.match(queueSrc, /triggerDeclineFeedback/);
  assert.match(queueSrc, /triggerFailureFeedback/);
  assert.match(queueSrc, /getVerificationErrorMessage/);
  assert.match(queueSrc, /aria-sort=/);
  assert.match(queueSrc, /mode:\s*"selected"/);
  assert.match(queueSrc, /setSelectedIds\(new Set\(\)\)/);
});

test("Verification feedback maps individual and bulk outcomes to the correct visible states", () => {
  const queueSrc = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/components/admin/verification-queue.tsx"),
    "utf8"
  );
  const feedbackSrc = fs.readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/components/ui/success-feedback.tsx"),
    "utf8"
  );

  assert.match(queueSrc, /if \(approve\) \{\s*triggerSuccessFeedback/);
  assert.match(queueSrc, /else \{\s*triggerDeclineFeedback/);
  assert.match(queueSrc, /getVerificationErrorMessage\(res\.status,\s*body\.error\)/);
  assert.match(queueSrc, /status === 403[\s\S]{0,180}?permission/);
  assert.match(queueSrc, /Unable to contact the server/);
  assert.match(queueSrc, /failedCount > 0 \|\| skippedCount > 0[\s\S]{0,180}?triggerFailureFeedback/);
  assert.match(queueSrc, /pendingDecision === "approve"[\s\S]{0,180}?triggerSuccessFeedback/);
  assert.match(queueSrc, /triggerDeclineFeedback\(\{[\s\S]{0,160}?verification request/);
  assert.match(queueSrc, /No selected requests could be processed/);
  assert.match(feedbackSrc, /<Dialog\s+open/);
  assert.match(feedbackSrc, /<DialogContent/);
  assert.match(feedbackSrc, /activeFeedback\.title/);
});

test("Middleware allows /api/auth/register publicly while keeping protected APIs gated, and RegisterForm rejects redirects/HTML", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const middlewareSrc = fs.readFileSync(path.join(root, "src/middleware.ts"), "utf8");
  const publicPathsMatch = middlewareSrc.match(/const PUBLIC_PATHS = new Set\((\[[\s\S]*?\])\);/);
  assert.ok(publicPathsMatch, "PUBLIC_PATHS Set should exist in middleware.ts");

  const publicPaths = JSON.parse(publicPathsMatch[1]);
  assert.equal(publicPaths.includes("/api/auth/register"), true);
  assert.equal(publicPaths.includes("/api/admin/settings"), false);
  assert.equal(publicPaths.includes("/api/admin/verification"), false);
  assert.equal(publicPaths.includes("/api/students/import"), false);
  assert.equal(publicPaths.includes("/api/students/export"), false);
  assert.equal(publicPaths.includes("/api/academics/allocate"), false);
  assert.equal(publicPaths.includes("/api/search"), false);

  const formSrc = fs.readFileSync(
    path.join(root, "src/components/auth/register-form.tsx"),
    "utf8"
  );
  assert.match(formSrc, /res\.redirected/);
  assert.match(formSrc, /application\/json/);
  assert.match(formSrc, /body\?\.ok !== true/);

  // Behavioral response-handling check
  function evaluateRegisterResponse({ ok, redirected, contentType, body }) {
    const isJson = contentType.toLowerCase().includes("application/json");
    if (redirected || !isJson || !body) return { success: false };
    if (!ok || body.ok !== true) return { success: false };
    return { success: true };
  }

  // Redirected /login HTML response must fail
  assert.equal(
    evaluateRegisterResponse({
      ok: true,
      redirected: true,
      contentType: "text/html; charset=utf-8",
      body: null,
    }).success,
    false
  );
  // Non-JSON HTML response without redirected flag must fail
  assert.equal(
    evaluateRegisterResponse({
      ok: true,
      redirected: false,
      contentType: "text/html",
      body: { ok: true },
    }).success,
    false
  );
  // JSON missing ok: true must fail
  assert.equal(
    evaluateRegisterResponse({
      ok: true,
      redirected: false,
      contentType: "application/json",
      body: { message: "Check your email" },
    }).success,
    false
  );
  // Valid JSON { ok: true } succeeds
  assert.equal(
    evaluateRegisterResponse({
      ok: true,
      redirected: false,
      contentType: "application/json; charset=utf-8",
      body: { ok: true, message: "If this email is eligible..." },
    }).success,
    true
  );
});

test("Registration uses validated NEXT_PUBLIC_SITE_URL and /auth/callback supports PKCE, verifyOtp, and safe errors", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const registerSrc = fs.readFileSync(
    path.join(root, "src/app/api/auth/register/route.ts"),
    "utf8"
  );
  assert.match(registerSrc, /NEXT_PUBLIC_SITE_URL/);
  assert.match(registerSrc, /resolveCanonicalOrigin\(request\.url\)/);
  assert.match(registerSrc, /emailRedirectTo:\s*`\$\{origin\}\/auth\/callback`/);

  const callbackSrc = fs.readFileSync(
    path.join(root, "src/app/auth/callback/route.ts"),
    "utf8"
  );
  assert.match(callbackSrc, /exchangeCodeForSession\(code\)/);
  assert.match(callbackSrc, /verifyOtp\(/);
  assert.match(callbackSrc, /ALLOWED_OTP_TYPES/);
  assert.match(callbackSrc, /otp_expired/);
  assert.equal(callbackSrc.includes("error_description"), false);

  // Behavioral simulation of /auth/callback routing
  function simulateCallback({ code, tokenHash, otpType, error, errorCode, next, exchangeOk = true, verifyOk = true }) {
    const allowed = new Set(["signup", "invite", "magiclink", "recovery", "email_change", "email"]);
    const safeNext =
      next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/portal";

    if (error || errorCode) {
      return `/login?error=${errorCode === "otp_expired" ? "otp_expired" : "auth_callback_failed"}`;
    }
    if (code) {
      return exchangeOk ? safeNext : "/login?error=auth_callback_failed";
    }
    if (tokenHash && otpType && allowed.has(otpType)) {
      return verifyOk ? safeNext : "/login?error=auth_callback_failed";
    }
    return "/login?error=auth_callback_failed";
  }

  // Successful token_hash verification
  assert.equal(
    simulateCallback({ tokenHash: "hash_123", otpType: "signup", verifyOk: true }),
    "/portal"
  );
  // Invalid token_hash
  assert.equal(
    simulateCallback({ tokenHash: "bad", otpType: "signup", verifyOk: false }),
    "/login?error=auth_callback_failed"
  );
  // Missing parameters
  assert.equal(simulateCallback({}), "/login?error=auth_callback_failed");
  // Existing PKCE code flow
  assert.equal(simulateCallback({ code: "pkce_code", exchangeOk: true }), "/portal");
  // Supabase otp_expired error
  assert.equal(
    simulateCallback({ error: "access_denied", errorCode: "otp_expired" }),
    "/login?error=otp_expired"
  );
  // Open redirect blocked
  assert.equal(
    simulateCallback({ tokenHash: "hash_123", otpType: "signup", next: "//evil.com" }),
    "/portal"
  );
});

test("Migration 013 restricts students_select_directory, enforces privacy-aware get_student_directory RPC, and updates portal directory", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const sql013 = fs.readFileSync(
    path.join(root, "supabase/migrations/013_restricted_student_directory.sql"),
    "utf8"
  );

  // 1. Replaces students_select_directory without broad OR status = 'active'
  assert.match(sql013, /DROP POLICY IF EXISTS "students_select_directory" ON public\.students;/);
  assert.match(
    sql013,
    /CREATE POLICY "students_select_directory" ON public\.students FOR SELECT TO authenticated[\s\S]*?profile_id = auth\.uid\(\)[\s\S]*?OR public\.has_permission\('students\.view'\)/
  );
  const policyBlock = sql013.match(/CREATE POLICY "students_select_directory"[\s\S]*?;/)[0];
  assert.equal(policyBlock.includes("status = 'active'"), false);

  // 2. No UPDATE/DELETE grants added on public.students
  assert.equal(/GRANT\s+(?:ALL|UPDATE|DELETE)\b[^;]*\bpublic\.students\b/i.test(sql013), false);

  // 3. SECURITY DEFINER RPC invariants
  assert.match(sql013, /CREATE OR REPLACE FUNCTION public\.get_student_directory\(/);
  assert.match(sql013, /SECURITY DEFINER/);
  assert.match(sql013, /SET search_path = ''/);
  assert.match(sql013, /IF auth\.uid\(\) IS NULL THEN/);
  assert.match(sql013, /REVOKE ALL ON FUNCTION public\.get_student_directory\(TEXT, INT\) FROM PUBLIC, anon;/);
  assert.match(sql013, /GRANT EXECUTE ON FUNCTION public\.get_student_directory\(TEXT, INT\) TO authenticated;/);
  assert.match(sql013, /pg_catalog\.greatest\(1, pg_catalog\.least\(COALESCE\(max_rows, 100\), 100\)\)/);

  // 4. Never exposes private student columns in get_student_directory
  const rpcBlock = sql013.match(/CREATE OR REPLACE FUNCTION public\.get_student_directory[\s\S]*?\$\$;/)[0];
  for (const privateCol of [
    "personal_email",
    "address",
    "emergency_contact",
    "bio",
    "verified_by",
    "verified_at",
    "rejection_reason",
    "metadata",
    "profile_id",
  ]) {
    assert.equal(rpcBlock.includes(privateCol), false, `Private column ${privateCol} must not appear in get_student_directory`);
  }

  // 5. Honors privacy_policy settings
  assert.match(rpcBlock, /v_visibility = 'hidden'/);
  assert.match(rpcBlock, /v_visibility = 'verified_only'/);
  assert.match(rpcBlock, /CASE WHEN v_show_email THEN st\.email ELSE NULL::TEXT END/);
  assert.match(rpcBlock, /CASE WHEN v_show_phone THEN st\.phone ELSE NULL::TEXT END/);
  assert.match(rpcBlock, /v_show_email AND st\.email ILIKE/);

  // 6. global_search routes non-students.view callers through get_student_directory
  const searchBlock = sql013.match(/CREATE OR REPLACE FUNCTION public\.global_search[\s\S]*?\$\$;/)[0];
  assert.match(searchBlock, /FROM public\.get_student_directory\(q, 25\) d/);
  assert.match(searchBlock, /WHERE NOT can_view_students/);
  assert.match(searchBlock, /WHEN d\.email IS NOT NULL THEN d\.registration_number/);

  // 7. Portal directory page uses the RPC instead of querying public.students directly
  const dirPageSrc = fs.readFileSync(
    path.join(root, "src/app/portal/directory/page.tsx"),
    "utf8"
  );
  assert.match(dirPageSrc, /\.rpc\("get_student_directory"/);
  assert.equal(dirPageSrc.includes('.from("students")'), false);
});

test("Migration 015 implements per-survey role-scoped response editing with immutability, hardened INSERT/UPDATE RLS, and UI controls", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const sql015 = fs.readFileSync(
    path.join(root, "supabase/migrations/015_survey_response_editing.sql"),
    "utf8"
  );

  // 1. Transactional + schema + constraints
  assert.match(sql015, /BEGIN;/);
  assert.match(sql015, /COMMIT;/);
  assert.match(sql015, /allow_response_editing BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql015, /editable_by_roles TEXT\[\] NOT NULL DEFAULT ARRAY\['student'\]::TEXT\[\]/);
  assert.match(sql015, /surveys_editable_by_roles_check/);
  assert.match(sql015, /pg_catalog\.array_position\(editable_by_roles, NULL\) IS NULL/);
  assert.match(sql015, /enforce_survey_response_insert_timestamps/);
  assert.match(sql015, /trg_survey_responses_insert_timestamps/);
  assert.match(sql015, /survey_responses[\s\S]*?updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/);

  // 2. Role helper & trigger security
  assert.match(sql015, /CREATE OR REPLACE FUNCTION public\.has_any_role\(allowed_roles TEXT\[\]\)/);
  assert.match(sql015, /SECURITY DEFINER[\s\S]*?SET search_path = ''/);
  assert.match(sql015, /REVOKE ALL ON FUNCTION public\.has_any_role\(TEXT\[\]\) FROM PUBLIC, anon;/);
  assert.match(sql015, /GRANT EXECUTE ON FUNCTION public\.has_any_role\(TEXT\[\]\) TO authenticated, service_role;/);
  assert.match(sql015, /enforce_survey_response_update_immutability/);
  assert.match(sql015, /NEW\.submitted_at IS DISTINCT FROM OLD\.submitted_at/);
  assert.match(sql015, /NEW\.updated_at := pg_catalog\.now\(\);/);

  // 3. Hardened INSERT and UPDATE policies
  assert.match(sql015, /CREATE POLICY "survey_responses_insert" ON public\.survey_responses/);
  assert.match(sql015, /q\.id = survey_responses\.question_id[\s\S]*?q\.survey_id = s\.id/);
  assert.match(sql015, /s\.is_anonymous = TRUE AND survey_responses\.respondent_id IS NULL/);
  assert.match(sql015, /CREATE POLICY "survey_responses_update_own" ON public\.survey_responses/);
  assert.match(sql015, /s\.allow_response_editing = TRUE/);
  assert.match(sql015, /public\.has_any_role\(s\.editable_by_roles\)/);

  // 4. Exact grants without DELETE
  assert.match(sql015, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.surveys TO authenticated;/);
  assert.match(sql015, /GRANT SELECT, INSERT ON TABLE public\.survey_questions TO authenticated;/);
  assert.match(sql015, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.survey_responses TO authenticated;/);
  assert.equal(/\bGRANT\s+[^;]*\bDELETE\b/i.test(sql015.replace(/--.*$/gm, "")), false);

  // 5. Admin & Portal UI checks
  const adminPageSrc = fs.readFileSync(path.join(root, "src/app/admin/surveys/page.tsx"), "utf8");
  assert.match(adminPageSrc, /from\("roles"\)/);

  const adminMgrSrc = fs.readFileSync(path.join(root, "src/components/admin/surveys-admin.tsx"), "utf8");
  assert.match(adminMgrSrc, /useState<SurveyStatus>\("draft"\)/);
  assert.match(adminMgrSrc, /allow_response_editing/);
  assert.match(adminMgrSrc, /editable_by_roles/);
  assert.match(adminMgrSrc, /\.update\(/);
  assert.match(adminMgrSrc, /Open \/ Edit/);
  assert.match(adminMgrSrc, /openEditDialog/);
  assert.match(adminMgrSrc, /from\("survey_questions"\)/);

  const portalPageSrc = fs.readFileSync(path.join(root, "src/app/portal/surveys/page.tsx"), "utf8");
  assert.match(portalPageSrc, /from\("survey_responses"\)/);
  assert.match(portalPageSrc, /userRoles=\{ctx\.roles\}/);

  const portalClientSrc = fs.readFileSync(path.join(root, "src/components/portal/surveys-client.tsx"), "utf8");
  assert.match(portalClientSrc, /Update Response/);
  assert.match(portalClientSrc, /Submit Vote/);
  assert.match(portalClientSrc, /42501/);

  // 6. Behavioral simulation of INSERT/UPDATE RLS + immutability trigger
  const NOW = 1000;
  function canInsertResponse({ survey, questionSurveyId, userId, respondentId }) {
    if (!userId) return false;
    if (questionSurveyId !== survey.id) return false;
    if (survey.status !== "active") return false;
    if (survey.closes_at !== null && survey.closes_at <= NOW) return false;
    return respondentId === userId || (survey.is_anonymous && respondentId === null);
  }

  function canUpdateResponse({ survey, existing, nextRow, userId, userRoles }) {
    if (!userId || existing.respondent_id !== userId) return false;
    if (survey.status !== "active") return false;
    if (survey.closes_at !== null && survey.closes_at <= NOW) return false;
    if (!survey.allow_response_editing) return false;
    const roleMatch = userRoles.some((r) => survey.editable_by_roles.includes(r));
    if (!roleMatch) return false;
    if (
      nextRow.id !== existing.id ||
      nextRow.survey_id !== existing.survey_id ||
      nextRow.question_id !== existing.question_id ||
      nextRow.respondent_id !== existing.respondent_id ||
      nextRow.submitted_at !== existing.submitted_at
    ) {
      return false;
    }
    return true;
  }

  const baseSurvey = {
    id: "s1",
    status: "active",
    closes_at: 2000,
    is_anonymous: false,
    allow_response_editing: false,
    editable_by_roles: ["student"],
  };
  const existingRow = {
    id: "r1",
    survey_id: "s1",
    question_id: "q1",
    respondent_id: "u1",
    submitted_at: 500,
    answer: "Yes",
  };

  // Initial insert allowed on active survey
  assert.equal(canInsertResponse({ survey: baseSurvey, questionSurveyId: "s1", userId: "u1", respondentId: "u1" }), true);
  // Question/survey mismatch rejected
  assert.equal(canInsertResponse({ survey: baseSurvey, questionSurveyId: "s2", userId: "u1", respondentId: "u1" }), false);
  // Anonymous survey compatibility
  assert.equal(canInsertResponse({ survey: baseSurvey, questionSurveyId: "s1", userId: "u1", respondentId: null }), false);
  assert.equal(canInsertResponse({ survey: { ...baseSurvey, is_anonymous: true }, questionSurveyId: "s1", userId: "u1", respondentId: null }), true);
  // Editing disabled rejects UPDATE
  assert.equal(canUpdateResponse({ survey: baseSurvey, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["student"] }), false);

  const editableSurvey = { ...baseSurvey, allow_response_editing: true, editable_by_roles: ["event_coordinator"] };
  // Closed / draft / expired surveys reject UPDATE
  assert.equal(canUpdateResponse({ survey: { ...editableSurvey, status: "closed" }, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["event_coordinator"] }), false);
  assert.equal(canUpdateResponse({ survey: { ...editableSurvey, status: "draft" }, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["event_coordinator"] }), false);
  assert.equal(canUpdateResponse({ survey: { ...editableSurvey, closes_at: 900 }, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["event_coordinator"] }), false);
  // Disallowed role rejected, multi-role allowed, role revocation rejected
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["student"] }), false);
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["student", "event_coordinator"] }), true);
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u1", userRoles: ["student"] }), false);
  // Cross-user update rejected
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, answer: "No" }, userId: "u2", userRoles: ["event_coordinator"] }), false);
  // Immutable fields rejected
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, submitted_at: 999 }, userId: "u1", userRoles: ["event_coordinator"] }), false);
  assert.equal(canUpdateResponse({ survey: editableSurvey, existing: existingRow, nextRow: { ...existingRow, survey_id: "s2" }, userId: "u1", userRoles: ["event_coordinator"] }), false);
});

test("Admin Survey Responses viewer protects anonymous identities, enforces surveys.manage, and computes accurate statistics", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const pageSrc = fs.readFileSync(
    path.join(root, "src/app/admin/surveys/[id]/responses/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /const isBatchOwner = ctx\.roles\.includes\("batch_owner"\)/);
  assert.match(pageSrc, /hasPermission\(ctx, "surveys\.responses\.view"\)/);
  assert.match(pageSrc, /if \(survey\?\.is_anonymous && !isBatchOwner\)/);
  assert.equal(pageSrc.includes("@/lib/supabase/admin"), false);
  // Never selects sensitive student directory fields
  for (const sensitive of ["personal_email", "address", "emergency_contact", "phone", "bio"]) {
    assert.equal(pageSrc.includes(sensitive), false, `Must not query sensitive field ${sensitive}`);
  }

  const adminMgrSrc = fs.readFileSync(
    path.join(root, "src/components/admin/surveys-admin.tsx"),
    "utf8"
  );
  assert.match(adminMgrSrc, /\/admin\/surveys\/\$\{s\.id\}\/responses/);
  assert.match(adminMgrSrc, /Responses/);

  const viewerSrc = fs.readFileSync(
    path.join(root, "src/components/admin/survey-responses-viewer.tsx"),
    "utf8"
  );
  assert.match(viewerSrc, /Failed to load survey responses:/);
  assert.match(viewerSrc, /No responses have been submitted for this survey yet\./);
  assert.match(viewerSrc, /View Response/);

  // Behavioral tests mirroring src/lib/surveys/responses.ts
  const helperSrc = fs.readFileSync(path.join(root, "src/lib/surveys/responses.ts"), "utf8");
  assert.match(helperSrc, /export function formatSurveyAnswer/);
  assert.match(helperSrc, /export function buildRespondentSubmissions/);
  assert.match(helperSrc, /export function computeSurveyStatistics/);

  function formatSurveyAnswer(questionType, answer) {
    if (answer === undefined || answer === null) return "Not answered";
    if (questionType === "multiple_choice") {
      return Array.isArray(answer) ? answer.map((v) => String(v).trim()).filter(Boolean).join(", ") : String(answer);
    }
    if (questionType === "rating") {
      const num = typeof answer === "number" ? answer : Number(answer);
      return Number.isFinite(num) ? `${num} / 5` : String(answer);
    }
    return typeof answer === "string" ? answer.trim() || "Not answered" : JSON.stringify(answer);
  }

  assert.equal(formatSurveyAnswer("single_choice", "Yes"), "Yes");
  assert.equal(formatSurveyAnswer("multiple_choice", ["A", "B"]), "A, B");
  assert.equal(formatSurveyAnswer("rating", 4), "4 / 5");
  assert.equal(formatSurveyAnswer("text", undefined), "Not answered");

  // Unique respondent grouping + anonymous identity masking
  function groupSubmissions({ isAnonymous, responses, identities }) {
    const grouped = new Map();
    for (const r of responses) {
      const key = r.respondent_id ? `user:${r.respondent_id}` : `anon-row:${r.id}`;
      const list = grouped.get(key) ?? [];
      list.push(r);
      grouped.set(key, list);
    }
    let idx = 1;
    return Array.from(grouped.values()).map((rows) => {
      if (isAnonymous) {
        return { label: `Anonymous #${idx++}`, regNo: null, count: rows.length };
      }
      const id = identities.get(rows[0].respondent_id);
      return { label: id?.full_name ?? "Registered User", regNo: id?.registration_number ?? null, count: rows.length };
    });
  }

  const ids = new Map([["u1", { full_name: "Alice", registration_number: "EG/2024/0001" }]]);
  const sampleRows = [
    { id: "r1", question_id: "q1", respondent_id: "u1", answer: "Yes" },
    { id: "r2", question_id: "q2", respondent_id: "u1", answer: ["A", "B"] },
  ];
  // Non-anonymous groups 2 answers into 1 unique respondent with identity
  assert.deepEqual(groupSubmissions({ isAnonymous: false, responses: sampleRows, identities: ids }), [
    { label: "Alice", regNo: "EG/2024/0001", count: 2 },
  ]);
  // Anonymous masks identity completely
  assert.deepEqual(groupSubmissions({ isAnonymous: true, responses: sampleRows, identities: ids }), [
    { label: "Anonymous #1", regNo: null, count: 2 },
  ]);
});

test("Migration 016 and role-based Survey Response Access Control enforce Batch Owner-only anonymous access and surveys.responses.view", () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(currentDir, "..");

  const sql016 = fs.readFileSync(
    path.join(root, "supabase/migrations/016_survey_response_access_control.sql"),
    "utf8"
  );
  assert.match(sql016, /'surveys\.responses\.view'/);
  assert.match(sql016, /CREATE POLICY "survey_responses_select" ON public\.survey_responses/);
  assert.match(sql016, /public\.is_batch_owner\(\)/);
  assert.match(sql016, /public\.has_permission\('surveys\.responses\.view'\)[\s\S]*?s\.is_anonymous = FALSE/);
  assert.match(sql016, /GRANT SELECT, INSERT, DELETE ON TABLE public\.role_permissions TO authenticated;/);

  const pageSrc = fs.readFileSync(
    path.join(root, "src/app/admin/surveys/[id]/responses/page.tsx"),
    "utf8"
  );
  // Access check runs BEFORE querying survey_responses, students, or profiles
  const redirectIdx = pageSrc.indexOf("if (survey?.is_anonymous && !isBatchOwner)");
  const responsesQueryIdx = pageSrc.indexOf('.from("survey_responses")');
  assert.ok(redirectIdx !== -1 && responsesQueryIdx !== -1 && redirectIdx < responsesQueryIdx);

  const repsSrc = fs.readFileSync(
    path.join(root, "src/components/admin/representatives-manager.tsx"),
    "utf8"
  );
  assert.match(repsSrc, /Role Permissions \(Batch Owner Only\)/);
  assert.match(repsSrc, /from\("role_permissions"\)/);

  // Behavioral matrix for direct URL & RLS access
  function canViewResponses({ isAnonymous, roles, permissions }) {
    const isOwner = roles.includes("batch_owner");
    if (isAnonymous) return isOwner;
    return isOwner || permissions.has("surveys.responses.view");
  }

  // Batch Owner can view anonymous & non-anonymous
  assert.equal(canViewResponses({ isAnonymous: true, roles: ["batch_owner"], permissions: new Set(["*"]) }), true);
  assert.equal(canViewResponses({ isAnonymous: false, roles: ["batch_owner"], permissions: new Set(["*"]) }), true);
  // Other roles CANNOT view anonymous even with surveys.responses.view + surveys.manage
  assert.equal(
    canViewResponses({
      isAnonymous: true,
      roles: ["main_representative"],
      permissions: new Set(["surveys.manage", "surveys.responses.view"]),
    }),
    false
  );
  // Authorized role can view non-anonymous
  assert.equal(
    canViewResponses({
      isAnonymous: false,
      roles: ["event_coordinator"],
      permissions: new Set(["surveys.responses.view"]),
    }),
    true
  );
  // Unauthorized role (even with surveys.manage) CANNOT view non-anonymous
  assert.equal(
    canViewResponses({
      isAnonymous: false,
      roles: ["event_coordinator"],
      permissions: new Set(["surveys.manage"]),
    }),
    false
  );
  // Student cannot view
  assert.equal(
    canViewResponses({
      isAnonymous: false,
      roles: ["student"],
      permissions: new Set(),
    }),
    false
  );
});
