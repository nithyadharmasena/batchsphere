import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");
const nodeRequire = createRequire(import.meta.url);

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), "utf8");
}

function loadTsModule(relPath, mocks = {}) {
  const absPath = path.join(rootDir, relPath);
  const source = fs.readFileSync(absPath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier === "server-only") {
      return {};
    }
    if (specifier === "react" && !Object.prototype.hasOwnProperty.call(mocks, "react")) {
      const actualReact = nodeRequire("react");
      return {
        ...actualReact,
        cache: (fn) => fn,
      };
    }
    if (specifier.startsWith("@/")) {
      const candidateTs = `src/${specifier.slice(2)}.ts`;
      const candidateTsx = `src/${specifier.slice(2)}.tsx`;
      if (fs.existsSync(path.join(rootDir, candidateTs))) {
        return loadTsModule(candidateTs, mocks);
      }
      if (fs.existsSync(path.join(rootDir, candidateTsx))) {
        return loadTsModule(candidateTsx, mocks);
      }
    }
    return nodeRequire(specifier);
  };

  const fn = new Function("require", "module", "exports", transpiled.outputText);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

class RedirectError extends Error {
  constructor(url) {
    super(`NEXT_REDIRECT:${url}`);
    this.redirectUrl = url;
  }
}

test("1. /admin/login is isolated in (admin-auth) route group outside src/app/admin/layout.tsx", () => {
  assert.equal(
    fs.existsSync(path.join(rootDir, "src/app/admin/login/page.tsx")),
    false,
    "src/app/admin/login/page.tsx must not exist inside src/app/admin/ because AdminLayout enforces requirePermission('admin.access')"
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, "src/app/(admin-auth)/admin/login/page.tsx")),
    true,
    "src/app/(admin-auth)/admin/login/page.tsx must exist outside AdminLayout"
  );
});

test("2. AdminLoginPage renders without redirect for logged-out and non-admin users, and redirects authorized admins to /admin", async () => {
  let mockCtx = null;
  const { default: AdminLoginPage } = loadTsModule(
    "src/app/(admin-auth)/admin/login/page.tsx",
    {
      "next/navigation": {
        redirect: (url) => {
          throw new RedirectError(url);
        },
      },
      "@/lib/auth/permissions": {
        getAuthContext: async () => mockCtx,
        hasPermission: (ctx, permKey) =>
          Boolean(ctx && (ctx.permissions.has("*") || ctx.permissions.has(permKey))),
      },
      "@/lib/settings": {
        getAppBranding: async () => ({
          appName: "BatchSphere",
          tagline: "One Batch. One Community. One Platform.",
          logoUrl: null,
          defaultTheme: "system",
        }),
      },
      "@/components/auth/admin-login-form": {
        AdminLoginForm: function MockAdminLoginForm(props) {
          return props;
        },
      },
    }
  );

  // Logged-out user -> renders AdminLoginForm without redirect
  mockCtx = null;
  const loggedOutTree = await AdminLoginPage({
    searchParams: Promise.resolve({ error: "unauthorized_admin", redirectTo: "/admin/students" }),
  });
  assert.equal(loggedOutTree.props.appName, "BatchSphere");
  assert.equal(loggedOutTree.props.initialError, "unauthorized_admin");
  assert.equal(loggedOutTree.props.initialRedirectTo, "/admin/students");

  // Logged-in student without admin.access -> renders AdminLoginForm without redirect
  mockCtx = {
    userId: "student-1",
    isAdminOrRep: false,
    permissions: new Set(["portal.access"]),
  };
  const studentTree = await AdminLoginPage({
    searchParams: Promise.resolve({}),
  });
  assert.equal(studentTree.props.appName, "BatchSphere");

  // Non-student role missing admin.access -> renders AdminLoginForm without redirect loop
  mockCtx = {
    userId: "rep-without-perm",
    isAdminOrRep: true,
    permissions: new Set(),
  };
  const noPermTree = await AdminLoginPage({
    searchParams: Promise.resolve({ error: "unauthorized_admin" }),
  });
  assert.equal(noPermTree.props.initialError, "unauthorized_admin");

  // Authorized admin -> redirects to /admin
  mockCtx = {
    userId: "admin-1",
    isAdminOrRep: true,
    permissions: new Set(["admin.access"]),
  };
  await assert.rejects(
    () =>
      AdminLoginPage({
        searchParams: Promise.resolve({}),
      }),
    (err) => err instanceof RedirectError && err.redirectUrl === "/admin"
  );
});

test("3. Existing Google OAuth button and callback flow in AdminLoginForm remain unchanged", () => {
  const formSrc = readRepoFile("src/components/auth/admin-login-form.tsx");

  assert.match(formSrc, /signInWithOAuth\(\s*\{[\s\S]*provider:\s*"google"/);
  assert.match(formSrc, /new URL\("\/auth\/callback", window\.location\.origin\)/);
  assert.match(formSrc, /prompt:\s*"select_account"/);
  assert.doesNotMatch(formSrc, /type="password"|signInWithPassword/);
  assert.match(formSrc, /Continue with Google/);
});
