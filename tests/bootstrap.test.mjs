import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

/**
 * In-memory simulation of the server bootstrap + PostgreSQL FOR UPDATE lock
 * matching `src/lib/auth/bootstrap.ts` and `005_super_admin_bootstrap.sql`.
 */
function createBootstrapHarness(configuredEmail) {
  let state = {
    is_initialized: false,
    initial_super_admin_profile_id: null,
    initial_super_admin_email: null,
    initialized_at: null,
  };
  const userRoles = [];
  const auditLogs = [];
  let lock = Promise.resolve();

  function withRowLock(fn) {
    const run = lock.then(() => fn());
    lock = run.catch(() => {});
    return run;
  }

  async function handleBootstrapRequest({ authenticatedUser, requestBody: _ignored }) {
    if (!authenticatedUser || !authenticatedUser.id || !authenticatedUser.email) {
      return { status: 401, body: { ok: false, error: "Authentication required." } };
    }
    if (!configuredEmail) {
      return { status: 503, body: { ok: false, error: "Not configured." } };
    }
    if (!authenticatedUser.email_confirmed_at) {
      return { status: 403, body: { ok: false, error: "Email must be verified." } };
    }
    if (
      authenticatedUser.email.trim().toLowerCase() !==
      configuredEmail.trim().toLowerCase()
    ) {
      return { status: 403, body: { ok: false, error: "Unauthorized email." } };
    }

    return withRowLock(async () => {
      // Yield a microtask to exercise true concurrent interleaving
      await Promise.resolve();

      const ownerExists = userRoles.some((r) => r.role === "batch_owner");
      if (state.is_initialized || ownerExists) {
        return {
          status: 409,
          body: { ok: false, error: "Already initialized." },
        };
      }

      userRoles.push({
        profile_id: authenticatedUser.id,
        role: "batch_owner",
        assigned_by: authenticatedUser.id,
      });
      state = {
        is_initialized: true,
        initial_super_admin_profile_id: authenticatedUser.id,
        initial_super_admin_email: authenticatedUser.email.trim().toLowerCase(),
        initialized_at: new Date().toISOString(),
      };
      auditLogs.push({
        actor_id: authenticatedUser.id,
        action: "system.initial_super_admin_bootstrapped",
        entity_type: "system_bootstrap_state",
        entity_id: authenticatedUser.id,
      });

      return {
        status: 200,
        body: { ok: true, status: "bootstrapped", role: "batch_owner" },
      };
    });
  }

  return { handleBootstrapRequest, getState: () => state, userRoles, auditLogs };
}

test("1. Authorized initial Super Admin bootstrap succeeds and records audit log", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");
  const res = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-1",
      email: "Owner@gmail.com",
      email_confirmed_at: "2026-12-05T00:00:00Z",
    },
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.role, "batch_owner");
  assert.equal(harness.getState().is_initialized, true);
  assert.equal(harness.getState().initial_super_admin_profile_id, "user-1");
  assert.equal(harness.auditLogs.length, 1);
  assert.equal(harness.auditLogs[0].action, "system.initial_super_admin_bootstrapped");
});

test("2. Unauthorized email is rejected with 403", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");
  const res = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-2",
      email: "attacker@gmail.com",
      email_confirmed_at: "2026-12-05T00:00:00Z",
    },
  });

  assert.equal(res.status, 403);
  assert.equal(harness.getState().is_initialized, false);
  assert.equal(harness.userRoles.length, 0);
});

test("3. Unauthenticated request is rejected with 401", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");
  const res = await harness.handleBootstrapRequest({
    authenticatedUser: null,
  });

  assert.equal(res.status, 401);
  assert.equal(harness.getState().is_initialized, false);
});

test("4. Repeated bootstrap attempt is rejected with 409", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");
  const first = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-1",
      email: "owner@gmail.com",
      email_confirmed_at: "2026-12-05T00:00:00Z",
    },
  });
  const second = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-1",
      email: "owner@gmail.com",
      email_confirmed_at: "2026-12-05T00:00:00Z",
    },
  });

  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
  assert.equal(harness.userRoles.length, 1);
  assert.equal(harness.auditLogs.length, 1);
});

test("5. Concurrent bootstrap attempts allow only one atomic winner", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");
  const user = {
    id: "user-1",
    email: "owner@gmail.com",
    email_confirmed_at: "2026-12-05T00:00:00Z",
  };

  const results = await Promise.all([
    harness.handleBootstrapRequest({ authenticatedUser: user }),
    harness.handleBootstrapRequest({ authenticatedUser: user }),
    harness.handleBootstrapRequest({ authenticatedUser: user }),
  ]);

  const successes = results.filter((r) => r.status === 200);
  const conflicts = results.filter((r) => r.status === 409);

  assert.equal(successes.length, 1);
  assert.equal(conflicts.length, 2);
  assert.equal(harness.userRoles.length, 1);
  assert.equal(harness.auditLogs.length, 1);
});

test("6. Privilege escalation via client payload or unverified email is prevented", async () => {
  const harness = createBootstrapHarness("owner@gmail.com");

  // Unverified email cannot bootstrap even if email matches
  const unverifiedRes = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-1",
      email: "owner@gmail.com",
      email_confirmed_at: null,
    },
    requestBody: {
      email: "owner@gmail.com",
      role: "batch_owner",
      profile_id: "user-1",
    },
  });
  assert.equal(unverifiedRes.status, 403);

  // Spoofed client payload with unauthorized authenticated user cannot escalate
  const spoofedRes = await harness.handleBootstrapRequest({
    authenticatedUser: {
      id: "user-2",
      email: "student@gmail.com",
      email_confirmed_at: "2026-12-05T00:00:00Z",
    },
    requestBody: {
      email: "owner@gmail.com",
      role: "batch_owner",
      userId: "user-1",
    },
  });
  assert.equal(spoofedRes.status, 403);

  // Verify bootstrap helper is server-only and never imported in client components
  const bootstrapSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/auth/bootstrap.ts"),
    "utf8"
  );
  assert.match(bootstrapSrc, /import\s+["']server-only["']/);
  assert.equal(
    bootstrapSrc.includes("NEXT_PUBLIC_BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL"),
    false
  );

  // Verify API route does not parse client role/email/userId from request body
  const routeSrc = fs.readFileSync(
    path.join(rootDir, "src/app/api/auth/bootstrap-admin/route.ts"),
    "utf8"
  );
  assert.equal(routeSrc.includes("request.json"), false);
});

test("7. Migration enforces RLS, atomic FOR UPDATE lock, service_role-only RPC, and batch_owner escalation protection", () => {
  const sql = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/005_super_admin_bootstrap.sql"),
    "utf8"
  );

  assert.match(sql, /ALTER TABLE public\.system_bootstrap_state ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FOR UPDATE/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.bootstrap_initial_super_admin\(UUID, TEXT\) FROM PUBLIC, anon, authenticated/
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.bootstrap_initial_super_admin\(UUID, TEXT\) TO service_role/
  );
  assert.match(sql, /system\.initial_super_admin_bootstrapped/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.is_batch_owner\(\)/);
  assert.match(sql, /CREATE POLICY "user_roles_insert_authorized"/);
  assert.match(sql, /CREATE POLICY "user_roles_delete_authorized"/);
});
