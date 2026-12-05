import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

function hasVerifiedGoogleIdentity(user) {
  if (!user || !user.email || !user.email_confirmed_at) return false;
  const normalizedEmail = user.email.trim().toLowerCase();
  const googleIdentity = user.identities?.find((i) => i.provider === "google");
  if (!googleIdentity || !googleIdentity.identity_data) return false;
  const identityEmail =
    typeof googleIdentity.identity_data.email === "string"
      ? googleIdentity.identity_data.email.trim().toLowerCase()
      : null;
  return (
    googleIdentity.identity_data.email_verified === true &&
    identityEmail !== null &&
    identityEmail === normalizedEmail
  );
}

/**
 * Simulates the hardened bootstrap, profile synchronization, RLS, trigger,
 * and role-management rules across `005`, `006`, and `src/lib/auth/bootstrap.ts`.
 */
function createHardenedSystemHarness(
  configuredEmail,
  { seedSingleton = true, initialProfiles = [], initialUserRoles = [], initialState = null } = {}
) {
  let state =
    initialState ??
    (seedSingleton
      ? {
          id: true,
          is_initialized: false,
          initial_super_admin_profile_id: null,
          initial_super_admin_email: null,
        }
      : null);
  const profiles = new Map(initialProfiles.map((p) => [p.id, { ...p }]));
  const userRoles = initialUserRoles.map((ur, idx) => ({ id: `ur-${idx + 1}`, ...ur }));
  const rolePermissions = new Map([
    ["batch_owner", new Set(["*"])],
    ["main_representative", new Set(["roles.manage", "students.view"])],
    ["student", new Set()],
  ]);
  const auditLogs = [];
  let adminClientCallCount = 0;
  let lock = Promise.resolve();

  function withRowLock(fn) {
    const run = lock.then(() => fn());
    lock = run.catch(() => {});
    return run;
  }

  function isBatchOwner(profileId) {
    return userRoles.some((ur) => ur.profile_id === profileId && ur.role === "batch_owner");
  }

  function hasPermission(profileId, perm) {
    return userRoles.some((ur) => {
      if (ur.profile_id !== profileId) return false;
      const perms = rolePermissions.get(ur.role);
      return Boolean(perms && (perms.has("*") || perms.has(perm)));
    });
  }

  function ensureBootstrapProfile(user, verifiedEmail) {
    const byId = profiles.get(user.id);
    if (byId) {
      const profileEmail = byId.email.trim().toLowerCase();
      if (profileEmail === verifiedEmail) return { ok: true };
      if (profileEmail === "") {
        byId.email = verifiedEmail;
        return { ok: true };
      }
      return {
        ok: false,
        status: "profile_mismatch",
        message: "Existing profile email does not match the verified Google account email.",
      };
    }

    for (const p of profiles.values()) {
      if (p.email.trim().toLowerCase() === verifiedEmail && p.id !== user.id) {
        return {
          ok: false,
          status: "profile_mismatch",
          message: "A profile with this email already exists for a different user ID.",
        };
      }
    }

    profiles.set(user.id, {
      id: user.id,
      email: verifiedEmail,
      full_name: user.user_metadata?.full_name ?? verifiedEmail.split("@")[0],
    });
    return { ok: true };
  }

  async function handleBootstrapRequest({ authenticatedUser }) {
    if (!authenticatedUser || !authenticatedUser.id || !authenticatedUser.email) {
      return { status: 401, body: { ok: false } };
    }
    if (!configuredEmail) {
      return { status: 503, body: { ok: false } };
    }
    const normalizedEmail = authenticatedUser.email.trim().toLowerCase();
    if (normalizedEmail !== configuredEmail.trim().toLowerCase()) {
      return { status: 403, body: { ok: false, error: "unauthorized_email" } };
    }
    if (!authenticatedUser.email_confirmed_at || !hasVerifiedGoogleIdentity(authenticatedUser)) {
      return { status: 403, body: { ok: false, error: "google_identity_required" } };
    }

    // Only eligible verified Google users reach the admin client / RPC
    adminClientCallCount += 1;

    return withRowLock(async () => {
      await Promise.resolve();

      if (!state) {
        state = {
          id: true,
          is_initialized: false,
          initial_super_admin_profile_id: null,
          initial_super_admin_email: null,
        };
      }

      const ownerExists = userRoles.some((r) => r.role === "batch_owner");
      if (state.is_initialized || ownerExists) {
        return { status: 409, body: { ok: false, error: "already_initialized" } };
      }

      const profileSync = ensureBootstrapProfile(authenticatedUser, normalizedEmail);
      if (!profileSync.ok) {
        return { status: 409, body: { ok: false, error: profileSync.message, status: "profile_mismatch" } };
      }

      const existingProfile = profiles.get(authenticatedUser.id);
      if (!existingProfile || existingProfile.email.trim().toLowerCase() !== normalizedEmail) {
        return { status: 409, body: { ok: false, status: "profile_mismatch" } };
      }

      if (!userRoles.some((ur) => ur.profile_id === authenticatedUser.id && ur.role === "batch_owner")) {
        userRoles.push({
          id: `ur-${userRoles.length + 1}`,
          profile_id: authenticatedUser.id,
          role: "batch_owner",
        });
      }
      state = {
        id: true,
        is_initialized: true,
        initial_super_admin_profile_id: authenticatedUser.id,
        initial_super_admin_email: normalizedEmail,
      };
      auditLogs.push({
        actor_id: authenticatedUser.id,
        action: "system.initial_super_admin_bootstrapped",
      });
      return { status: 200, body: { ok: true, role: "batch_owner" } };
    });
  }

  function assignRole(actorId, targetProfileId, role) {
    if (!hasPermission(actorId, "roles.manage")) {
      throw new Error("RLS denied: missing roles.manage");
    }
    if (role === "batch_owner" && !isBatchOwner(actorId)) {
      throw new Error("RLS denied: only batch_owner can assign batch_owner");
    }
    userRoles.push({ id: `ur-${userRoles.length + 1}`, profile_id: targetProfileId, role });
  }

  function updateUserRole(actorId, rowId, { profile_id, role }) {
    const row = userRoles.find((r) => r.id === rowId);
    if (!row) throw new Error("Not found");
    if (!hasPermission(actorId, "roles.manage")) {
      throw new Error("RLS denied: missing roles.manage");
    }
    if (
      row.role === "batch_owner" &&
      state?.is_initialized &&
      state.initial_super_admin_profile_id === row.profile_id
    ) {
      throw new Error("Trigger/RLS denied: cannot demote or transfer initial Super Admin");
    }
    if ((row.role === "batch_owner" || role === "batch_owner") && !isBatchOwner(actorId)) {
      throw new Error("RLS denied: only batch_owner can modify batch_owner");
    }
    row.profile_id = profile_id ?? row.profile_id;
    row.role = role ?? row.role;
  }

  function deleteUserRole(actorId, rowId) {
    const idx = userRoles.findIndex((r) => r.id === rowId);
    if (idx === -1) throw new Error("Not found");
    const row = userRoles[idx];
    if (!hasPermission(actorId, "roles.manage")) {
      throw new Error("RLS denied: missing roles.manage");
    }
    if (
      row.role === "batch_owner" &&
      state?.is_initialized &&
      state.initial_super_admin_profile_id === row.profile_id
    ) {
      throw new Error("Trigger/RLS denied: cannot delete initial Super Admin");
    }
    if (row.role === "batch_owner" && !isBatchOwner(actorId)) {
      throw new Error("RLS denied: only batch_owner can revoke batch_owner");
    }
    userRoles.splice(idx, 1);
  }

  function grantRolePermission(actorId, role, permKey) {
    if (!isBatchOwner(actorId)) {
      throw new Error("RLS denied: role_permissions_owner_only");
    }
    if (!rolePermissions.has(role)) rolePermissions.set(role, new Set());
    rolePermissions.get(role).add(permKey);
  }

  return {
    handleBootstrapRequest,
    assignRole,
    updateUserRole,
    deleteUserRole,
    grantRolePermission,
    getState: () => state,
    getAdminClientCallCount: () => adminClientCallCount,
    profiles,
    userRoles,
    auditLogs,
  };
}

