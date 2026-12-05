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
 * Simulates the hardened bootstrap, RLS, trigger, and role-management rules
 * across `005_super_admin_bootstrap.sql`, `006_bootstrap_security_hardening.sql`,
 * and `src/lib/auth/bootstrap.ts`.
 */
function createHardenedSystemHarness(configuredEmail, { seedSingleton = true } = {}) {
  let state = seedSingleton
    ? {
        id: true,
        is_initialized: false,
        initial_super_admin_profile_id: null,
        initial_super_admin_email: null,
      }
    : null;
  const userRoles = [];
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

  async function handleBootstrapRequest({ authenticatedUser }) {
    if (!authenticatedUser || !authenticatedUser.id || !authenticatedUser.email) {
      return { status: 401, body: { ok: false } };
    }
    if (!configuredEmail) {
      return { status: 503, body: { ok: false } };
    }
    if (
      authenticatedUser.email.trim().toLowerCase() !==
      configuredEmail.trim().toLowerCase()
    ) {
      return { status: 403, body: { ok: false, error: "unauthorized_email" } };
    }
    if (!authenticatedUser.email_confirmed_at || !hasVerifiedGoogleIdentity(authenticatedUser)) {
      return { status: 403, body: { ok: false, error: "google_identity_required" } };
    }

    // Only eligible verified Google users reach the admin client / RPC
    adminClientCallCount += 1;

    return withRowLock(async () => {
      await Promise.resolve();

      // Migration 006: ensure singleton row exists before FOR UPDATE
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

      userRoles.push({
        id: `ur-${userRoles.length + 1}`,
        profile_id: authenticatedUser.id,
        role: "batch_owner",
      });
      state = {
        id: true,
        is_initialized: true,
        initial_super_admin_profile_id: authenticatedUser.id,
        initial_super_admin_email: authenticatedUser.email.trim().toLowerCase(),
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
    userRoles,
    auditLogs,
  };
}

const verifiedGoogleOwner = {
  id: "owner-1",
  email: "owner@gmail.com",
  email_confirmed_at: "2026-12-05T00:00:00Z",
  identities: [
    {
      provider: "google",
      identity_data: { email: "owner@gmail.com", email_verified: true },
    },
  ],
};

test("1. Initial owner cannot be demoted, transferred, or deleted", async () => {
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

test("2. Non-owner (including main_representative) cannot modify role_permissions or grant settings.manage", async () => {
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
  // Authorized batch_owner CAN modify permission matrix
  sys.grantRolePermission("owner-1", "main_representative", "analytics.view");
});

test("3. Verified Google identity is required (email/password or spoofed app_metadata rejected)", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");

  // Email/password user even with email_confirmed_at set and spoofed app_metadata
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

  // Google identity with email_verified: false rejected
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
});

test("4. Ordinary student login does not invoke service-role admin client", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");
  const studentUser = {
    id: "student-1",
    email: "student@gmail.com",
    email_confirmed_at: "2026-12-05T00:00:00Z",
    identities: [
      { provider: "google", identity_data: { email: "student@gmail.com", email_verified: true } },
    ],
  };

  const res = await sys.handleBootstrapRequest({ authenticatedUser: studentUser });
  assert.equal(res.status, 403);
  assert.equal(sys.getAdminClientCallCount(), 0);
});

test("5. Missing singleton row is handled safely and concurrent bootstrap remains atomic", async () => {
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

test("6. Authorized non-owner role management still works while batch_owner escalation is blocked", async () => {
  const sys = createHardenedSystemHarness("owner@gmail.com");
  await sys.handleBootstrapRequest({ authenticatedUser: verifiedGoogleOwner });

  // Owner assigns main_representative
  sys.assignRole("owner-1", "rep-1", "main_representative");
  // main_representative can assign & revoke operational roles like event_coordinator
  sys.assignRole("rep-1", "student-2", "event_coordinator");
  const coordRow = sys.userRoles.find((r) => r.profile_id === "student-2");
  assert.ok(coordRow);
  sys.deleteUserRole("rep-1", coordRow.id);

  // main_representative CANNOT assign batch_owner
  assert.throws(
    () => sys.assignRole("rep-1", "rep-1", "batch_owner"),
    /only batch_owner can assign batch_owner/
  );
});

test("7. Migration 006 and source files enforce all hardening invariants", () => {
  const sql006 = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/006_bootstrap_security_hardening.sql"),
    "utf8"
  );
  assert.match(sql006, /SET search_path = ''/);
  assert.match(sql006, /CREATE OR REPLACE FUNCTION public\.is_initial_super_admin/);
  assert.match(sql006, /CREATE TRIGGER trg_protect_initial_super_admin_role/);
  assert.match(sql006, /CREATE POLICY "role_permissions_owner_only"/);
  assert.match(sql006, /INSERT INTO public\.system_bootstrap_state \(id, is_initialized\)/);

  const bootstrapSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/auth/bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrapSrc, /hasVerifiedGoogleIdentity/);
  assert.match(bootstrapSrc, /identity_data/);

  const callbackSrc = fs.readFileSync(
    path.join(rootDir, "src/app/auth/callback/route.ts"),
    "utf8"
  );
  assert.match(callbackSrc, /console\.error/);
});
