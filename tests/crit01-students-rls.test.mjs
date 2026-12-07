import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

const migrationPath = path.join(
  rootDir,
  "supabase/migrations/018_harden_students_rls.sql"
);

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--.*$/gm, "");
}

function readMigrationSql() {
  const raw = fs.readFileSync(migrationPath, "utf8");
  return { raw, sql: stripSqlComments(raw) };
}

test("1. students_insert_admin policy is idempotent and removes profile_id = auth.uid() self-insert bypass", () => {
  const { sql } = readMigrationSql();

  assert.match(
    sql,
    /DROP POLICY IF EXISTS\s+"students_insert_admin"\s+ON\s+public\.students\s*;/i
  );

  const policyMatch = sql.match(
    /CREATE POLICY\s+"students_insert_admin"\s+ON\s+public\.students([\s\S]*?);/i
  );
  assert.ok(policyMatch, "students_insert_admin policy creation must exist");
  const policyBody = policyMatch[1];

  assert.match(policyBody, /FOR\s+INSERT\s+TO\s+authenticated/i);
  assert.match(policyBody, /WITH CHECK\s*\(/i);
  assert.match(policyBody, /public\.has_permission\('students\.create'\)/i);
  assert.match(policyBody, /public\.has_permission\('students\.import_export'\)/i);
  assert.equal(
    /profile_id\s*=\s*auth\.uid\(\)/i.test(policyBody),
    false,
    "students_insert_admin must not allow profile_id = auth.uid()"
  );
});

test("2. students_update_own_or_admin policy is idempotent, removes self-update, and enforces edit/verify permissions", () => {
  const { sql } = readMigrationSql();

  assert.match(
    sql,
    /DROP POLICY IF EXISTS\s+"students_update_own_or_admin"\s+ON\s+public\.students\s*;/i
  );

  const policyMatch = sql.match(
    /CREATE POLICY\s+"students_update_own_or_admin"\s+ON\s+public\.students([\s\S]*?);/i
  );
  assert.ok(policyMatch, "students_update_own_or_admin policy creation must exist");
  const policyBody = policyMatch[1];

  assert.match(policyBody, /FOR\s+UPDATE\s+TO\s+authenticated/i);

  const usingMatch = policyBody.match(/USING\s*\(([\s\S]*?)\)\s*WITH CHECK\s*\(([\s\S]*)\)/i);
  assert.ok(usingMatch, "students_update_own_or_admin must define both USING and WITH CHECK");

  const [, usingExpr, withCheckExpr] = usingMatch;
  for (const [clauseName, expr] of [
    ["USING", usingExpr],
    ["WITH CHECK", withCheckExpr],
  ]) {
    assert.match(
      expr,
      /public\.has_permission\('students\.edit'\)/i,
      `${clauseName} must check public.has_permission('students.edit')`
    );
    assert.match(
      expr,
      /public\.has_permission\('students\.verify'\)/i,
      `${clauseName} must check public.has_permission('students.verify')`
    );
    assert.equal(
      /profile_id\s*=\s*auth\.uid\(\)/i.test(expr),
      false,
      `${clauseName} must not allow profile_id = auth.uid()`
    );
  }
});

test("3. guard_students_protected_columns() uses SECURITY DEFINER, empty search_path, schema-qualified calls, and BEFORE UPDATE trigger", () => {
  const { sql } = readMigrationSql();

  const fnMatch = sql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.guard_students_protected_columns\(\)\s+RETURNS TRIGGER([\s\S]*?)\$\$\s*;/i
  );
  assert.ok(fnMatch, "public.guard_students_protected_columns() function must be defined");
  const fnBlock = fnMatch[1];

  assert.match(fnBlock, /\bSECURITY DEFINER\b/i);
  assert.match(fnBlock, /\bSET search_path = ''/i);
  assert.match(fnBlock, /\bauth\.role\(\)\s*=\s*'service_role'/i);
  assert.match(fnBlock, /\bauth\.uid\(\)\s+IS\s+NULL/i);
  assert.match(fnBlock, /\bpublic\.has_permission\('students\.edit'\)/i);
  assert.match(fnBlock, /\bpublic\.has_permission\('students\.verify'\)/i);

  // Ensure has_permission is never called unqualified
  const fnBody = fnBlock.split(/\bAS\s+\$\$/i)[1] ?? "";
  assert.equal(
    /(?<!public\.)has_permission\(/i.test(fnBody),
    false,
    "All has_permission calls inside SECURITY DEFINER function must be schema-qualified"
  );

  // Check privilege revocation on trigger function
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION\s+public\.guard_students_protected_columns\(\)\s+FROM PUBLIC,\s*anon,\s*authenticated\s*;/i
  );

  // Check idempotent BEFORE UPDATE trigger
  assert.match(
    sql,
    /DROP TRIGGER IF EXISTS\s+\w+\s+ON\s+public\.students\s*;/i
  );
  assert.match(
    sql,
    /CREATE TRIGGER\s+\w+\s+BEFORE UPDATE ON\s+public\.students\s+FOR EACH ROW\s+EXECUTE FUNCTION\s+public\.guard_students_protected_columns\(\)\s*;/i
  );
});