const verifiedGoogleOwner = {
  id: "owner-1",
  email: "owner@gmail.com",
  email_confirmed_at: "2026-12-05T00:00:00Z",
  user_metadata: { full_name: "Batch Owner" },
  identities: [
    {
      provider: "google",
      identity_data: { email: "owner@gmail.com", email_verified: true },
    },
  ],
};

test("1. Correct Google identity and matching profile succeeds", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", {
    initialProfiles: [{ id: "owner-1", email: "owner@gmail.com", full_name: "Batch Owner" }],
  });
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 200);
  assert.equal(res.body.role, "batch_owner");
  assert.equal(sys.getState().is_initialized, true);
});

test("2. Missing profile is safely synchronized and bootstrapped without duplicates", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", {
    initialProfiles: [],
  });
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 200);
  assert.equal(sys.profiles.get("owner-1")?.email, "owner@gmail.com");
  assert.equal(sys.profiles.size, 1);
  assert.equal(sys.userRoles.filter((r) => r.role === "batch_owner").length, 1);
});

test("3. Profile email mismatch is rejected safely without overwriting", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", {
    initialProfiles: [{ id: "owner-1", email: "different@gmail.com", full_name: "Other" }],
  });
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 409);
  assert.equal(res.body.status, "profile_mismatch");
  assert.equal(sys.profiles.get("owner-1")?.email, "different@gmail.com");
  assert.equal(sys.getState().is_initialized, false);
});

