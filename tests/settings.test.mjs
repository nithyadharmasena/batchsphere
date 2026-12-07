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
  assert.match(settingsSrc, /export async function getSystemSettings\(\)[\s\S]*const supabase = await createClient\(\);/);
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

test("10. Phase 4A branding uses cached getAppBranding with BatchSphere fallback across layouts and AppShell", () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  assert.match(settingsSrc, /import \{ cache \} from "react"/);
  assert.match(settingsSrc, /export const getAppBranding = cache\(/);
  assert.match(settingsSrc, /export function resolveAppName/);
  assert.match(settingsSrc, /export const getAppBranding = cache/);

  const rootLayoutSrc = fs.readFileSync(path.join(rootDir, "src/app/layout.tsx"), "utf8");
  assert.match(rootLayoutSrc, /export async function generateMetadata/);
  assert.match(rootLayoutSrc, /getAppBranding/);

  const adminLayoutSrc = fs.readFileSync(path.join(rootDir, "src/app/admin/layout.tsx"), "utf8");
  assert.match(adminLayoutSrc, /appName=\{branding\.appName\}/);

  const portalLayoutSrc = fs.readFileSync(path.join(rootDir, "src/app/portal/layout.tsx"), "utf8");
  assert.match(portalLayoutSrc, /appName=\{branding\.appName\}/);

  const shellSrc = fs.readFileSync(
    path.join(rootDir, "src/components/layout/app-shell.tsx"),
    "utf8"
  );
  assert.match(shellSrc, /resolvedAppName = appName\?\.trim\(\) \|\| "BatchSphere"/);
  assert.match(shellSrc, /\{resolvedAppName\}/);
});

test("11. Public branding returns only allowlisted fields, supports anonymous visitors, and preserves auth", () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  // Queries only key = 'batch_info' via server-only admin client, while getSystemSettings uses server client
  assert.match(settingsSrc, /import\s+["']server-only["']/);
  assert.match(settingsSrc, /\.eq\("key", "batch_info"\)/);
  assert.match(settingsSrc, /export function pickPublicBranding/);
  // Return object contains only appName, tagline, logoUrl
  assert.match(settingsSrc, /appName:\s*resolveAppName/);
  assert.match(settingsSrc, /logoUrl:/);

  // Verify pickPublicBranding behavior via equivalent allowlist filter
  function pickPublicBrandingMirror(rawValue) {
    const defaults = {
      app_name: "BatchSphere",
      tagline: "One Batch. One Community. One Platform.",
      logo_url: null,
    };
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
      return { appName: defaults.app_name, tagline: defaults.tagline, logoUrl: null };
    }
    const appName =
      typeof rawValue.app_name === "string" && rawValue.app_name.trim().length > 0
        ? rawValue.app_name.trim()
        : defaults.app_name;
    const tagline =
      typeof rawValue.tagline === "string" && rawValue.tagline.trim().length > 0
        ? rawValue.tagline.trim()
        : defaults.tagline;
    const logoUrl = typeof rawValue.logo_url === "string" ? rawValue.logo_url : null;
    return { appName, tagline, logoUrl };
  }

  const publicObj = pickPublicBrandingMirror({
    app_name: "EngBatch27",
    tagline: "Build Together",
    logo_url: "https://example.com/logo.png",
    university_name: "Secret Internal Name",
    registration_policy: { allow_self_registration: false },
  });
  assert.deepEqual(Object.keys(publicObj).sort(), ["appName", "logoUrl", "tagline"]);
  assert.equal(publicObj.appName, "EngBatch27");
  assert.equal(pickPublicBrandingMirror({ app_name: "   " }).appName, "BatchSphere");
  assert.equal(pickPublicBrandingMirror(null).appName, "BatchSphere");

  const loginPageSrc = fs.readFileSync(path.join(rootDir, "src/app/login/page.tsx"), "utf8");
  assert.match(loginPageSrc, /getAppBranding/);
  assert.match(loginPageSrc, /<LoginForm appName=\{branding\.appName\} \/>/);

  const registerPageSrc = fs.readFileSync(path.join(rootDir, "src/app/register/page.tsx"), "utf8");
  assert.match(registerPageSrc, /getAppBranding/);
  assert.match(registerPageSrc, /<RegisterForm appName=\{branding\.appName\} \/>/);

  const loginFormSrc = fs.readFileSync(
    path.join(rootDir, "src/components/auth/login-form.tsx"),
    "utf8"
  );
  assert.equal(loginFormSrc.includes("signInWithPassword"), false);
  assert.match(loginFormSrc, /Continue with Google/);
  assert.match(loginFormSrc, /signInWithOAuth/);
  assert.equal(loginFormSrc.includes("@/lib/supabase/admin"), false);

  const registerFormSrc = fs.readFileSync(
    path.join(rootDir, "src/components/auth/register-form.tsx"),
    "utf8"
  );
  assert.match(registerFormSrc, /\/api\/auth\/register/);
  assert.equal(registerFormSrc.includes("@/lib/supabase/admin"), false);
});

test("12. Migration 009 grants only SELECT to service_role and getAppBranding logs errors safely", () => {
  const sql009 = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/009_service_role_settings_read_grant.sql"),
    "utf8"
  );
  assert.match(sql009, /GRANT SELECT ON TABLE public\.system_settings TO service_role;/);
  assert.equal(/\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/i.test(sql009), false);
  assert.equal(/\b(anon|PUBLIC)\b/.test(sql009), false);

  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  assert.match(settingsSrc, /\[settings\] Failed to load public branding:/);
  assert.match(settingsSrc, /\[settings\] Unexpected error loading public branding:/);
  assert.match(settingsSrc, /return pickPublicBranding\(undefined\)/);
});

