import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), "utf8");
}

test("HIGH-01: Migration 022 defers student linking until email confirmation with SET search_path = ''", () => {
  const sql022 = readRepoFile("supabase/migrations/022_harden_registration_tasks_preferences.sql");

  assert.match(sql022, /^BEGIN;/m);
  assert.match(sql022, /^COMMIT;/m);

  // handle_new_user hardened and gated on email_confirmed_at
  const handleNewUserMatch = sql022.match(
    /CREATE OR REPLACE FUNCTION public\.handle_new_user\(\)[\s\S]*?\$\$;/
  );
  assert.ok(handleNewUserMatch, "handle_new_user function must exist in 022");
  const handleNewUserSql = handleNewUserMatch[0];
  assert.match(handleNewUserSql, /SECURITY DEFINER/);
  assert.match(handleNewUserSql, /SET search_path = ''/);
  assert.match(handleNewUserSql, /NEW\.email_confirmed_at IS NOT NULL/);
  assert.match(handleNewUserSql, /UPDATE public\.students/);
  assert.match(handleNewUserSql, /pg_catalog\.lower\(email\) = pg_catalog\.lower\(/);
  assert.match(handleNewUserSql, /AND profile_id IS NULL/);

  // handle_auth_user_confirmed + trigger on auth.users
  const confirmedMatch = sql022.match(
    /CREATE OR REPLACE FUNCTION public\.handle_auth_user_confirmed\(\)[\s\S]*?\$\$;/
  );
  assert.ok(confirmedMatch, "handle_auth_user_confirmed function must exist in 022");
  const confirmedSql = confirmedMatch[0];
  assert.match(confirmedSql, /SECURITY DEFINER/);
  assert.match(confirmedSql, /SET search_path = ''/);
  assert.match(confirmedSql, /OLD\.email_confirmed_at IS NULL/);
  assert.match(confirmedSql, /NEW\.email_confirmed_at IS NOT NULL/);
  assert.match(confirmedSql, /UPDATE public\.students/);
  assert.match(confirmedSql, /SET profile_id = NEW\.id/);
  assert.match(confirmedSql, /AND profile_id IS NULL/);

  assert.match(sql022, /DROP TRIGGER IF EXISTS on_auth_user_confirmed ON auth\.users;/);
  assert.match(
    sql022,
    /CREATE TRIGGER on_auth_user_confirmed\s+AFTER UPDATE OF email_confirmed_at ON auth\.users/
  );
  assert.match(
    sql022,
    /REVOKE ALL ON FUNCTION public\.handle_auth_user_confirmed\(\) FROM PUBLIC, anon, authenticated;/
  );
});

test("HIGH-01: /api/auth/register enforces registration_policy, case-insensitive lookups, deferred linking, and neutral conflicts", () => {
  const registerSrc = readRepoFile("src/app/api/auth/register/route.ts");
  const callbackSrc = readRepoFile("src/app/auth/callback/route.ts");

  // Loads and enforces registration_policy
  assert.match(registerSrc, /\.from\("system_settings"\)/);
  assert.match(registerSrc, /\.eq\("key",\s*"registration_policy"\)/);
  assert.match(registerSrc, /mergeAndValidateSetting\("registration_policy"/);
  assert.match(registerSrc, /!policy\.allow_self_registration/);
  assert.match(registerSrc, /allowed_email_domains/);
  assert.match(registerSrc, /status:\s*403/);

  // Case-insensitive lookups with escaped LIKE wildcards
  assert.match(registerSrc, /\.ilike\("registration_number"/);
  assert.match(registerSrc, /\.ilike\("email"/);
  assert.match(registerSrc, /escapeLikePattern/);

  // Neutral conflict response instead of 409 enumeration
  assert.equal(registerSrc.includes("status: 409"), false);
  assert.equal(registerSrc.includes("This registration number is already registered."), false);

  // Defers linking unconfirmed user to pre-imported row
  assert.match(registerSrc, /email_confirmed_at/);
  assert.match(registerSrc, /if \(isEmailConfirmed\)/);

  // Callback links unlinked pre-imported student rows after email verification
  assert.match(callbackSrc, /createAdminClient\(\)/);
  assert.match(callbackSrc, /user\.email && user\.email_confirmed_at/);
  assert.match(callbackSrc, /\.ilike\("email"/);
  assert.match(callbackSrc, /\.is\("profile_id", null\)/);
  assert.equal(callbackSrc.includes("error_description"), false);

  // Behavioral simulation of registration policy & conflict handling
  function evaluatePolicyAndLookup({ policy, email, existingByReg, emailConfirmed }) {
    if (!policy.allow_self_registration) return { status: 403, linked: false };
    const domain = email.split("@")[1]?.toLowerCase() ?? "";
    const allowed = policy.allowed_email_domains.map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (allowed.length > 0 && !allowed.includes(domain)) return { status: 403, linked: false };
    if (
      existingByReg &&
      (existingByReg.profile_id !== null || existingByReg.email.toLowerCase() !== email.toLowerCase())
    ) {
      return { status: 200, neutral: true, linked: false };
    }
    return { status: 201, neutral: true, linked: Boolean(emailConfirmed) };
  }

  assert.deepEqual(
    evaluatePolicyAndLookup({
      policy: { allow_self_registration: false, allowed_email_domains: [] },
      email: "a@uni.edu",
      existingByReg: null,
      emailConfirmed: false,
    }),
    { status: 403, linked: false }
  );
  assert.deepEqual(
    evaluatePolicyAndLookup({
      policy: { allow_self_registration: true, allowed_email_domains: ["uni.edu"] },
      email: "a@gmail.com",
      existingByReg: null,
      emailConfirmed: false,
    }),
    { status: 403, linked: false }
  );
  assert.deepEqual(
    evaluatePolicyAndLookup({
      policy: { allow_self_registration: true, allowed_email_domains: ["uni.edu"] },
      email: "a@uni.edu",
      existingByReg: { profile_id: "u-existing", email: "a@uni.edu" },
      emailConfirmed: false,
    }),
    { status: 200, neutral: true, linked: false }
  );
  assert.deepEqual(
    evaluatePolicyAndLookup({
      policy: { allow_self_registration: true, allowed_email_domains: ["uni.edu"] },
      email: "a@uni.edu",
      existingByReg: { profile_id: null, email: "A@UNI.EDU" },
      emailConfirmed: false,
    }),
    { status: 201, neutral: true, linked: false }
  );
});

test("HIGH-04: Migration 022 hardens task_submissions RLS and enforces grading immutability trigger", () => {
  const sql022 = readRepoFile("supabase/migrations/022_harden_registration_tasks_preferences.sql");

  // Ensures grading audit columns exist idempotently
  assert.match(sql022, /ALTER TABLE public\.task_submissions/);
  assert.match(sql022, /ADD COLUMN IF NOT EXISTS graded_by UUID/);
  assert.match(sql022, /ADD COLUMN IF NOT EXISTS graded_at TIMESTAMPTZ/);

  // Hardened INSERT policy
  assert.match(sql022, /DROP POLICY IF EXISTS "task_submissions_own" ON public\.task_submissions;/);
  const insertPolicyMatch = sql022.match(
    /CREATE POLICY "task_submissions_own" ON public\.task_submissions[\s\S]*?;/
  );
  assert.ok(insertPolicyMatch);
  const insertPolicy = insertPolicyMatch[0];
  assert.match(insertPolicy, /student_id = public\.current_student_id\(\)/);
  assert.match(insertPolicy, /status = 'submitted'/);
  assert.match(insertPolicy, /score IS NULL/);
  assert.match(insertPolicy, /feedback IS NULL/);
  assert.match(insertPolicy, /graded_by IS NULL/);
  assert.match(insertPolicy, /graded_at IS NULL/);
  assert.match(insertPolicy, /t\.id = task_id\s+AND t\.allow_submissions = TRUE/);

  // Split UPDATE policies
  assert.match(sql022, /DROP POLICY IF EXISTS "task_submissions_update" ON public\.task_submissions;/);
  assert.match(
    sql022,
    /CREATE POLICY "task_submissions_update_admin" ON public\.task_submissions[\s\S]*?USING \(public\.has_permission\('tasks\.manage'\)\)[\s\S]*?WITH CHECK \(public\.has_permission\('tasks\.manage'\)\)/
  );
  const ownUpdateMatch = sql022.match(
    /CREATE POLICY "task_submissions_update_own" ON public\.task_submissions[\s\S]*?;/
  );
  assert.ok(ownUpdateMatch);
  assert.match(ownUpdateMatch[0], /USING \(student_id = public\.current_student_id\(\)\)/);
  assert.match(ownUpdateMatch[0], /status = 'submitted'/);
  assert.match(ownUpdateMatch[0], /t\.allow_submissions = TRUE/);

  // Grading guard trigger
  const guardMatch = sql022.match(
    /CREATE OR REPLACE FUNCTION public\.guard_task_submission_grading\(\)[\s\S]*?\$\$;/
  );
  assert.ok(guardMatch);
  const guardSql = guardMatch[0];
  assert.match(guardSql, /SECURITY DEFINER/);
  assert.match(guardSql, /SET search_path = ''/);
  assert.match(guardSql, /auth\.role\(\) = 'service_role'/);
  assert.match(guardSql, /auth\.uid\(\) IS NULL/);
  assert.match(guardSql, /public\.has_permission\('tasks\.manage'\)/);
  for (const col of ["student_id", "task_id", "score", "feedback", "graded_by", "graded_at"]) {
    assert.match(guardSql, new RegExp(`NEW\\.${col} IS DISTINCT FROM OLD\\.${col}`));
  }
  assert.match(guardSql, /NEW\.status = 'graded'/);
  assert.match(sql022, /CREATE TRIGGER trg_guard_task_submission_grading\s+BEFORE UPDATE ON public\.task_submissions/);

  // Behavioral simulation of task submission guards
  function canStudentInsert({ currentStudentId, taskAllowSubmissions, row }) {
    return (
      row.student_id === currentStudentId &&
      row.status === "submitted" &&
      row.score === null &&
      row.feedback === null &&
      row.graded_by === null &&
      row.graded_at === null &&
      taskAllowSubmissions === true
    );
  }

  function canUpdateSubmission({ isAdminOrService, currentStudentId, taskAllowSubmissions, oldRow, newRow }) {
    if (isAdminOrService) return true;
    if (oldRow.student_id !== currentStudentId || newRow.student_id !== currentStudentId) return false;
    if (newRow.status !== "submitted" || !taskAllowSubmissions) return false;
    if (
      newRow.student_id !== oldRow.student_id ||
      newRow.task_id !== oldRow.task_id ||
      newRow.score !== oldRow.score ||
      newRow.feedback !== oldRow.feedback ||
      newRow.graded_by !== oldRow.graded_by ||
      newRow.graded_at !== oldRow.graded_at ||
      newRow.status === "graded" ||
      oldRow.status === "graded"
    ) {
      return false;
    }
    return true;
  }

  assert.equal(
    canStudentInsert({
      currentStudentId: "s1",
      taskAllowSubmissions: false,
      row: { student_id: "s1", status: "submitted", score: null, feedback: null, graded_by: null, graded_at: null },
    }),
    false
  );
  assert.equal(
    canStudentInsert({
      currentStudentId: "s1",
      taskAllowSubmissions: true,
      row: { student_id: "s1", status: "graded", score: 100, feedback: "A+", graded_by: null, graded_at: null },
    }),
    false
  );
  assert.equal(
    canStudentInsert({
      currentStudentId: "s1",
      taskAllowSubmissions: true,
      row: { student_id: "s1", status: "submitted", score: null, feedback: null, graded_by: null, graded_at: null },
    }),
    true
  );

  const existing = {
    student_id: "s1",
    task_id: "t1",
    status: "submitted",
    score: null,
    feedback: null,
    graded_by: null,
    graded_at: null,
  };
  assert.equal(
    canUpdateSubmission({
      isAdminOrService: false,
      currentStudentId: "s1",
      taskAllowSubmissions: true,
      oldRow: existing,
      newRow: { ...existing, score: 95, status: "graded" },
    }),
    false
  );
  assert.equal(
    canUpdateSubmission({
      isAdminOrService: false,
      currentStudentId: "s1",
      taskAllowSubmissions: true,
      oldRow: existing,
      newRow: { ...existing, submission_url: "https://example.com" },
    }),
    true
  );
  assert.equal(
    canUpdateSubmission({
      isAdminOrService: true,
      currentStudentId: "s1",
      taskAllowSubmissions: false,
      oldRow: existing,
      newRow: { ...existing, score: 95, status: "graded", graded_by: "admin1" },
    }),
    true
  );
});

test("HIGH-05: Migration 022, server page, and client enforce preference hydration, atomicity, and cycle/deadline RLS", () => {
  const sql022 = readRepoFile("supabase/migrations/022_harden_registration_tasks_preferences.sql");
  const pageSrc = readRepoFile("src/app/portal/department-selection/page.tsx");
  const clientSrc = readRepoFile("src/components/portal/dept-selection-client.tsx");

  // RLS policies require open cycle and future deadline
  for (const policyName of ["dept_prefs_insert_own", "dept_prefs_update_own", "dept_prefs_delete_own"]) {
    const match = sql022.match(
      new RegExp(`CREATE POLICY "${policyName}" ON public\\.department_preferences[\\s\\S]*?;`)
    );
    assert.ok(match, `${policyName} must be defined in 022`);
    assert.match(match[0], /c\.status = 'open'/);
    assert.match(match[0], /c\.submission_deadline > pg_catalog\.now\(\)/);
  }
  const updatePolicy = sql022.match(
    /CREATE POLICY "dept_prefs_update_own" ON public\.department_preferences[\s\S]*?;/
  )[0];
  assert.match(updatePolicy, /USING\s*\(/);
  assert.match(updatePolicy, /WITH CHECK\s*\(/);

  // Atomic RPC
  const rpcMatch = sql022.match(
    /CREATE OR REPLACE FUNCTION public\.replace_department_preferences\([\s\S]*?\$\$;/
  );
  assert.ok(rpcMatch, "replace_department_preferences RPC must exist");
  const rpcSql = rpcMatch[0];
  assert.match(rpcSql, /SECURITY DEFINER/);
  assert.match(rpcSql, /SET search_path = ''/);
  assert.match(rpcSql, /public\.current_student_id\(\)/);
  assert.match(rpcSql, /v_cycle_status <> 'open' OR v_deadline <= pg_catalog\.now\(\)/);
  assert.match(rpcSql, /v_distinct_count <> v_total_count/);
  assert.match(rpcSql, /d\.is_active = TRUE/);
  assert.match(rpcSql, /DELETE FROM public\.department_preferences/);
  assert.match(rpcSql, /INSERT INTO public\.department_preferences/);
  assert.match(rpcSql, /preference_rank/);
  assert.match(
    sql022,
    /REVOKE ALL ON FUNCTION public\.replace_department_preferences\(UUID, UUID\[\]\) FROM PUBLIC, anon;/
  );
  assert.match(
    sql022,
    /GRANT EXECUTE ON FUNCTION public\.replace_department_preferences\(UUID, UUID\[\]\) TO authenticated;/
  );

  // Server page fetches saved preferences and passes them down
  assert.match(pageSrc, /\.from\("department_preferences"\)/);
  assert.match(pageSrc, /savedPreferences=/);

  // Client hydrates savedPreferences without arbitrary departments[0..2] pre-fill
  assert.equal(clientSrc.includes("departments[0]?.id"), false);
  assert.equal(clientSrc.includes("departments[1]?.id"), false);
  assert.equal(clientSrc.includes("departments[2]?.id"), false);
  assert.match(clientSrc, /resolveInitialChoices/);
  assert.match(clientSrc, /Duplicate department selections are not allowed/);
  assert.match(clientSrc, /replace_department_preferences/);
  assert.equal(clientSrc.includes('.from("department_preferences")'), false);

  // Behavioral simulation of preference hydration and duplicate validation
  function resolveInitialChoices(savedPreferences) {
    const byRank = new Map(savedPreferences.map((p) => [p.preference_rank, p.department_id]));
    return [byRank.get(1) ?? "", byRank.get(2) ?? "", byRank.get(3) ?? ""];
  }

  function validatePreferenceSubmission(choices) {
    const selected = choices.filter(Boolean);
    if (selected.length === 0) return { ok: false, error: "empty" };
    if (new Set(selected).size !== selected.length) return { ok: false, error: "duplicate" };
    return { ok: true, orderedIds: selected };
  }

  assert.deepEqual(resolveInitialChoices([]), ["", "", ""]);
  assert.deepEqual(
    resolveInitialChoices([
      { department_id: "d-ee", preference_rank: 2 },
      { department_id: "d-cs", preference_rank: 1 },
    ]),
    ["d-cs", "d-ee", ""]
  );
  assert.deepEqual(validatePreferenceSubmission(["", "", ""]), { ok: false, error: "empty" });
  assert.deepEqual(validatePreferenceSubmission(["d-cs", "d-cs", ""]), {
    ok: false,
    error: "duplicate",
  });
  assert.deepEqual(validatePreferenceSubmission(["d-cs", "d-ee", ""]), {
    ok: true,
    orderedIds: ["d-cs", "d-ee"],
  });
});
