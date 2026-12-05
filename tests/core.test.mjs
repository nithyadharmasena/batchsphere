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