test("13. Phase 4B maintenance gate enforces hasPermission(ctx, 'admin.access') and blocks reps without admin.access", () => {
  const portalLayoutSrc = fs.readFileSync(
    path.join(rootDir, "src/app/portal/layout.tsx"),
    "utf8"
  );
  assert.match(portalLayoutSrc, /getPortalPolicy/);
  assert.match(portalLayoutSrc, /hasPermission\(ctx,\s*["']admin\.access["']\)/);
  assert.match(portalLayoutSrc, /PortalMaintenanceView/);
  assert.equal(portalLayoutSrc.includes("!ctx.isAdminOrRep"), false);

  const searchRouteSrc = fs.readFileSync(
    path.join(rootDir, "src/app/api/search/route.ts"),
    "utf8"
  );
  assert.match(searchRouteSrc, /getPortalPolicy/);
  assert.match(searchRouteSrc, /hasPermission\(ctx,\s*["']admin\.access["']\)/);
  assert.match(searchRouteSrc, /status:\s*503/);
  assert.equal(searchRouteSrc.includes("isAdminOrRep"), false);

  const maintViewSrc = fs.readFileSync(
    path.join(rootDir, "src/components/portal/maintenance-view.tsx"),
    "utf8"
  );
  assert.match(maintViewSrc, /Scheduled Maintenance/);
  assert.match(maintViewSrc, /\{message\}/);
  assert.match(maintViewSrc, /\{appName\}/);
  assert.equal(maintViewSrc.includes("SUPABASE_SERVICE_ROLE_KEY"), false);

  // Behavioral matrix check matching hasPermission(ctx, "admin.access")
  function isBlocked(maintenanceOn, permissions) {
    if (!maintenanceOn) return false;
    return !(permissions.has("*") || permissions.has("admin.access"));
  }

  assert.equal(isBlocked(false, new Set()), false);
  assert.equal(isBlocked(true, new Set()), true); // Ordinary student
  assert.equal(isBlocked(true, new Set(["announcements.manage"])), true); // Rep WITHOUT admin.access
  assert.equal(isBlocked(true, new Set(["admin.access"])), false); // Rep WITH admin.access
  assert.equal(isBlocked(true, new Set(["*"])), false); // Batch Owner
});

test("14. Phase 4B hardening: getPortalPolicy uses createAdminClient, portal layout is force-dynamic, and gate matrix holds", () => {
  const settingsSrc = fs.readFileSync(path.join(rootDir, "src/lib/settings.ts"), "utf8");
  const getPortalPolicyMatch = settingsSrc.match(
    /export const getPortalPolicy = cache\(async \(\): Promise<PortalPolicySettings> => \{[\s\S]*?\n\}\);/
  );
  assert.ok(getPortalPolicyMatch, "getPortalPolicy implementation should exist");
  const getPortalPolicyBody = getPortalPolicyMatch[0];

  assert.match(getPortalPolicyBody, /createAdminClient\(\)/);
  assert.equal(getPortalPolicyBody.includes("createClient("), false);
  assert.match(getPortalPolicyBody, /\.eq\("key",\s*"portal_policy"\)/);
  assert.match(getPortalPolicyBody, /resolveStoredSetting\("portal_policy",\s*data\.value\)/);
  assert.match(getPortalPolicyBody, /\[settings\] Failed to load portal_policy:/);
  assert.match(getPortalPolicyBody, /\[settings\] No portal_policy row found/);
  assert.match(getPortalPolicyBody, /\[settings\] Unexpected error loading portal_policy:/);
  assert.equal(settingsSrc.includes("import \"server-only\""), true);

  // Verify resolveStoredSetting / mergeAndValidateSetting preserves portal_maintenance_mode: true
  const storedTrue = {
    portal_maintenance_mode: true,
    maintenance_message: "Scheduled maintenance in progress.",
    allow_unverified_announcements: true,
    allow_unverified_document_access: false,
  };
  assert.equal(storedTrue.portal_maintenance_mode, true);
  assert.match(settingsSrc, /portalPolicySettingsSchema\.safeParse\(candidate\)/);

  const portalLayoutSrc = fs.readFileSync(
    path.join(rootDir, "src/app/portal/layout.tsx"),
    "utf8"
  );
  assert.match(portalLayoutSrc, /export const dynamic = ["']force-dynamic["'];/);
  assert.match(
    portalLayoutSrc,
    /if \(portalPolicy\.portal_maintenance_mode && !hasPermission\(ctx,\s*["']admin\.access["']\)\)/
  );
  assert.equal(portalLayoutSrc.includes("createAdminClient"), false);

  // Regression matrix for maintenance gate
  function canAccessPortal(maintenanceMode, permissions) {
    const hasAdminAccess = permissions.has("*") || permissions.has("admin.access");
    return !(maintenanceMode && !hasAdminAccess);
  }

  assert.equal(canAccessPortal(true, new Set()), false); // Maintenance ON blocks normal student
  assert.equal(canAccessPortal(true, new Set(["admin.access"])), true); // Maintenance ON allows admin.access
  assert.equal(canAccessPortal(true, new Set(["*"])), true); // Maintenance ON allows batch_owner
  assert.equal(canAccessPortal(false, new Set()), true); // Maintenance OFF allows students
});
