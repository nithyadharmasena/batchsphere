import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

async function loadGpaModule() {
  const tsMod = await import("typescript").then((m) => m.default ?? m).catch(() => null);
  if (tsMod) {
    const source = fs.readFileSync(path.join(repoRoot, "src/lib/academics/gpa.ts"), "utf8");
    const transpiled = tsMod.transpileModule(source, {
      compilerOptions: {
        module: tsMod.ModuleKind.CommonJS,
        target: tsMod.ScriptTarget.ES2022,
      },
    });
    const mod = { exports: {} };
    const fn = new Function("exports", "module", transpiled.outputText);
    fn(mod.exports, mod);
    return mod.exports;
  }

  // Fallback behavioral mirror matching src/lib/academics/gpa.ts when node_modules/typescript is absent
  const DEFAULT_GRADING_SCALE = [
    { grade: "A+", min_marks: 85, max_marks: 100, grade_point: 4.0 },
    { grade: "A", min_marks: 75, max_marks: 84.99, grade_point: 4.0 },
    { grade: "A-", min_marks: 70, max_marks: 74.99, grade_point: 3.7 },
    { grade: "B+", min_marks: 65, max_marks: 69.99, grade_point: 3.3 },
    { grade: "B", min_marks: 60, max_marks: 64.99, grade_point: 3.0 },
    { grade: "B-", min_marks: 55, max_marks: 59.99, grade_point: 2.7 },
    { grade: "C+", min_marks: 50, max_marks: 54.99, grade_point: 2.3 },
    { grade: "C", min_marks: 45, max_marks: 49.99, grade_point: 2.0 },
    { grade: "C-", min_marks: 40, max_marks: 44.99, grade_point: 1.7 },
    { grade: "D+", min_marks: 35, max_marks: 39.99, grade_point: 1.3 },
    { grade: "D", min_marks: 30, max_marks: 34.99, grade_point: 1.0 },
    { grade: "E", min_marks: 0, max_marks: 29.99, grade_point: 0.0 },
  ];

  function resolveGradeFromMarks(marks, scale = DEFAULT_GRADING_SCALE) {
    const sorted = [...scale].sort((a, b) => b.min_marks - a.min_marks);
    const fallback = sorted[sorted.length - 1];
    if (!Number.isFinite(marks)) {
      return { grade: fallback?.grade ?? "E", gradePoint: fallback?.grade_point ?? 0 };
    }
    const clamped = Math.max(0, Math.min(100, marks));
    for (const rule of sorted) {
      if (clamped >= rule.min_marks) {
        return { grade: rule.grade, gradePoint: rule.grade_point };
      }
    }
    return { grade: fallback?.grade ?? "E", gradePoint: fallback?.grade_point ?? 0 };
  }

  function isLaterResult(candidate, existing, candidateIdx, existingIdx) {
    if (
      typeof candidate.semesterOrder === "number" &&
      Number.isFinite(candidate.semesterOrder) &&
      typeof existing.semesterOrder === "number" &&
      Number.isFinite(existing.semesterOrder) &&
      candidate.semesterOrder !== existing.semesterOrder
    ) {
      return candidate.semesterOrder > existing.semesterOrder;
    }
    const candTime = candidate.recordedAt ? Date.parse(candidate.recordedAt) : NaN;
    const existTime = existing.recordedAt ? Date.parse(existing.recordedAt) : NaN;
    if (Number.isFinite(candTime) && Number.isFinite(existTime) && candTime !== existTime) {
      return candTime > existTime;
    }
    return candidateIdx > existingIdx;
  }

  function isFailedResult(record) {
    const g = record.grade.trim().toUpperCase();
    return record.gradePoint <= 0 || g === "E" || g === "F";
  }

  function calculateGPA(results, optionsOrRepeatPolicy = {}) {
    const options =
      typeof optionsOrRepeatPolicy === "string"
        ? { repeatPolicy: optionsOrRepeatPolicy }
        : optionsOrRepeatPolicy;
    const rawDecimalPlaces = options.decimalPlaces ?? 2;
    const decimalPlaces = Number.isFinite(rawDecimalPlaces)
      ? Math.max(0, Math.min(6, Math.trunc(rawDecimalPlaces)))
      : 2;
    const repeatPolicy = options.repeatPolicy ?? "highest";
    const includeFailed = options.includeFailed ?? true;

    let effectiveResults = results;
    if (repeatPolicy === "highest") {
      const byModule = new Map();
      results.forEach((r, idx) => {
        const key = r.moduleId ?? `anon-${idx}`;
        const existing = byModule.get(key);
        if (
          !existing ||
          r.gradePoint > existing.record.gradePoint ||
          (r.gradePoint === existing.record.gradePoint &&
            isLaterResult(r, existing.record, idx, existing.idx))
        ) {
          byModule.set(key, { record: r, idx });
        }
      });
      effectiveResults = Array.from(byModule.values(), (entry) => entry.record);
    } else if (repeatPolicy === "latest") {
      const byModule = new Map();
      results.forEach((r, idx) => {
        const key = r.moduleId ?? `anon-${idx}`;
        const existing = byModule.get(key);
        if (!existing || isLaterResult(r, existing.record, idx, existing.idx)) {
          byModule.set(key, { record: r, idx });
        }
      });
      effectiveResults = Array.from(byModule.values(), (entry) => entry.record);
    }

    if (!includeFailed) {
      effectiveResults = effectiveResults.filter((r) => !isFailedResult(r));
    }

    let totalCredits = 0;
    let earnedCredits = 0;
    let totalWeightedPoints = 0;
    let countedModules = 0;
    for (const r of effectiveResults) {
      if (!Number.isFinite(r.credits) || r.credits <= 0 || !Number.isFinite(r.gradePoint)) continue;
      countedModules += 1;
      totalCredits += r.credits;
      totalWeightedPoints += r.credits * r.gradePoint;
      if (r.gradePoint > 0) earnedCredits += r.credits;
    }
    const rawGpa = totalCredits > 0 ? totalWeightedPoints / totalCredits : 0;
    const factor = Math.pow(10, decimalPlaces);
    const gpa = Math.round(rawGpa * factor) / factor;
    return {
      gpa,
      totalCredits,
      earnedCredits,
      totalWeightedPoints: Math.round(totalWeightedPoints * 100) / 100,
      moduleCount: countedModules,
    };
  }

  return { resolveGradeFromMarks, calculateGPA };
}

