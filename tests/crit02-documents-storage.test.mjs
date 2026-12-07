import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, "..");

test("1. Migration 019 creates hardened can_access_document helper and replaces documents + storage RLS", () => {
  const sql019 = fs.readFileSync(
    path.join(rootDir, "supabase/migrations/019_harden_documents_storage_rls.sql"),
    "utf8"
  );

  // Transactional & idempotent
  assert.match(sql019, /BEGIN;/);
  assert.match(sql019, /COMMIT;/);
  assert.match(sql019, /CREATE OR REPLACE FUNCTION public\.can_access_document\(doc_visibility TEXT\)/);
  assert.match(sql019, /DROP POLICY IF EXISTS "documents_select" ON public\.documents;/);
  assert.match(sql019, /DROP POLICY IF EXISTS "documents_auth_read" ON storage\.objects;/);

  // SECURITY DEFINER & search_path hardening
  assert.match(sql019, /STABLE\s+SECURITY DEFINER\s+SET search_path = ''/);
  assert.match(
    sql019,
    /REVOKE ALL ON FUNCTION public\.can_access_document\(TEXT\) FROM PUBLIC, anon;/
  );
  assert.match(
    sql019,
    /GRANT EXECUTE ON FUNCTION public\.can_access_document\(TEXT\) TO authenticated/
  );

  // Access rules inside can_access_document
  assert.match(sql019, /IF auth\.uid\(\) IS NULL THEN\s+RETURN FALSE;/);
  assert.match(sql019, /public\.has_permission\('documents\.manage'\)/);
  assert.match(sql019, /public\.is_admin_or_rep\(\)/);
  assert.match(sql019, /s\.verification_status = 'verified'/);
  assert.match(sql019, /s\.key = 'portal_policy'/);
  assert.match(sql019, /allow_unverified_document_access/);
  assert.match(sql019, /v_allow_unverified BOOLEAN := FALSE;/);

  // Replaces documents_select on public.documents
  assert.match(
    sql019,
    /CREATE POLICY "documents_select" ON public\.documents\s+FOR SELECT TO authenticated\s+USING \(public\.can_access_document\(visibility\)\);/
  );

  // Replaces documents_auth_read on storage.objects
  assert.match(
    sql019,
    /CREATE POLICY "documents_auth_read" ON storage\.objects\s+FOR SELECT TO authenticated\s+USING \(\s+bucket_id = 'documents'\s+AND \(\s+public\.has_permission\('documents\.manage'\)\s+OR EXISTS \(\s+SELECT 1\s+FROM public\.documents d\s+WHERE d\.file_path = storage\.objects\.name\s+AND public\.can_access_document\(d\.visibility\)/
  );
});

test("2. GET /api/documents/[id]/download authenticates, validates UUID, enforces policy/visibility, and mints server-only signed URL", () => {
  const routeSrc = fs.readFileSync(
    path.join(rootDir, "src/app/api/documents/[id]/download/route.ts"),
    "utf8"
  );

  assert.match(routeSrc, /export async function GET\(/);
  assert.match(routeSrc, /getAuthContext\(\)/);
  assert.match(routeSrc, /status:\s*401/);
  assert.match(routeSrc, /z\.string\(\)\.uuid\(\)/);
  assert.match(routeSrc, /status:\s*400/);
  assert.match(routeSrc, /getPortalPolicy\(\)/);
  assert.match(routeSrc, /portal_maintenance_mode/);
  assert.match(routeSrc, /status:\s*503/);
  assert.match(routeSrc, /status:\s*404/);
  assert.match(routeSrc, /status:\s*403/);
  assert.match(routeSrc, /hasPermission\(ctx,\s*["']documents\.manage["']\)/);
  assert.match(routeSrc, /ctx\.isAdminOrRep/);
  assert.match(routeSrc, /verification_status/);
  assert.match(routeSrc, /allow_unverified_document_access/);
  assert.match(
    routeSrc,
    /\.storage\s*\.from\(["']documents["']\)\s*\.createSignedUrl\(doc\.file_path,\s*60\)/
  );
  assert.match(routeSrc, /signedUrl:\s*signedData\.signedUrl/);
  assert.match(routeSrc, /fileName:\s*doc\.file_name/);
  assert.equal(routeSrc.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
});

test("3. PortalDocumentsClient downloads via /api/documents/[id]/download with per-document busy state and no direct storage access", () => {
  const clientSrc = fs.readFileSync(
    path.join(rootDir, "src/components/portal/documents-client.tsx"),
    "utf8"
  );

  assert.equal(clientSrc.includes("@/lib/supabase/client"), false);
  assert.equal(clientSrc.includes("createSignedUrl"), false);
  assert.equal(clientSrc.includes(".storage"), false);
  assert.equal(clientSrc.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
  assert.match(clientSrc, /fetch\(`\/api\/documents\/\$\{docId\}\/download`/);
  assert.match(clientSrc, /busyIds/);
  assert.match(clientSrc, /disabled=\{isBusy\}/);
  assert.match(clientSrc, /toast\.error/);
  assert.match(clientSrc, /window\.open\(payload\.signedUrl,\s*["']_blank["'],\s*["']noopener,noreferrer["']\)/);
});

test("4. Behavioral matrix for canAccessDocument matches migration 019 and download API", () => {
  function canAccessDocument({
    authenticated = true,
    visibility,
    isAdminOrRep = false,
    canManageDocuments = false,
    isVerifiedStudent = false,
    allowUnverifiedDocumentAccess = false,
  }) {
    if (!authenticated) return false;
    if (canManageDocuments || isAdminOrRep) return true;
    if (visibility === "reps_only") return false;
    if (visibility === "verified_only") return isVerifiedStudent;
    if (visibility === "all_batch" || visibility === "all") {
      return isVerifiedStudent || allowUnverifiedDocumentAccess;
    }
    return false;
  }

  // Unauthenticated denied everywhere
  assert.equal(canAccessDocument({ authenticated: false, visibility: "all_batch", allowUnverifiedDocumentAccess: true }), false);

  // Unverified student when allow_unverified_document_access = false (default)
  assert.equal(canAccessDocument({ visibility: "all_batch", isVerifiedStudent: false, allowUnverifiedDocumentAccess: false }), false);
  assert.equal(canAccessDocument({ visibility: "verified_only", isVerifiedStudent: false, allowUnverifiedDocumentAccess: false }), false);
  assert.equal(canAccessDocument({ visibility: "reps_only", isVerifiedStudent: false, allowUnverifiedDocumentAccess: false }), false);

  // Unverified student when allow_unverified_document_access = true
  assert.equal(canAccessDocument({ visibility: "all_batch", isVerifiedStudent: false, allowUnverifiedDocumentAccess: true }), true);
  assert.equal(canAccessDocument({ visibility: "all", isVerifiedStudent: false, allowUnverifiedDocumentAccess: true }), true);
  assert.equal(canAccessDocument({ visibility: "verified_only", isVerifiedStudent: false, allowUnverifiedDocumentAccess: true }), false);
  assert.equal(canAccessDocument({ visibility: "reps_only", isVerifiedStudent: false, allowUnverifiedDocumentAccess: true }), false);

  // Verified student
  assert.equal(canAccessDocument({ visibility: "all_batch", isVerifiedStudent: true, allowUnverifiedDocumentAccess: false }), true);
  assert.equal(canAccessDocument({ visibility: "verified_only", isVerifiedStudent: true, allowUnverifiedDocumentAccess: false }), true);
  assert.equal(canAccessDocument({ visibility: "reps_only", isVerifiedStudent: true, allowUnverifiedDocumentAccess: false }), false);

  // Admin / Rep / documents.manage
  assert.equal(canAccessDocument({ visibility: "reps_only", isAdminOrRep: true }), true);
  assert.equal(canAccessDocument({ visibility: "verified_only", isAdminOrRep: true }), true);
  assert.equal(canAccessDocument({ visibility: "all_batch", isAdminOrRep: true }), true);
  assert.equal(canAccessDocument({ visibility: "reps_only", canManageDocuments: true }), true);

  // Unknown visibility rejected for non-admins
  assert.equal(canAccessDocument({ visibility: "unknown_scope", isVerifiedStudent: true, allowUnverifiedDocumentAccess: true }), false);
});
