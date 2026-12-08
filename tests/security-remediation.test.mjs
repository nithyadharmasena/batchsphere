import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8");
}

test("survey RPC and portal route validate department and choice boundaries", () => {
  const migration = read("supabase/migrations/029_security_remediation.sql");
  const route = read("src/app/api/portal/actions/route.ts");

  assert.match(migration, /target_department_id IS NOT NULL/);
  assert.match(migration, /configured choices/);
  assert.match(migration, /jsonb_array_elements_text/);
  assert.match(route, /Invalid answer for this survey question/);
  assert.match(route, /question\.options\.includes/);
});

test("department allocation RPC trigger scope and student publish guard are enforced", () => {
  const migration = read("supabase/migrations/029_security_remediation.sql");

  assert.match(migration, /trg_guard_department_allocation_scope/);
  assert.match(migration, /cannot allocate to another department/);
  assert.match(migration, /cannot publish allocations outside their department/);
  assert.match(migration, /batchsphere\.allocation_publish/);
});

test("proxy headers are not trusted unless explicitly enabled", () => {
  const middleware = read("src/middleware.ts");
  const rateLimit = read("src/lib/security/rate-limit.ts");

  assert.doesNotMatch(middleware, /x-forwarded-host/);
  assert.doesNotMatch(middleware, /x-forwarded-proto/);
  assert.match(rateLimit, /TRUST_PROXY_HEADERS === "true"/);
});

test("admin student reads redact NIC and DOB from non-sensitive roles", () => {
  const route = read("src/app/api/admin/students/route.ts");

  assert.match(route, /canViewSensitiveStudentData/);
  assert.match(route, /nic_normalized: _nic/);
  assert.match(route, /date_of_birth: _dob/);
  assert.match(route, /students\.verify/);
});