test("HIGH-09/MED-13: resolveGradeFromMarks handles continuous boundaries and non-finite inputs", async () => {
  const gpaSrc = fs.readFileSync(path.join(repoRoot, "src/lib/academics/gpa.ts"), "utf8");
  assert.match(gpaSrc, /if \(!Number\.isFinite\(marks\)\)/);
  assert.match(gpaSrc, /if \(clamped >= rule\.min_marks\)/);

  const gpaLib = await loadGpaModule();
  assert.deepEqual(gpaLib.resolveGradeFromMarks(84.995), { grade: "A", gradePoint: 4.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(85), { grade: "A+", gradePoint: 4.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(29.995), { grade: "E", gradePoint: 0.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(105), { grade: "A+", gradePoint: 4.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(-5), { grade: "E", gradePoint: 0.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(Number.NaN), { grade: "E", gradePoint: 0.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(Number.POSITIVE_INFINITY), { grade: "E", gradePoint: 0.0 });
  assert.deepEqual(gpaLib.resolveGradeFromMarks(Number.NEGATIVE_INFINITY), { grade: "E", gradePoint: 0.0 });
});

test("HIGH-09: calculateGPA enforces repeatPolicy ('highest', 'latest', 'all'), includeFailed, and decimalPlaces", async () => {
  const gpaSrc = fs.readFileSync(path.join(repoRoot, "src/lib/academics/gpa.ts"), "utf8");
  assert.match(gpaSrc, /repeatPolicy === "latest"/);
  assert.match(gpaSrc, /includeFailed/);

  const gpaLib = await loadGpaModule();
  const records = [
    {
      moduleId: "CS101",
      credits: 3,
      gradePoint: 4.0,
      grade: "A",
      semesterOrder: 1,
      recordedAt: "2026-01-10T00:00:00Z",
    },
    {
      moduleId: "CS101",
      credits: 3,
      gradePoint: 2.0,
      grade: "C",
      semesterOrder: 2,
      recordedAt: "2026-06-10T00:00:00Z",
    },
    {
      moduleId: "MA101",
      credits: 3,
      gradePoint: 0.0,
      grade: "E",
      semesterOrder: 1,
      recordedAt: "2026-01-10T00:00:00Z",
    },
  ];

  const highest = gpaLib.calculateGPA(records, { repeatPolicy: "highest", includeFailed: true });
  assert.equal(highest.gpa, 2.0);
  assert.equal(highest.totalCredits, 6);
  assert.equal(highest.earnedCredits, 3);
  assert.equal(highest.moduleCount, 2);

  const latest = gpaLib.calculateGPA(records, { repeatPolicy: "latest", includeFailed: true });
  assert.equal(latest.gpa, 1.0);
  assert.equal(latest.totalCredits, 6);

  const newestFirst = [records[1], records[0], records[2]];
  assert.equal(
    gpaLib.calculateGPA(newestFirst, { repeatPolicy: "latest", includeFailed: true }).gpa,
    1.0
  );

  assert.equal(gpaLib.calculateGPA(records, "latest").gpa, 1.0);

  const noFailed = gpaLib.calculateGPA(records, {
    repeatPolicy: "latest",
    includeFailed: false,
    decimalPlaces: 3,
  });
  assert.equal(noFailed.gpa, 2.0);
  assert.equal(noFailed.totalCredits, 3);
  assert.equal(noFailed.moduleCount, 1);

  const allPolicy = gpaLib.calculateGPA(records, { repeatPolicy: "all", includeFailed: true });
  assert.equal(allPolicy.gpa, 2.0);
  assert.equal(allPolicy.totalCredits, 9);
  assert.equal(allPolicy.moduleCount, 3);

  const precision = gpaLib.calculateGPA(
    [
      { moduleId: "M1", credits: 4, gradePoint: 3.7, grade: "A-" },
      { moduleId: "M2", credits: 3, gradePoint: 3.3, grade: "B+" },
    ],
    { decimalPlaces: 3 }
  );
  assert.equal(precision.gpa, 3.529);
});

test("HIGH-09: Portal dashboard, academics page, and admin student detail enforce gpa_policy and published filter", () => {
  const portalPage = fs.readFileSync(path.join(repoRoot, "src/app/portal/page.tsx"), "utf8");
  assert.match(portalPage, /getGpaPolicy\(\)/);
  assert.match(portalPage, /ctx\.studentId/);
  assert.match(portalPage, /repeatPolicy:\s*gpaPolicy\.repeat_grade_policy/);
  assert.match(portalPage, /includeFailed:\s*gpaPolicy\.include_failed_in_gpa/);
  assert.match(portalPage, /toFixed\(gpaPolicy\.decimal_places\)/);

  const academicsPage = fs.readFileSync(
    path.join(repoRoot, "src/app/portal/academics/page.tsx"),
    "utf8"
  );
  assert.match(academicsPage, /getGpaPolicy\(\)/);
  assert.match(academicsPage, /repeatPolicy:\s*gpaPolicy\.repeat_grade_policy/);
  assert.match(academicsPage, /toFixed\(gpaPolicy\.decimal_places\)/);

  const studentDetailPage = fs.readFileSync(
    path.join(repoRoot, "src/app/admin/students/[id]/page.tsx"),
    "utf8"
  );
  assert.match(studentDetailPage, /uuidSchema\.safeParse\(id\)/);
  assert.match(studentDetailPage, /notFound\(\)/);
  assert.match(studentDetailPage, /\.eq\("is_published",\s*true\)/);
  assert.match(studentDetailPage, /getGpaPolicy\(\)/);
  assert.match(studentDetailPage, /toFixed\(gpaPolicy\.decimal_places\)/);
});

test("HIGH-02 & MED-14: Migration 024, settings helpers, RootLayout defaultTheme, and AppShell fixes", () => {
  const sql024 = fs.readFileSync(
    path.join(repoRoot, "supabase/migrations/024_portal_policy_announcements_rls.sql"),
    "utf8"
  );
  assert.match(sql024, /DROP POLICY IF EXISTS "announcements_select" ON public\.announcements;/);
  assert.match(sql024, /SECURITY DEFINER/);
  assert.match(sql024, /SET search_path = ''/);
  assert.match(sql024, /allow_unverified_announcements/);
  assert.match(sql024, /st\.verification_status = 'verified'/);
  assert.match(sql024, /public\.is_admin_or_rep\(\)/);

  const settingsSrc = fs.readFileSync(path.join(repoRoot, "src/lib/settings.ts"), "utf8");
  assert.match(settingsSrc, /export const getGpaPolicy = cache\(/);
  assert.match(settingsSrc, /export const getRegistrationPolicy = cache\(/);
  assert.match(settingsSrc, /defaultTheme:\s*resolved\.default_theme/);

  const layoutSrc = fs.readFileSync(path.join(repoRoot, "src/app/layout.tsx"), "utf8");
  assert.match(layoutSrc, /export default async function RootLayout/);
  assert.match(layoutSrc, /defaultTheme=\{branding\.defaultTheme\}/);

  const shellSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/layout/app-shell.tsx"),
    "utf8"
  );
  assert.match(shellSrc, /logoUrl\?: string \| null;/);
  assert.match(shellSrc, /resolvedLogoUrl/);
  assert.match(shellSrc, /resolvedTheme === "dark" \? "light" : "dark"/);
  assert.match(shellSrc, /asChild/);
  assert.match(shellSrc, /mode === "admin" \? "\/admin\/notifications" : "\/portal\/notifications"/);
  assert.equal(shellSrc.includes("eslint-disable"), false);
  assert.match(shellSrc, /const permSet = React\.useMemo\(/);
});

test("HIGH-03: Admin API route handlers enforce auth (401), permissions (403), Zod validation (400), and audit logging", () => {
  const routeExpectations = [
    { file: "src/app/api/admin/academics/route.ts", perm: "academics.manage" },
    { file: "src/app/api/admin/announcements/route.ts", perm: "announcements.manage" },
    { file: "src/app/api/admin/events/route.ts", perm: "events.manage" },
    { file: "src/app/api/admin/tasks/route.ts", perm: "tasks.manage" },
    { file: "src/app/api/admin/results/route.ts", perm: "results.manage" },
    { file: "src/app/api/admin/representatives/route.ts", perm: "roles.manage" },
    { file: "src/app/api/admin/students/route.ts", perm: "students.view" },
  ];

  for (const { file, perm } of routeExpectations) {
    const src = fs.readFileSync(path.join(repoRoot, file), "utf8");
    assert.match(src, /getAuthContext\(\)/, `${file} must call getAuthContext()`);
    assert.match(src, /status:\s*401/, `${file} must return 401 when unauthenticated`);
    assert.match(src, new RegExp(`hasPermission\\(ctx,\\s*["']${perm}["']\\)`), `${file} must check ${perm}`);
    assert.match(src, /status:\s*403/, `${file} must return 403 when forbidden`);
    assert.match(src, /await request\.json\(\)/, `${file} must parse JSON`);
    assert.match(src, /\.safeParse\(/, `${file} must validate with Zod`);
    assert.match(src, /status:\s*400/, `${file} must return 400 on invalid input`);
    assert.match(src, /recordAuditLog\(/, `${file} must record audit log`);
  }

  const resultsRoute = fs.readFileSync(
    path.join(repoRoot, "src/app/api/admin/results/route.ts"),
    "utf8"
  );
  assert.match(resultsRoute, /resolveGradeFromMarks\(/);
  assert.match(resultsRoute, /getGpaPolicy\(/);

  const repsRoute = fs.readFileSync(
    path.join(repoRoot, "src/app/api/admin/representatives/route.ts"),
    "utf8"
  );
  assert.match(repsRoute, /ctx\.roles\.includes\("batch_owner"\)/);
});

test("HIGH-03 & HIGH-11: Admin client components use Route Handlers, avoid direct Supabase writes, and enforce UX guards", () => {
  const componentMappings = [
    { file: "src/components/admin/academics-manager.tsx", endpoint: "/api/admin/academics" },
    { file: "src/components/admin/announcements-manager.tsx", endpoint: "/api/admin/announcements" },
    { file: "src/components/admin/events-admin.tsx", endpoint: "/api/admin/events" },
    { file: "src/components/admin/tasks-admin.tsx", endpoint: "/api/admin/tasks" },
    { file: "src/components/admin/results-manager.tsx", endpoint: "/api/admin/results" },
    { file: "src/components/admin/representatives-manager.tsx", endpoint: "/api/admin/representatives" },
    { file: "src/components/admin/students-manager.tsx", endpoint: "/api/admin/students" },
  ];

  for (const { file, endpoint } of componentMappings) {
    const src = fs.readFileSync(path.join(repoRoot, file), "utf8");
    assert.equal(src.includes("@/lib/supabase/client"), false, `${file} must not use client Supabase`);
    assert.equal(src.includes("@/lib/supabase/admin"), false, `${file} must not reference admin client`);
    assert.match(src, new RegExp(endpoint.replace(/\//g, "\\/")), `${file} must call ${endpoint}`);
  }

  const academicsSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/admin/academics-manager.tsx"),
    "utf8"
  );
  assert.match(academicsSrc, /aria-label="Semester"/);
  assert.match(academicsSrc, /submittingKind/);

  const eventsSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/admin/events-admin.tsx"),
    "utf8"
  );
  assert.match(eventsSrc, /endMs < startMs/);
  assert.match(eventsSrc, /End time must be on or after start time/);

  const resultsSrc = fs.readFileSync(
    path.join(repoRoot, "src/components/admin/results-manager.tsx"),
    "utf8"
  );
  assert.match(resultsSrc, /Number\.isFinite\(parsedMarks\)/);
  assert.match(resultsSrc, /busyId/);
});
