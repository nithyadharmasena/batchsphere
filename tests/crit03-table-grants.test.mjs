import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

function readMigration(filename) {
  return fs.readFileSync(
    path.join(rootDir, "supabase/migrations", filename),
    "utf8"
  );
}

function stripSqlComments(sql) {
  return sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractPublicTables(sql) {
  const matches = [...sql.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+public\.([a-z0-9_]+)/gi)];
  return matches.map((m) => m[1]);
}

/**
 * Parses `GRANT <privileges> ON TABLE public.<table> TO <roles>;` statements
 * from SQL (excluding comments) into a map of table -> Set of granted privileges.
 */
function parseAuthenticatedTableGrants(sql) {
  const clean = stripSqlComments(sql);
  const grantsByTable = new Map();

  const grantRegex = /\bGRANT\s+([^;]*?)\s+ON\s+TABLE\s+public\.([a-z0-9_]+)\s+TO\s+([^;]+);/gi;
  for (const match of clean.matchAll(grantRegex)) {
    const privClause = match[1].trim();
    const tableName = match[2];
    const targetRoles = match[3]
      .split(",")
      .map((r) => r.trim().toLowerCase());

    if (!targetRoles.includes("authenticated")) continue;

    if (!grantsByTable.has(tableName)) {
      grantsByTable.set(tableName, new Set());
    }
    const privSet = grantsByTable.get(tableName);

    // Handle column-scoped grants such as `UPDATE (col1, col2)`
    const tokens = privClause.replace(/\([^)]*\)/g, "").split(",");
    for (const token of tokens) {
      const normalized = token.trim().toUpperCase();
      if (normalized) {
        privSet.add(normalized);
      }
    }
  }

  return grantsByTable;
}

const EXPECTED_AUTHENTICATED_GRANTS = {
  // Read-only lookup / state tables
  roles: ["SELECT"],
  permissions: ["SELECT"],
  system_bootstrap_state: ["SELECT"],
  audit_logs: ["SELECT"],

  // Own profile: SELECT + column-scoped UPDATE
  profiles: ["SELECT", "UPDATE"],

  // Join / append-only / no-delete tables
  role_permissions: ["SELECT", "INSERT", "DELETE"],
  student_import_batches: ["SELECT", "INSERT"],
  survey_responses: ["SELECT", "INSERT", "UPDATE"],
  task_submissions: ["SELECT", "INSERT", "UPDATE"],
  notifications: ["SELECT", "INSERT", "UPDATE"],
  student_requests: ["SELECT", "INSERT", "UPDATE"],
  system_settings: ["SELECT", "INSERT", "UPDATE"],

  // Full CRUD tables (RLS-enforced)
  user_roles: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  students: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  departments: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  academic_years: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  semesters: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  modules: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  enrolments: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  grading_scales: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  results: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  department_selection_cycles: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  department_preferences: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  department_allocations: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  announcements: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  surveys: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  survey_questions: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  events: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  event_registrations: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  attendance: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  tasks: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  documents: ["SELECT", "INSERT", "UPDATE", "DELETE"],
};

test("Migration 020 covers all tables from 001_initial_schema.sql and 005 with exact least-privilege grants", () => {
  const sql001 = readMigration("001_initial_schema.sql");
  const sql005 = readMigration("005_super_admin_bootstrap.sql");
  const sql020 = readMigration("020_minimal_table_grants.sql");

  const schemaTables = Array.from(
    new Set([...extractPublicTables(sql001), ...extractPublicTables(sql005)])
  );
  assert.equal(schemaTables.length, 32, "Expected 31 tables in 001 + 1 table in 005");

  const actualGrants = parseAuthenticatedTableGrants(sql020);

  // Every table in 001 & 005 must be covered in 020 and in our expected matrix
  for (const table of schemaTables) {
    assert.ok(
      Object.hasOwn(EXPECTED_AUTHENTICATED_GRANTS, table),
      `Missing expected privilege definition for table public.${table}`
    );
    assert.ok(
      actualGrants.has(table),
      `Migration 020 is missing GRANT statement for public.${table}`
    );
    const actual = [...actualGrants.get(table)].sort();
    const expected = [...EXPECTED_AUTHENTICATED_GRANTS[table]].sort();
    assert.deepEqual(
      actual,
      expected,
      `Mismatch in authenticated grants for public.${table}`
    );
  }

  // No unexpected extra tables outside the expected set
  for (const table of actualGrants.keys()) {
    assert.ok(
      schemaTables.includes(table),
      `Unexpected table public.${table} granted in 020`
    );
  }
});