test("4. Trigger guards every protected student column with IS DISTINCT FROM and raises ERRCODE 42501", () => {
  const { sql } = readMigrationSql();

  const fnMatch = sql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.guard_students_protected_columns\(\)[\s\S]*?\bAS\s+\$\$([\s\S]*?)\$\$\s*;/i
  );
  assert.ok(fnMatch);
  const fnBody = fnMatch[1];

  const protectedColumns = [
    "id",
    "profile_id",
    "registration_number",
    "index_number",
    "full_name",
    "email",
    "department_id",
    "status",
    "verification_status",
    "verified_by",
    "verified_at",
    "rejection_reason",
    "metadata",
    "created_at",
  ];

  for (const col of protectedColumns) {
    const colPattern = new RegExp(
      `NEW\\.${col}\\s+IS\\s+DISTINCT\\s+FROM\\s+OLD\\.${col}`,
      "i"
    );
    assert.match(
      fnBody,
      colPattern,
      `Trigger must guard protected column ${col} using IS DISTINCT FROM`
    );
  }

  assert.match(
    fnBody,
    /RAISE EXCEPTION\s+'Insufficient privileges to modify protected student fields'\s+USING ERRCODE\s*=\s*'42501'/i
  );
});

test("5. Migration 018 does not weaken RLS or add broad grants", () => {
  const { sql } = readMigrationSql();

  assert.equal(/\bDISABLE ROW LEVEL SECURITY\b/i.test(sql), false);
  assert.equal(/\bUSING\s*\(\s*true\s*\)/i.test(sql), false);
  assert.equal(/\bWITH CHECK\s*\(\s*true\s*\)/i.test(sql), false);
  assert.equal(/\bGRANT\s+ALL\b/i.test(sql), false);
  assert.equal(/\bGRANT\b[\s\S]*?\bON\s+(?:TABLE\s+)?public\.students\b/i.test(sql), false);
});

test("6. Behavioral model of hardened students RLS and trigger preserves trusted flows and blocks self-escalation", () => {
  const protectedColumns = [
    "id",
    "profile_id",
    "registration_number",
    "index_number",
    "full_name",
    "email",
    "department_id",
    "status",
    "verification_status",
    "verified_by",
    "verified_at",
    "rejection_reason",
    "metadata",
    "created_at",
  ];

  function canInsertStudent(ctx) {
    if (ctx.role === "service_role") return true;
    return ctx.permissions.has("students.create") || ctx.permissions.has("students.import_export");
  }

  function canUpdateStudentRls(ctx) {
    if (ctx.role === "service_role" || ctx.uid === null) return true;
    return ctx.permissions.has("students.edit") || ctx.permissions.has("students.verify");
  }

  function runGuardTrigger(ctx, oldRow, newRow) {
    if (
      ctx.role === "service_role" ||
      ctx.uid === null ||
      ctx.permissions.has("students.edit") ||
      ctx.permissions.has("students.verify")
    ) {
      return newRow;
    }

    for (const col of protectedColumns) {
      if (!Object.is(newRow[col], oldRow[col]) && JSON.stringify(newRow[col]) !== JSON.stringify(oldRow[col])) {
        const err = new Error("Insufficient privileges to modify protected student fields");
        err.code = "42501";
        throw err;
      }
    }
    return newRow;
  }

  const baseStudent = {
    id: "stu-1",
    profile_id: null,
    registration_number: "EG/2023/0001",
    index_number: "230001",
    full_name: "Alice Example",
    email: "alice@example.edu",
    department_id: "dept-1",
    status: "pending_verification",
    verification_status: "pending",
    verified_by: null,
    verified_at: null,
    rejection_reason: null,
    metadata: {},
    created_at: "2026-01-01T00:00:00Z",
    phone: "0770000000",
    bio: "",
  };

  // Ordinary authenticated student cannot self-insert or self-update
  const studentCtx = { role: "authenticated", uid: "user-1", permissions: new Set(["students.view"]) };
  assert.equal(canInsertStudent(studentCtx), false);
  assert.equal(canUpdateStudentRls(studentCtx), false);

  // Even if trigger is reached directly by an unprivileged user, every protected column change throws 42501
  for (const col of protectedColumns) {
    const mutated = { ...baseStudent, [col]: col === "metadata" ? { hacked: true } : "tampered" };
    assert.throws(
      () => runGuardTrigger(studentCtx, baseStudent, mutated),
      (err) => err.code === "42501"
    );
  }

  // Non-protected column change does not trip the column guard itself
  assert.doesNotThrow(() =>
    runGuardTrigger(studentCtx, baseStudent, { ...baseStudent, phone: "0771111111" })
  );

  // Auth trigger handle_new_user() runs with auth.uid() IS NULL -> allowed to link profile_id
  const handleNewUserCtx = { role: "postgres", uid: null, permissions: new Set() };
  assert.doesNotThrow(() =>
    runGuardTrigger(handleNewUserCtx, baseStudent, { ...baseStudent, profile_id: "user-1" })
  );

  // /api/auth/register and /api/admin/verification/[studentId] run with service_role -> allowed
  const serviceRoleCtx = { role: "service_role", uid: null, permissions: new Set() };
  assert.equal(canInsertStudent(serviceRoleCtx), true);
  assert.doesNotThrow(() =>
    runGuardTrigger(serviceRoleCtx, baseStudent, {
      ...baseStudent,
      status: "active",
      verification_status: "verified",
      verified_by: "admin-1",
      verified_at: "2026-12-07T00:00:00Z",
    })
  );

  // Staff permissions work as expected
  const importCtx = { role: "authenticated", uid: "rep-1", permissions: new Set(["students.import_export"]) };
  assert.equal(canInsertStudent(importCtx), true);
  assert.equal(canUpdateStudentRls(importCtx), false);

  const verifyCtx = { role: "authenticated", uid: "rep-2", permissions: new Set(["students.verify"]) };
  assert.equal(canUpdateStudentRls(verifyCtx), true);
  assert.doesNotThrow(() =>
    runGuardTrigger(verifyCtx, baseStudent, {
      ...baseStudent,
      verification_status: "verified",
      status: "active",
    })
  );
});
