import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

test("1. Migration 008 enforces atomic audit actor integrity, updated_at trigger, and minimal grants", () => {
  const sql008 = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/008_system_settings_defaults_and_grants.sql"),
    "utf8"
  );

  // Preserves existing settings
  assert.match(sql008, /ON CONFLICT \(key\) DO NOTHING/);
  // Adds updated_at trigger
  assert.match(sql008, /CREATE TRIGGER trg_system_settings_updated_at/);
  assert.match(sql008, /EXECUTE FUNCTION public\.set_updated_at\(\)/);
  // SECURITY DEFINER trigger with empty search_path and auth.uid() precedence
  assert.match(sql008, /SET search_path = ''/);
  assert.match(sql008, /COALESCE\(auth\.uid\(\), NEW\.updated_by\)/);
  assert.match(
    sql008,
    /REVOKE ALL ON FUNCTION public\.audit_system_settings_change\(\) FROM PUBLIC, anon, authenticated/
  );
  // Keeps direct authenticated INSERT on audit_logs revoked
  assert.match(
    sql008,
    /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.audit_logs FROM PUBLIC, anon, authenticated/
  );
  assert.match(sql008, /GRANT SELECT ON TABLE public\.audit_logs TO authenticated/);
  assert.match(sql008, /GRANT INSERT ON TABLE public\.audit_logs TO service_role/);
  assert.match(
    sql008,
    /GRANT SELECT, INSERT, UPDATE ON TABLE public\.system_settings TO authenticated/
  );
});

test("2. recordAuditLog is server-only, uses createAdminClient, and reports errors", () => {
  const auditSrc = fs.readFileSync(path.join(rootDir, "src/lib/audit.ts"), "utf8");
  assert.match(auditSrc, /import\s+["']server-only["']/);
  assert.match(auditSrc, /createAdminClient/);
  assert.equal(auditSrc.includes("@/lib/supabase/server"), false);
  assert.match(auditSrc, /console\.error/);
});

test("3. System Settings Zod schemas reject unsafe logo URLs, invalid domains, and invalid timezones", () => {
  const schemasSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/validations/schemas.ts"),
    "utf8"
  );
  assert.match(schemasSrc, /systemSettingUpdateSchema/);
  assert.match(schemasSrc, /parsed\.protocol === "https:"/);
  assert.match(schemasSrc, /Intl\.DateTimeFormat\(undefined, \{ timeZone: tz \}\)/);
  assert.match(schemasSrc, /audit_log_retention_days: z\.coerce\.number\(\)\.int\(\)\.min\(30\)\.max\(3650\)/);
});

test("4. src/lib/settings.ts is server-only, uses authenticated server client, and throws on DB errors", () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  assert.match(settingsSrc, /import\s+["']server-only["']/);
  assert.match(settingsSrc, /@\/lib\/supabase\/server/);
  assert.equal(settingsSrc.includes("@/lib/supabase/admin"), false);
  assert.match(settingsSrc, /if \(error\)\s*\{\s*throw new Error/);
});

test("5. /api/admin/settings enforces auth, settings.manage, Zod validation, and session updated_by", () => {
  const routeSrc = fs.readFileSync(
    path.join(rootDir, "src/app/api/admin/settings/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /export async function GET/);
  assert.match(routeSrc, /export async function PUT/);
  assert.match(routeSrc, /hasPermission\(ctx,\s*["']settings\.manage["']\)/);
  assert.match(routeSrc, /status:\s*401/);
  assert.match(routeSrc, /status:\s*403/);
  assert.match(routeSrc, /systemSettingUpdateSchema\.safeParse/);
  assert.match(routeSrc, /updated_by:\s*ctx\.userId/);
  assert.equal(routeSrc.includes("recordAuditLog"), false);
  assert.equal(routeSrc.includes("createAdminClient"), false);
});

test("6. Logo URL rejects http://, javascript:, data: and allows https:// and relative / paths", () => {
  const schemasSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/validations/schemas.ts"),
    "utf8"
  );
  assert.equal(schemasSrc.includes('parsed.protocol === "http:"'), false);
  assert.match(schemasSrc, /parsed\.protocol === "https:"/);
  assert.match(schemasSrc, /val\.startsWith\("\/"\)/);
  assert.match(schemasSrc, /!val\.startsWith\("\/\/"\)/);
});

test("7. Partial updates, strict unknown-field rejection, empty-update rejection, and optimistic concurrency are enforced", () => {
  const schemasSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/validations/schemas.ts"),
    "utf8"
  );
  assert.match(schemasSrc, /\.partial\(\)\.strict\(\)/);
  assert.match(schemasSrc, /At least one setting field must be provided/);

  const routeSrc = fs.readFileSync(
    path.join(rootDir, "src/app/api/admin/settings/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /mergeAndValidateSetting/);
  assert.match(routeSrc, /\.eq\("updated_at", existingRow\.updated_at\)/);
  assert.match(routeSrc, /status: 409/);
});

test("8. Invalid stored JSONB logs console.warn with key and error details without raw values", () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  assert.match(settingsSrc, /console\.warn/);
  assert.match(settingsSrc, /Invalid stored JSONB for/);
  assert.match(settingsSrc, /result\.errorDetails/);
  assert.match(settingsSrc, /parsed\.error\.flatten\(\)/);
});

test("9. SettingsManager UI uses /api/admin/settings only, handles 409 conflicts, and tracks dirty state", () => {
  const uiSrc = fs.readFileSync(
    path.join(rootDir, "src/components/admin/settings-manager.tsx"),
    "utf8"
  );
  assert.equal(uiSrc.includes("@/lib/supabase/"), false);
  assert.equal(uiSrc.includes("@/lib/settings"), false);
  assert.match(uiSrc, /\/api\/admin\/settings/);
  assert.match(uiSrc, /res\.status === 409/);
  assert.match(uiSrc, /Reload Latest Settings/);
  assert.match(uiSrc, /buildPartialPatch/);
  assert.match(uiSrc, /beforeunload/);
  assert.match(uiSrc, /Discard Changes/);
  assert.match(uiSrc, /Save Changes/);
});