test("Migration 020 revokes all existing/default table privileges and grants nothing to anon or PUBLIC", () => {
  const sql020 = readMigration("020_minimal_table_grants.sql");
  const clean = stripSqlComments(sql020);

  assert.match(clean, /BEGIN;/);
  assert.match(clean, /COMMIT;/);
  assert.match(clean, /REVOKE\s+ALL\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i);
  assert.match(clean, /ALTER\s+DEFAULT\s+PRIVILEGES\s+IN\s+SCHEMA\s+public\s+REVOKE\s+ALL\s+ON\s+TABLES\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i);

  // Zero GRANT statements targeting anon or PUBLIC
  const grantStatements = clean.match(/\bGRANT\s+[^;]*;/gi) ?? [];
  assert.ok(grantStatements.length > 0, "Expected explicit GRANT statements in 020");
  for (const stmt of grantStatements) {
    assert.equal(
      /\bTO\s+[^;]*\b(?:anon|PUBLIC)\b/i.test(stmt),
      false,
      `Must not grant any privilege to anon or PUBLIC: ${stmt}`
    );
    assert.equal(
      /^GRANT\s+ALL\b/i.test(stmt.trim()),
      false,
      `Must not use GRANT ALL: ${stmt}`
    );
    assert.equal(
      /\b(?:TRUNCATE|TRIGGER|REFERENCES)\b/i.test(stmt),
      false,
      `Must not grant TRUNCATE/TRIGGER/REFERENCES: ${stmt}`
    );
  }
});

test("Migration 020 keeps audit_logs SELECT-only for authenticated and revokes writes", () => {
  const sql020 = readMigration("020_minimal_table_grants.sql");
  const clean = stripSqlComments(sql020);

  assert.match(
    clean,
    /REVOKE\s+INSERT,\s*UPDATE,\s*DELETE,\s*TRUNCATE\s+ON\s+TABLE\s+public\.audit_logs\s+FROM\s+PUBLIC,\s*anon,\s*authenticated;/i
  );
  assert.match(
    clean,
    /GRANT\s+SELECT\s+ON\s+TABLE\s+public\.audit_logs\s+TO\s+authenticated;/i
  );

  const actualGrants = parseAuthenticatedTableGrants(sql020);
  assert.deepEqual([...actualGrants.get("audit_logs")], ["SELECT"]);
});

test("Migration 020 scopes profiles UPDATE to safe user-editable columns and prevents DELETE on append/system tables", () => {
  const sql020 = readMigration("020_minimal_table_grants.sql");
  const clean = stripSqlComments(sql020);

  // Profiles UPDATE must be column-scoped (not modifying id, email, created_at)
  const profileUpdateMatch = clean.match(
    /GRANT\s+UPDATE\s*\(([^)]+)\)\s+ON\s+TABLE\s+public\.profiles\s+TO\s+authenticated;/i
  );
  assert.ok(profileUpdateMatch, "profiles UPDATE must be column-scoped");
  const cols = profileUpdateMatch[1].split(",").map((c) => c.trim().toLowerCase());
  assert.equal(cols.includes("id"), false);
  assert.equal(cols.includes("email"), false);
  assert.equal(cols.includes("created_at"), false);
  assert.equal(cols.includes("full_name"), true);
  assert.equal(cols.includes("avatar_url"), true);

  // service_role must never be revoked
  assert.equal(/\bREVOKE\b[^;]*\bservice_role\b/i.test(clean), false);
});