test("4. Existing Student role for eligible user is promoted to batch_owner", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", {
    initialProfiles: [{ id: "owner-1", email: "owner@gmail.com", full_name: "Batch Owner" }],
    initialUserRoles: [{ profile_id: "owner-1", role: "student" }],
  });
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 200);
  assert.ok(sys.userRoles.some((r) => r.profile_id === "owner-1" && r.role === "batch_owner"));
  assert.ok(sys.userRoles.some((r) => r.profile_id === "owner-1" && r.role === "student"));
});

test("5. Existing initial Super Admin state blocks repeated bootstrap", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", {
    initialProfiles: [{ id: "owner-1", email: "owner@gmail.com", full_name: "Batch Owner" }],
    initialUserRoles: [{ profile_id: "owner-1", role: "batch_owner" }],
    initialState: {
      id: true,
      is_initialized: true,
      initial_super_admin_profile_id: "owner-1",
      initial_super_admin_email: "owner@gmail.com",
    },
  });
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, "already_initialized");
});

test("6. Initial owner cannot be demoted, transferred, or deleted", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");
  const res = await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  assert.equal(res.status, 200);

  const ownerRowId = sys.userRoles[0].id;
  assert.throws(
    () => sys.updateUserRole("owner-1", ownerRowId, { role: "student" }),
    /cannot demote or transfer/
  );
  assert.throws(
    () => sys.updateUserRole("owner-1", ownerRowId, { profile_id: "attacker-1" }),
    /cannot demote or transfer/
  );
  assert.throws(
    () => sys.deleteUserRole("owner-1", ownerRowId),
    /cannot delete initial Super Admin/
  );
  assert.equal(sys.userRoles[0].role, "batch_owner");
  assert.equal(sys.userRoles[0].profile_id, "owner-1");
});

test("7. Non-owner (including main_representative) cannot modify role_permissions or grant settings.manage", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");
  await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });
  sys.assignRole("owner-1", "rep-1", "main_representative");

  assert.throws(
    () => sys.grantRolePermission("rep-1", "main_representative", "settings.manage"),
    /role_permissions_owner_only/
  );
  assert.throws(
    () => sys.grantRolePermission("student-1", "student", "roles.manage"),
    /role_permissions_owner_only/
  );
  sys.grantRolePermission("owner-1", "main_representative", "analytics.view");
});

test("8. Verified Google identity is required and wrong configured email is rejected", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");

  const emailOnlyUser = {
    id: "owner-1",
    email: "owner@gmail.com",
    email_confirmed_at: "2026-12-05T00:00:00Z",
    app_metadata: { provider: "google" },
    identities: [
      { provider: "email", identity_data: { email: "owner@gmail.com", email_verified: true } },
    ],
  };
  const res1 = await sys.handleBootstrapRequest({ authenticatedUser: emailOnlyUser });
  assert.equal(res1.status, 403);
  assert.equal(res1.body.error, "google_identity_required");

  const unverifiedGoogle = {
    id: "owner-1",
    email: "owner@gmail.com",
    email_confirmed_at: "2026-12-05T00:00:00Z",
    identities: [
      { provider: "google", identity_data: { email: "owner@gmail.com", email_verified: false } },
    ],
  };
  const res2 = await sys.handleBootstrapRequest({ authenticatedUser: unverifiedGoogle });
  assert.equal(res2.status, 403);

  const wrongEmail = {
    id: "other-1",
    email: "wrong@gmail.com",
    email_confirmed_at: "2026-12-05T00:00:00Z",
    identities: [
      { provider: "google", identity_data: { email: "wrong@gmail.com", email_verified: true } },
    ],
  };
  const res3 = await sys.handleBootstrapRequest({ authenticatedUser: wrongEmail });
  assert.equal(res3.status, 403);
  assert.equal(sys.getAdminClientCallCount(), 0);
});

test("9. Missing singleton row is handled safely and concurrent bootstrap remains atomic", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com", { seedSingleton: false });
  assert.equal(sys.getState(), null);

  const results = await Promise.all([
    sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner }),
    sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner }),
    sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner }),
  ]);

  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 2);
  assert.equal(sys.getState()?.is_initialized, true);
  assert.equal(sys.auditLogs.length, 1);
});

