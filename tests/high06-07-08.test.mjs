import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(currentDir, "..");

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("HIGH-06 & MED-01: Student CSV validation normalizes registration_number, bounds strings, rejects duplicate index_number, and treats unknown department_code as error", () => {
  const csvSrc = read("src/lib/import/csv-students.ts");
  assert.match(csvSrc, /\.transform\(\(v\)\s*=>\s*v\.trim\(\)\.toUpperCase\(\)\)/);
  assert.match(csvSrc, /\.max\(40/);
  assert.match(csvSrc, /\.max\(160/);
  assert.match(csvSrc, /\.max\(254/);
  assert.match(csvSrc, /existingIndexNumbers/);
  assert.match(csvSrc, /Duplicate index number/);
  assert.match(csvSrc, /Unknown department code/);

  // Behavioral mirror for validateStudentImportRows
  function validateImport(rawRows, existingRegs, existingEmails, existingIndexes, validDepts) {
    const seenReg = new Set(Array.from(existingRegs).map((r) => r.trim().toUpperCase()));
    const seenEmail = new Set(Array.from(existingEmails).map((e) => e.trim().toLowerCase()));
    const seenIndex = new Set(Array.from(existingIndexes).map((i) => i.trim().toLowerCase()));
    const validRows = [];
    const duplicates = [];
    const errors = [];

    rawRows.forEach((raw, idx) => {
      const rowNumber = idx + 2;
      const reg = String(raw.registration_number ?? "").trim().toUpperCase();
      const email = String(raw.email ?? "").trim().toLowerCase();
      const indexNo = raw.index_number ? String(raw.index_number).trim() : null;
      const fullName = String(raw.full_name ?? "").trim();
      const deptCode = raw.department_code ? String(raw.department_code).trim().toUpperCase() : null;

      if (reg.length < 2 || reg.length > 40 || fullName.length < 2 || fullName.length > 160 || !email.includes("@")) {
        errors.push({ rowNumber, message: "Invalid row fields" });
        return;
      }
      if (deptCode && validDepts && !validDepts.has(deptCode)) {
        errors.push({ rowNumber, message: `Unknown department code "${deptCode}"` });
        return;
      }
      const idxKey = indexNo ? indexNo.toLowerCase() : null;
      if (seenReg.has(reg) || seenEmail.has(email) || (idxKey && seenIndex.has(idxKey))) {
        duplicates.push({
          rowNumber,
          reason: seenReg.has(reg)
            ? "Duplicate registration number"
            : seenEmail.has(email)
              ? "Duplicate email address"
              : "Duplicate index number",
        });
        return;
      }
      seenReg.add(reg);
      seenEmail.add(email);
      if (idxKey) seenIndex.add(idxKey);
      validRows.push({ registration_number: reg, email, index_number: indexNo, department_code: deptCode });
    });

    return { validRows, duplicates, errors };
  }

  const res = validateImport(
    [
      { registration_number: " eg/2024/0010 ", email: "A@UNI.EDU", full_name: "Alice", index_number: "IDX-1", department_code: "cse" },
      { registration_number: "EG/2024/0011", email: "b@uni.edu", full_name: "Bob", index_number: "idx-1", department_code: "CSE" },
      { registration_number: "EG/2024/0012", email: "c@uni.edu", full_name: "Carol", index_number: "IDX-EXISTING", department_code: "CSE" },
      { registration_number: "EG/2024/0013", email: "d@uni.edu", full_name: "Dan", department_code: "UNKNOWN" },
    ],
    new Set(),
    new Set(),
    new Set(["idx-existing"]),
    new Set(["CSE"])
  );

  assert.equal(res.validRows.length, 1);
  assert.equal(res.validRows[0].registration_number, "EG/2024/0010");
  assert.equal(res.validRows[0].email, "a@uni.edu");
  assert.equal(res.duplicates.length, 2);
  assert.equal(res.duplicates[0].reason, "Duplicate index number");
  assert.equal(res.duplicates[1].reason, "Duplicate index number");
  assert.equal(res.errors.length, 1);
  assert.match(res.errors[0].message, /Unknown department code/);
});

test("HIGH-06 & MED-01: Import and Export API routes enforce 401/403, scoped lookups, pagination, and CSV injection protection", () => {
  const importSrc = read("src/app/api/students/import/route.ts");
  assert.match(importSrc, /if \(!ctx\)[\s\S]*?status:\s*401/);
  assert.match(importSrc, /if \(!hasPermission\(ctx, "students\.import_export"\)\)[\s\S]*?status:\s*403/);
  assert.match(importSrc, /try\s*\{\s*rawBody\s*=\s*await\s*request\.json\(\)/);
  assert.match(importSrc, /filename:\s*z\.string\(\)[\s\S]*?\.max\(255\)/);
  assert.match(importSrc, /rows:\s*z[\s\S]*?\.min\(1[\s\S]*?\.max\(2000/);
  assert.match(importSrc, /\.in\("registration_number",\s*chunk\)/);
  assert.match(importSrc, /\.in\("email",\s*chunk\)/);
  assert.match(importSrc, /\.in\("index_number",\s*chunk\)/);
  assert.equal(
    /\.from\("students"\)\.select\("registration_number,\s*email"\)/.test(importSrc),
    false
  );
  assert.match(importSrc, /const \{ error: batchError \} = await supabase\.from\("student_import_batches"\)\.insert/);
  assert.match(importSrc, /if \(batchError\)/);

  const exportSrc = read("src/app/api/students/export/route.ts");
  assert.match(exportSrc, /if \(!ctx\)[\s\S]*?status:\s*401/);
  assert.match(exportSrc, /if \(!hasPermission\(ctx, "students\.import_export"\)\)[\s\S]*?status:\s*403/);
  assert.match(exportSrc, /EXPORT_CHUNK_SIZE\s*=\s*1000/);
  assert.match(exportSrc, /\.range\(from,\s*from \+ EXPORT_CHUNK_SIZE - 1\)/);
  assert.match(exportSrc, /\[=\+\\-@\\t\\r\]/);
  assert.match(exportSrc, /str\.includes\("\\r"\)/);
  // Next.js Route Handlers must not export non-HTTP helper symbols
  assert.equal(/export\s+function\s+escapeCsv/.test(exportSrc), false);

  // Behavioral check of escapeCsv
  const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
  function escapeCsv(val) {
    let str = String(val ?? "");
    if (FORMULA_TRIGGER_RE.test(str)) {
      str = `'${str}`;
    }
    return str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  }

  assert.equal(escapeCsv("=CMD()"), "'=CMD()");
  assert.equal(escapeCsv("+1+1"), "'+1+1");
  assert.equal(escapeCsv("-1+1"), "'-1+1");
  assert.equal(escapeCsv("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(escapeCsv("\t=1"), "'\t=1");
  assert.equal(escapeCsv("\r=1"), "\"'\r=1\"");
  assert.equal(escapeCsv("line1\rline2"), '"line1\rline2"');
  assert.equal(escapeCsv("Alice"), "Alice");
});

test("HIGH-07 & MED-05: Migration 023 hardens survey questions, survey_submissions, submit_survey_responses RPC, and analytics RPC", () => {
  const sql023 = read("supabase/migrations/023_survey_anonymity_and_analytics_rpcs.sql");
  assert.match(sql023, /BEGIN;/);
  assert.match(sql023, /COMMIT;/);

  // 1. Draft survey questions restricted
  assert.match(sql023, /DROP POLICY IF EXISTS "survey_questions_select" ON public\.survey_questions;/);
  assert.match(sql023, /CREATE POLICY "survey_questions_select" ON public\.survey_questions/);
  assert.match(sql023, /public\.has_permission\('surveys\.manage'\)/);
  assert.match(sql023, /s\.status <> 'draft'/);

  // 2. survey_submissions table + minimal grant + RLS
  assert.match(sql023, /CREATE TABLE IF NOT EXISTS public\.survey_submissions/);
  assert.match(sql023, /UNIQUE \(survey_id, respondent_id\)/);
  assert.match(sql023, /ALTER TABLE public\.survey_submissions ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql023, /GRANT SELECT ON TABLE public\.survey_submissions TO authenticated;/);
  assert.equal(/GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)\b[^;]*\bpublic\.survey_submissions\b/i.test(sql023), false);

  // 3. submit_survey_responses RPC
  assert.match(sql023, /CREATE OR REPLACE FUNCTION public\.submit_survey_responses\(/);
  assert.match(sql023, /SECURITY DEFINER[\s\S]*?SET search_path = ''/);
  assert.match(sql023, /v_survey\.status <> 'active'/);
  assert.match(sql023, /v_survey\.closes_at <= pg_catalog\.now\(\)/);
  assert.match(sql023, /INSERT INTO public\.survey_submissions \(survey_id, respondent_id\)/);
  assert.match(sql023, /IF v_survey\.is_anonymous = TRUE THEN[\s\S]*?VALUES \(p_survey_id, v_question_id, NULL, v_answer\)/);
  assert.match(sql023, /REVOKE ALL ON FUNCTION public\.submit_survey_responses\(UUID, JSONB\) FROM PUBLIC, anon;/);
  assert.match(sql023, /GRANT EXECUTE ON FUNCTION public\.submit_survey_responses\(UUID, JSONB\) TO authenticated;/);

  // 4. get_admin_analytics_summary RPC
  assert.match(sql023, /CREATE OR REPLACE FUNCTION public\.get_admin_analytics_summary\(\)/);
  assert.match(sql023, /public\.has_permission\('analytics\.view'\)/);
  assert.match(sql023, /REVOKE ALL ON FUNCTION public\.get_admin_analytics_summary\(\) FROM PUBLIC, anon;/);
  assert.match(sql023, /GRANT EXECUTE ON FUNCTION public\.get_admin_analytics_summary\(\) TO authenticated;/);
});

test("HIGH-07 & MED-05: Survey Admin, Portal Client, and Admin Responses page enforce anonymity, question types, and pagination", () => {
  const adminSrc = read("src/components/admin/surveys-admin.tsx");
  assert.match(adminSrc, /single_choice/);
  assert.match(adminSrc, /multiple_choice/);
  assert.match(adminSrc, /rating/);
  assert.match(adminSrc, /text/);
  assert.match(adminSrc, /is_anonymous/);
  assert.match(adminSrc, /closes_at/);
  // Questions are validated before updating survey in handleSaveEdit
  const validateIdx = adminSrc.indexOf("validatedQuestions.push");
  const surveyUpdateIdx = adminSrc.search(/\.from\("surveys"\)\s*\.update\(/);
  assert.ok(validateIdx !== -1 && surveyUpdateIdx !== -1 && validateIdx < surveyUpdateIdx);

  const portalSrc = read("src/components/portal/surveys-client.tsx");
  assert.match(portalSrc, /submit_survey_responses/);
  assert.match(portalSrc, /survey_submissions/);
  assert.match(portalSrc, /multiple_choice/);
  assert.match(portalSrc, /rating/);
  assert.match(portalSrc, /Textarea/);
  assert.match(portalSrc, /userId,/);
  assert.match(portalSrc, /userRoles,/);
  assert.match(portalSrc, /surveys,/);
  assert.match(portalSrc, /existingResponses,/);

  const responsesPageSrc = read("src/app/admin/surveys/[id]/responses/page.tsx");
  assert.match(responsesPageSrc, /\.range\(rangeFrom,\s*rangeTo\)/);
  assert.match(responsesPageSrc, /count:\s*"exact"/);
  // Anonymous responses must NEVER resolve student/profile identities, even for batch_owner
  assert.match(responsesPageSrc, /if \(!loadError && responseList\.length > 0 && !isAnonymous\)/);
  assert.match(responsesPageSrc, /buildRespondentSubmissions\(\{\s*isAnonymous,/);
  assert.equal(responsesPageSrc.includes("isAnonymous && !isBatchOwner"), false);
});

test("HIGH-08 & HIGH-10: Analytics uses SQL RPC, Students uses server pagination + dynamic imports, and Notifications uses broadcast API", () => {
  const analyticsSrc = read("src/app/admin/analytics/page.tsx");
  assert.match(analyticsSrc, /get_admin_analytics_summary/);
  assert.equal(analyticsSrc.includes('.from("students")'), false);
  assert.equal(analyticsSrc.includes('.from("results")'), false);

  const studentsPageSrc = read("src/app/admin/students/page.tsx");
  assert.match(studentsPageSrc, /searchParams/);
  assert.match(studentsPageSrc, /\.range\(from,\s*to\)/);
  assert.match(studentsPageSrc, /count:\s*"exact"/);
  assert.match(studentsPageSrc, /totalCount=/);

  const studentsMgrSrc = read("src/components/admin/students-manager.tsx");
  assert.equal(/^import\s+Papa\s+from/m.test(studentsMgrSrc), false);
  assert.equal(/^import\s+\*\s+as\s+XLSX\s+from/m.test(studentsMgrSrc), false);
  assert.match(studentsMgrSrc, /import\("papaparse"\)/);
  assert.match(studentsMgrSrc, /import\("xlsx"\)/);
  assert.match(studentsMgrSrc, /setStudents\(initialStudents\)/);
  assert.match(studentsMgrSrc, /if \(page > totalPages\)/);
  assert.match(studentsMgrSrc, /const \[importing, setImporting\] = React\.useState\(false\)/);
  assert.match(studentsMgrSrc, /catch\s*\(err\)/);

  const broadcastRouteSrc = read("src/app/api/admin/notifications/broadcast/route.ts");
  assert.match(broadcastRouteSrc, /getAuthContext\(\)/);
  assert.match(broadcastRouteSrc, /status:\s*401/);
  assert.match(broadcastRouteSrc, /hasPermission\(ctx,\s*"notifications\.send"\)/);
  assert.match(broadcastRouteSrc, /status:\s*403/);
  assert.match(broadcastRouteSrc, /createAdminClient\(\)/);
  assert.match(broadcastRouteSrc, /\.range\(from,\s*from \+ PROFILE_CHUNK_SIZE - 1\)/);
  assert.match(broadcastRouteSrc, /recordAuditLog/);

  const notifPageSrc = read("src/app/admin/notifications/page.tsx");
  assert.match(notifPageSrc, /head:\s*true/);
  assert.equal(notifPageSrc.includes("recipientIds="), false);

  const notifSenderSrc = read("src/components/admin/notifications-sender.tsx");
  assert.match(notifSenderSrc, /\/api\/admin\/notifications\/broadcast/);
  assert.equal(notifSenderSrc.includes("@/lib/supabase/client"), false);
});
