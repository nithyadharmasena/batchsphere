import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

const migrationPath = path.join(
  rootDir,
  "supabase/migrations/021_atomic_allocation_rpcs.sql"
);
const routePath = path.join(
  rootDir,
  "src/app/api/academics/allocate/route.ts"
);

function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--.*$/gm, "");
}

function readFiles() {
  const migrationRaw = fs.readFileSync(migrationPath, "utf8");
  const migrationSql = stripSqlComments(migrationRaw);
  const routeSrc = fs.readFileSync(routePath, "utf8");
  return { migrationRaw, migrationSql, routeSrc };
}

test("1. Migration 021 defines all 3 atomic SECURITY DEFINER RPCs with empty search_path and proper grants", () => {
  const { migrationSql } = readFiles();

  assert.match(migrationSql, /\bBEGIN\s*;/i);
  assert.match(migrationSql, /\bCOMMIT\s*;/i);

  const rpcs = [
    {
      name: "save_department_allocation_simulation",
      signature: "public\\.save_department_allocation_simulation\\(UUID,\\s*JSONB\\)",
    },
    {
      name: "approve_department_allocation_cycle",
      signature: "public\\.approve_department_allocation_cycle\\(UUID\\)",
    },
    {
      name: "publish_department_allocation_cycle",
      signature: "public\\.publish_department_allocation_cycle\\(UUID\\)",
    },
  ];

  for (const rpc of rpcs) {
    const fnRegex = new RegExp(
      `CREATE OR REPLACE FUNCTION\\s+public\\.${rpc.name}\\([\\s\\S]*?\\$\\$\\s*;`,
      "i"
    );
    const match = migrationSql.match(fnRegex);
    assert.ok(match, `RPC public.${rpc.name} must be defined`);
    const fnBlock = match[0];

    assert.match(fnBlock, /\bSECURITY DEFINER\b/i);
    assert.match(fnBlock, /\bSET search_path = ''/i);
    assert.match(
      fnBlock,
      /public\.has_permission\('department_selection\.manage'\)/i
    );
    assert.match(fnBlock, /USING ERRCODE\s*=\s*'42501'/i);
    assert.match(fnBlock, /FOR UPDATE\b/i);
    assert.match(fnBlock, /USING ERRCODE\s*=\s*'P0002'/i);

    // Ensure no unqualified has_permission calls
    const body = fnBlock.split(/\bAS\s+\$\$/i)[1] ?? "";
    assert.equal(
      /(?<!public\.)has_permission\(/i.test(body),
      false,
      `has_permission inside ${rpc.name} must be schema-qualified`
    );

    assert.match(
      migrationSql,
      new RegExp(
        `REVOKE ALL ON FUNCTION\\s+${rpc.signature}\\s+FROM PUBLIC,\\s*anon\\s*;`,
        "i"
      )
    );
    assert.match(
      migrationSql,
      new RegExp(
        `GRANT EXECUTE ON FUNCTION\\s+${rpc.signature}\\s+TO authenticated\\s*;`,
        "i"
      )
    );
  }
});

test("2. Migration 021 enforces transactional simulation, approval, and set-based bulk student publishing", () => {
  const { migrationSql } = readFiles();

  const simMatch = migrationSql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.save_department_allocation_simulation\([\s\S]*?\$\$\s*;/i
  );
  assert.ok(simMatch);
  const simSql = simMatch[0];
  assert.match(simSql, /v_cycle\.status\s*=\s*'published'/i);
  assert.match(simSql, /DELETE FROM public\.department_allocations/i);
  assert.match(simSql, /pg_catalog\.jsonb_to_recordset\(/i);
  assert.match(simSql, /INSERT INTO public\.department_allocations/i);
  assert.match(simSql, /status\s*=\s*'simulated'/i);
  assert.match(simSql, /approved_by\s*=\s*NULL/i);
  assert.match(simSql, /approved_at\s*=\s*NULL/i);

  const approveMatch = migrationSql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.approve_department_allocation_cycle\([\s\S]*?\$\$\s*;/i
  );
  assert.ok(approveMatch);
  const approveSql = approveMatch[0];
  assert.match(approveSql, /'simulated',\s*'pending_approval'/i);
  assert.match(approveSql, /No draft allocations exist for this cycle/i);
  assert.match(approveSql, /UPDATE public\.department_allocations[\s\S]*?SET status\s*=\s*'approved'/i);
  assert.match(
    approveSql,
    /UPDATE public\.department_selection_cycles[\s\S]*?status\s*=\s*'pending_approval'[\s\S]*?approved_by\s*=\s*auth\.uid\(\)/i
  );

  const publishMatch = migrationSql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.publish_department_allocation_cycle\([\s\S]*?\$\$\s*;/i
  );
  assert.ok(publishMatch);
  const publishSql = publishMatch[0];
  assert.match(
    publishSql,
    /v_cycle\.approved_at IS NULL OR v_cycle\.status <> 'pending_approval'/i
  );
  assert.match(publishSql, /UPDATE public\.department_allocations[\s\S]*?SET status\s*=\s*'published'/i);
  assert.match(
    publishSql,
    /UPDATE public\.students s\s+SET department_id = da\.department_id\s+FROM public\.department_allocations da\s+WHERE da\.cycle_id = p_cycle_id\s+AND da\.department_id IS NOT NULL\s+AND s\.id = da\.student_id\s*;/i
  );
  assert.match(
    publishSql,
    /UPDATE public\.department_selection_cycles[\s\S]*?status\s*=\s*'published'[\s\S]*?published_at\s*=/i
  );
  // Must NOT loop over students row-by-row
  assert.equal(/\bFOR\s+\w+\s+IN\b/i.test(publishSql), false);
});

test("3. Migration 021 preserves CRIT-01 protected column guard while allowing atomic publish of department_id", () => {
  const { migrationSql } = readFiles();

  const guardMatch = migrationSql.match(
    /CREATE OR REPLACE FUNCTION\s+public\.guard_students_protected_columns\(\)[\s\S]*?\$\$\s*;/i
  );
  assert.ok(guardMatch);
  const guardSql = guardMatch[0];

  assert.match(guardSql, /\bSECURITY DEFINER\b/i);
  assert.match(guardSql, /\bSET search_path = ''/i);
  assert.match(
    guardSql,
    /pg_catalog\.current_setting\('batchsphere\.allocation_publish',\s*true\)\s*=\s*'true'/i
  );
  assert.match(guardSql, /public\.has_permission\('department_selection\.manage'\)/i);
  assert.match(guardSql, /USING ERRCODE\s*=\s*'42501'/i);
  assert.match(
    migrationSql,
    /REVOKE ALL ON FUNCTION\s+public\.guard_students_protected_columns\(\)\s+FROM PUBLIC,\s*anon,\s*authenticated\s*;/i
  );
});

test("4. POST /api/academics/allocate enforces 401/403, JSON & Zod validation, RPCs, GPA policy, eligible students, and paginated published results", () => {
  const { routeSrc } = readFiles();

  // Auth & permission checks
  assert.match(routeSrc, /if\s*\(!ctx\)\s*\{[\s\S]*?status:\s*401/);
  assert.match(
    routeSrc,
    /if\s*\(!hasPermission\(ctx,\s*"department_selection\.manage"\)\)\s*\{[\s\S]*?status:\s*403/
  );

  // Safe JSON parsing + Zod validation
  assert.match(routeSrc, /try\s*\{\s*rawBody = await request\.json\(\);\s*\}\s*catch/);
  assert.match(routeSrc, /Invalid JSON payload[\s\S]*?status:\s*400/);
  assert.match(routeSrc, /cycleId:\s*z\.string\(\)\.uuid\(\)/);
  assert.match(
    routeSrc,
    /action:\s*z\.enum\(\["simulate",\s*"approve",\s*"publish"\]\)\.optional\(\)\.default\("simulate"\)/
  );
  assert.match(routeSrc, /allocateRequestSchema\.safeParse\(rawBody\)/);

  // Transactional RPC usage
  assert.match(routeSrc, /rpc\("approve_department_allocation_cycle"/);
  assert.match(routeSrc, /rpc\("publish_department_allocation_cycle"/);
  assert.match(routeSrc, /rpc\("save_department_allocation_simulation"/);

  // No non-atomic direct mutations on department_allocations or students in route.ts
  assert.equal(routeSrc.includes('.from("department_allocations")'), false);
  assert.equal(/\.from\("students"\)[\s\S]*?\.update\(/.test(routeSrc), false);
  assert.equal(/\.from\("department_selection_cycles"\)[\s\S]*?\.update\(/.test(routeSrc), false);

  // GPA policy + eligible students + published results + pagination/chunking
  assert.match(routeSrc, /getGpaPolicy\(\)/);
  assert.match(routeSrc, /gpaPolicy\.repeat_grade_policy/);
  assert.match(routeSrc, /gpaPolicy\.include_failed_in_gpa/);
  assert.match(routeSrc, /\.eq\("status",\s*"active"\)/);
  assert.match(routeSrc, /\.eq\("verification_status",\s*"verified"\)/);
  assert.match(routeSrc, /\.eq\("is_published",\s*true\)/);
  assert.match(routeSrc, /\.in\("student_id",\s*chunk\)/);
  assert.match(routeSrc, /\.range\(offset,\s*offset\s*\+\s*PAGE_SIZE\s*-\s*1\)/);
  assert.match(
    routeSrc,
    /calculateGPA\(resultsRes\.data\.get\(studentId\)\s*\?\?\s*\[\],\s*\{[\s\S]*?repeatPolicy:[\s\S]*?includeFailed:/
  );

  // Audit logs & preserved response shapes
  assert.match(routeSrc, /action:\s*"APPROVE_DEPT_ALLOCATION"/);
  assert.match(routeSrc, /action:\s*"PUBLISH_DEPT_ALLOCATION"/);
  assert.match(routeSrc, /action:\s*"SIMULATE_DEPT_ALLOCATION"/);
  assert.match(routeSrc, /NextResponse\.json\(\{\s*ok:\s*true,\s*status:\s*"approved"\s*\}\)/);
  assert.match(routeSrc, /NextResponse\.json\(\{\s*ok:\s*true,\s*status:\s*"published"\s*\}\)/);
  assert.match(routeSrc, /NextResponse\.json\(\{\s*ok:\s*true,\s*simulation\s*\}\)/);

  // Never leaks raw DB error.message in JSON responses
  assert.equal(/NextResponse\.json\([^;]*?\b\w*[eE]rror\.message\b/.test(routeSrc), false);
});

test("5. Behavioral model: allocation state transitions, rollback atomicity, and bulk student update", () => {
  function createStore() {
    return {
      cycles: new Map([
        [
          "c1",
          {
            id: "c1",
            status: "open",
            approved_by: null,
            approved_at: null,
            published_at: null,
          },
        ],
      ]),
      allocations: [],
      students: new Map([
        ["s1", { id: "s1", department_id: null }],
        ["s2", { id: "s2", department_id: null }],
        ["s3", { id: "s3", department_id: "d-old" }],
      ]),
    };
  }

  function runInTx(store, fn) {
    const snapshot = {
      cycles: new Map(
        Array.from(store.cycles.entries(), ([k, v]) => [k, { ...v }])
      ),
      allocations: store.allocations.map((a) => ({ ...a })),
      students: new Map(
        Array.from(store.students.entries(), ([k, v]) => [k, { ...v }])
      ),
    };
    try {
      return fn();
    } catch (err) {
      store.cycles = snapshot.cycles;
      store.allocations = snapshot.allocations;
      store.students = snapshot.students;
      throw err;
    }
  }

  function saveSimulation(store, permissions, cycleId, rows) {
    if (!permissions.has("department_selection.manage")) {
      throw Object.assign(new Error("Forbidden"), { code: "42501" });
    }
    return runInTx(store, () => {
      const cycle = store.cycles.get(cycleId);
      if (!cycle) throw Object.assign(new Error("Not found"), { code: "P0002" });
      if (cycle.status === "published") {
        throw Object.assign(new Error("already published"), { code: "55000" });
      }
      store.allocations = store.allocations.filter((a) => a.cycle_id !== cycleId);
      const seen = new Set();
      for (const r of rows) {
        if (seen.has(r.student_id)) {
          throw Object.assign(new Error("duplicate student"), { code: "23505" });
        }
        seen.add(r.student_id);
        store.allocations.push({
          cycle_id: cycleId,
          student_id: r.student_id,
          department_id: r.department_id,
          gpa_at_allocation: r.gpa_at_allocation,
          preference_matched: r.preference_matched,
          status: "draft",
        });
      }
      cycle.status = "simulated";
      cycle.approved_by = null;
      cycle.approved_at = null;
    });
  }

  function approveCycle(store, permissions, actorId, cycleId) {
    if (!permissions.has("department_selection.manage")) {
      throw Object.assign(new Error("Forbidden"), { code: "42501" });
    }
    return runInTx(store, () => {
      const cycle = store.cycles.get(cycleId);
      if (!cycle) throw Object.assign(new Error("Not found"), { code: "P0002" });
      if (cycle.status === "published") {
        throw Object.assign(new Error("already published"), { code: "55000" });
      }
      if (cycle.status !== "simulated" && cycle.status !== "pending_approval") {
        throw Object.assign(new Error("must be simulated before approval"), {
          code: "55000",
        });
      }
      const cycleAllocs = store.allocations.filter(
        (a) =>
          a.cycle_id === cycleId &&
          (a.status === "draft" || a.status === "approved")
      );
      if (cycleAllocs.length === 0) {
        throw Object.assign(new Error("No draft allocations exist"), {
          code: "55000",
        });
      }
      for (const a of cycleAllocs) a.status = "approved";
      cycle.status = "pending_approval";
      cycle.approved_by = actorId;
      cycle.approved_at = "2026-12-07T00:00:00Z";
    });
  }

  function publishCycle(store, permissions, cycleId) {
    if (!permissions.has("department_selection.manage")) {
      throw Object.assign(new Error("Forbidden"), { code: "42501" });
    }
    return runInTx(store, () => {
      const cycle = store.cycles.get(cycleId);
      if (!cycle) throw Object.assign(new Error("Not found"), { code: "P0002" });
      if (cycle.status === "published") {
        throw Object.assign(new Error("already published"), { code: "55000" });
      }
      if (!cycle.approved_at || cycle.status !== "pending_approval") {
        throw Object.assign(new Error("approved before publishing"), {
          code: "55000",
        });
      }
      for (const a of store.allocations) {
        if (a.cycle_id === cycleId) {
          a.status = "published";
          if (a.department_id) {
            const stu = store.students.get(a.student_id);
            if (stu) stu.department_id = a.department_id;
          }
        }
      }
      cycle.status = "published";
      cycle.published_at = "2026-12-07T01:00:00Z";
    });
  }

  const perms = new Set(["department_selection.manage"]);
  const store = createStore();

  // Cannot approve or publish before simulation
  assert.throws(() => approveCycle(store, perms, "u1", "c1"), (e) => e.code === "55000");
  assert.throws(() => publishCycle(store, perms, "c1"), (e) => e.code === "55000");

  // Empty simulation succeeds as simulated, but approve rejects empty allocations
  saveSimulation(store, perms, "c1", []);
  assert.equal(store.cycles.get("c1").status, "simulated");
  assert.throws(() => approveCycle(store, perms, "u1", "c1"), (e) => e.code === "55000");

  // Failed simulation with duplicate student rolls back prior rows atomically
  saveSimulation(store, perms, "c1", [
    { student_id: "s1", department_id: "d-cs", gpa_at_allocation: 3.9, preference_matched: 1 },
  ]);
  assert.throws(
    () =>
      saveSimulation(store, perms, "c1", [
        { student_id: "s1", department_id: "d-cs", gpa_at_allocation: 3.9, preference_matched: 1 },
        { student_id: "s1", department_id: "d-ee", gpa_at_allocation: 3.9, preference_matched: 2 },
      ]),
    (e) => e.code === "23505"
  );
  // Prior simulation remains intact after rollback
  assert.equal(store.allocations.length, 1);
  assert.equal(store.allocations[0].department_id, "d-cs");

  // Valid simulation with allocated + unallocated students
  saveSimulation(store, perms, "c1", [
    { student_id: "s1", department_id: "d-cs", gpa_at_allocation: 3.9, preference_matched: 1 },
    { student_id: "s2", department_id: "d-ee", gpa_at_allocation: 3.5, preference_matched: 2 },
    { student_id: "s3", department_id: null, gpa_at_allocation: 2.1, preference_matched: null },
  ]);

  // Cannot publish before approve
  assert.throws(() => publishCycle(store, perms, "c1"), (e) => e.code === "55000");

  // Approve -> pending_approval
  approveCycle(store, perms, "rep-1", "c1");
  assert.equal(store.cycles.get("c1").status, "pending_approval");
  assert.equal(store.cycles.get("c1").approved_by, "rep-1");
  assert.equal(store.allocations.every((a) => a.status === "approved"), true);

  // Re-simulating clears prior approval
  saveSimulation(store, perms, "c1", [
    { student_id: "s1", department_id: "d-cs", gpa_at_allocation: 3.9, preference_matched: 1 },
    { student_id: "s2", department_id: "d-ee", gpa_at_allocation: 3.5, preference_matched: 2 },
    { student_id: "s3", department_id: null, gpa_at_allocation: 2.1, preference_matched: null },
  ]);
  assert.equal(store.cycles.get("c1").status, "simulated");
  assert.equal(store.cycles.get("c1").approved_at, null);
  assert.throws(() => publishCycle(store, perms, "c1"), (e) => e.code === "55000");

  // Approve and publish -> bulk updates students where department_id IS NOT NULL
  approveCycle(store, perms, "rep-1", "c1");
  publishCycle(store, perms, "c1");
  assert.equal(store.cycles.get("c1").status, "published");
  assert.equal(store.students.get("s1").department_id, "d-cs");
  assert.equal(store.students.get("s2").department_id, "d-ee");
  assert.equal(store.students.get("s3").department_id, "d-old");

  // Published cycle cannot be re-simulated, re-approved, or re-published
  assert.throws(() => saveSimulation(store, perms, "c1", []), (e) => e.code === "55000");
  assert.throws(() => approveCycle(store, perms, "rep-1", "c1"), (e) => e.code === "55000");
  assert.throws(() => publishCycle(store, perms, "c1"), (e) => e.code === "55000");

  // Unauthorized user gets 42501
  assert.throws(
    () => saveSimulation(store, new Set(["students.view"]), "c1", []),
    (e) => e.code === "42501"
  );
});

test("6. Behavioral model: eligible student filtering, published-only results, repeat policy, and chunked pagination", () => {
  function calculateGpaWithPolicy(results, repeatPolicy) {
    let effective = results.filter((r) => r.is_published);
    if (repeatPolicy === "highest") {
      const byMod = new Map();
      for (const r of effective) {
        const prev = byMod.get(r.module_id);
        if (!prev || r.grade_point > prev.grade_point) {
          byMod.set(r.module_id, r);
        }
      }
      effective = Array.from(byMod.values());
    }
    let credits = 0;
    let weighted = 0;
    for (const r of effective) {
      credits += r.credits;
      weighted += r.credits * r.grade_point;
    }
    return credits > 0 ? Math.round((weighted / credits) * 1000) / 1000 : 0;
  }

  const mixedResults = [
    { module_id: "m1", credits: 3, grade_point: 2.0, is_published: true },
    { module_id: "m1", credits: 3, grade_point: 4.0, is_published: true },
    { module_id: "m2", credits: 3, grade_point: 4.0, is_published: false }, // unpublished must be ignored
  ];

  assert.equal(calculateGpaWithPolicy(mixedResults, "highest"), 4.0);
  assert.equal(calculateGpaWithPolicy(mixedResults, "all"), 3.0);

  // Chunked pagination model (>200 students, >1000 results)
  const candidateIds = Array.from({ length: 450 }, (_, i) => `stu-${i}`);
  const dbResults = candidateIds.flatMap((id) => [
    { student_id: id, module_id: "m1", credits: 3, grade_point: 3.5, is_published: true },
    { student_id: id, module_id: "m2", credits: 3, grade_point: 3.7, is_published: true },
    { student_id: id, module_id: "m3", credits: 3, grade_point: 4.0, is_published: true },
  ]); // 1,350 published rows

  const CHUNK = 200;
  const PAGE = 1000;
  const fetched = [];
  for (let i = 0; i < candidateIds.length; i += CHUNK) {
    const chunkSet = new Set(candidateIds.slice(i, i + CHUNK));
    const chunkRows = dbResults.filter((r) => r.is_published && chunkSet.has(r.student_id));
    for (let offset = 0; ; offset += PAGE) {
      const page = chunkRows.slice(offset, offset + PAGE);
      fetched.push(...page);
      if (page.length < PAGE) break;
    }
  }
  assert.equal(fetched.length, 1350);
});