test("10. Migration 006 and bootstrap.ts source invariants hold", () => {
  const sql006 = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/006_bootstrap_security_hardening.sql"),
    "utf8"
  );
  assert.match(sql006, /SET search_path = ''/);
  assert.match(sql006, /COALESCE\(/);
  assert.equal(sql006.includes("pg_catalog.coalesce"), false);

  const bootstrapSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/auth/bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrapSrc, /ensureBootstrapProfile/);
  assert.match(bootstrapSrc, /hasVerifiedGoogleIdentity/);
});

test("11. Admin client rejects public publishable or anon keys as SUPABASE_SERVICE_ROLE_KEY", () => {
  const adminSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/supabase/admin.ts"),
    "utf8"
  );
  assert.match(adminSrc, /import\s+["']server-only["']/);
  assert.match(adminSrc, /sb_publishable_/);
  assert.match(adminSrc, /Invalid SUPABASE_SERVICE_ROLE_KEY/);

  const bootstrapSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/auth/bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrapSrc, /Failed to query system_bootstrap_state/);
  assert.match(bootstrapSrc, /Failed to query user_roles/);
});

test("12. Admin client validates JWT role === service_role and project ref", () => {
  const adminSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/supabase/admin.ts"),
    "utf8"
  );
  assert.match(adminSrc, /decodeJwtPayload/);
  assert.match(adminSrc, /jwtPayload\.role !== "service_role"/);
  assert.match(adminSrc, /does not match NEXT_PUBLIC_SUPABASE_URL/);
});

function validateAdminEnvMirror(env) {
  const url = env.url?.trim();
  const serviceKey = env.serviceKey?.trim();
  const publishableKey = env.publishableKey?.trim();
  const anonKey = env.anonKey?.trim();

  if (!url || !serviceKey) {
    throw new Error("Missing server Supabase admin configuration");
  }
  if (
    serviceKey.startsWith("sb_publishable_") ||
    (publishableKey && serviceKey === publishableKey) ||
    (anonKey && serviceKey === anonKey)
  ) {
    throw new Error("Invalid SUPABASE_SERVICE_ROLE_KEY: public key");
  }
  if (serviceKey.startsWith("sb_secret_")) {
    if (serviceKey.length <= "sb_secret_".length) {
      throw new Error("Incomplete sb_secret_ key");
    }
    return { url, serviceKey };
  }
  const parts = serviceKey.split(".");
  if (parts.length === 3) {
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    );
    if (payload.role !== "service_role") {
      throw new Error(`JWT role is ${payload.role}`);
    }
    const hostname = new URL(url).hostname;
    if (hostname.endsWith(".supabase.co") && payload.ref && hostname.split(".")[0] !== payload.ref) {
      throw new Error("Project ref mismatch");
    }
    return { url, serviceKey };
  }
  throw new Error("Unrecognized key format");
}

function makeFakeJwt(payloadObj) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  return `${header}.${payload}.fakesig`;
}

test("13. validateAdminEnv accepts both sb_secret_ keys and matching service_role JWTs, and rejects invalid keys", () => {
  const url = "https://abcxyzproject.supabase.co";

  // 1. Valid new sb_secret_ key
  const secretRes = validateAdminEnvMirror({
    url,
    serviceKey: "sb_secret_test_opaque_key_12345",
    publishableKey: "sb_publishable_123",
  });
  assert.equal(secretRes.serviceKey, "sb_secret_test_opaque_key_12345");

  // 2. Valid legacy service_role JWT with matching ref
  const validJwt = makeFakeJwt({ role: "service_role", ref: "abcxyzproject" });
  const jwtRes = validateAdminEnvMirror({ url, serviceKey: validJwt });
  assert.equal(jwtRes.serviceKey, validJwt);

  // 3. Legacy anon JWT rejected
  const anonJwt = makeFakeJwt({ role: "anon", ref: "abcxyzproject" });
  assert.throws(() => validateAdminEnvMirror({ url, serviceKey: anonJwt }), /JWT role is anon/);

  // 4. Mismatched project ref rejected
  const wrongRefJwt = makeFakeJwt({ role: "service_role", ref: "otherproject" });
  assert.throws(() => validateAdminEnvMirror({ url, serviceKey: wrongRefJwt }), /Project ref mismatch/);

  // 5. sb_publishable_ rejected
  assert.throws(
    () => validateAdminEnvMirror({ url, serviceKey: "sb_publishable_123" }),
    /public key/
  );

  // Verify admin.ts source explicitly handles sb_secret_ before JWT decoding
  const adminSrc = fs.readFileSync(path.join(rootDir, "src/lib/supabase/admin.ts"), "utf8");
  assert.match(adminSrc, /serviceKey!\.startsWith\("sb_secret_"\)/);
});
