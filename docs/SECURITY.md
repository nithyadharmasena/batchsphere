# BatchSphere Security Architecture & Threat Model

This document details BatchSphere's authentication architecture, the 3-field student authentication threat model, privilege separation between students and administrators, data-minimization and privacy boundaries, and why BatchSphere relies on real server-side enforcement rather than client-side DevTools blocking.

---

## 1. Dual Authentication Model & Privilege Separation

BatchSphere enforces a strict separation between **Student Portal authentication** (`/`) and **Administrator / Representative authentication** (`/admin/login`):

| Surface | Entry URL | Auth Mechanism | Session Store | Privileges |
| --- | --- | --- | --- | --- |
| **Student Portal** (`/portal/**`) | `/` | 3-field identity verification (`Student ID / Registration Number`, `NIC Number`, `Date of Birth`) | Server-side `public.student_sessions` + `bs_student_session` HTTP-only cookie | Strictly `roles: ["student"]`, `permissions: Set()`, `isAdminOrRep: false`. Zero access to `/admin` or `/api/admin/*`. |
| **Admin Console** (`/admin/**`) | `/admin/login` | Google OAuth via Supabase Auth + `/auth/callback` role validation | Supabase Auth JWT/cookies | Requires at least one non-`student` role in `public.user_roles`. Unauthorized Google accounts are automatically signed out and logged (`ADMIN_LOGIN_DENIED`). |

### Middleware & Route Enforcement
- `src/middleware.ts`:
  - Redirects unauthenticated `/portal` requests to `/?redirectTo=%2Fportal`.
  - Redirects unauthenticated `/admin` requests (including requests holding only a `bs_student_session` cookie) to `/admin/login?redirectTo=%2Fadmin`.
  - Returns `401` JSON (`Cache-Control: no-store`) for unauthenticated `/api/*` requests and blocks student-session cookies from `/api/admin/*`.
  - Enforces same-origin / `Sec-Fetch-Site` CSRF protection (`403` JSON) on all mutating `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- `src/lib/auth/portal-auth.ts`:
  - `getPortalActor()` builds student-session actors with `isAdminOrRep: false` and an empty `permissions` set (`hasPortalAdminBypass(actor)` is always `false` for `student_session`).

---

## 2. Student 3-Field Authentication Threat Model

### Context & Knowledge-Based Limitations
BatchSphere's student portal login at `/` uses three pre-imported institutional identifiers:
1. **Student ID or Registration Number** (`identifier`)
2. **NIC Number** (`nic`)
3. **Date of Birth** (`date_of_birth`, `YYYY-MM-DD`)

Because these attributes are **knowledge-based identifiers** (rather than high-entropy secret passwords or hardware MFA tokens), anyone who obtains a student's Registration Number, NIC Number, and Date of Birth could attempt to authenticate as that student. Consequently, BatchSphere treats the 3-field login as a controlled portal-access gate for a single batch cohort and pairs it with **defense-in-depth mitigations** to limit brute-force, enumeration, lateral movement, and PII exposure.

### Defense-in-Depth Mitigations
1. **Strict 3-Field Validation & Normalization (`src/app/api/student-auth/login/route.ts`, `src/lib/auth/student-session.ts`)**:
   - Requests are validated with a `.strict()` Zod schema that rejects unexpected fields (`password`, `otp`, `google`, etc.).
   - Inputs are normalized (`normalizeStudentIdentifier`, `normalizeNic`, `normalizeDob` with strict calendar date verification) and matched exclusively server-side via `createAdminClient()` (`service_role`).
   - NIC and Date of Birth comparisons use constant-time equality (`constantTimeEqual()` over SHA-256 digests).
2. **Brute-Force Rate Limiting (`src/lib/security/rate-limit.ts`)**:
   - IP-scoped sliding window: **10 attempts per 15 minutes** per client IP.
   - Identifier-scoped sliding window: **5 attempts per 15 minutes** per normalized Student ID / Registration Number.
   - Exceeded limits return `429 Too Many Requests` with `Retry-After` and `Cache-Control: no-store`.
3. **Account Enumeration Protection**:
   - Unknown student identifiers, invalid NICs, invalid dates of birth, non-`active` accounts (`pending_verification`, `suspended`, `graduated`, `withdrawn`), and `rejected` verifications all return the **identical generic `401`** payload:
     `{ "error": "Invalid student credentials or ineligible account." }`.
4. **Opaque, DB-Backed HTTP-Only Sessions (`public.student_sessions`)**:
   - Tokens are 256-bit cryptographically random (`crypto.randomBytes(32).toString("base64url")`), stored in `public.student_sessions` only as SHA-256 `token_hash` values.
   - `public.student_sessions` has RLS enabled with `REVOKE ALL ... FROM PUBLIC, anon, authenticated` (`service_role` only).
   - Cookies are `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in production, with a 7-day TTL (`STUDENT_SESSION_TTL_SECONDS`).
   - `POST /api/student-auth/logout` revokes `revoked_at` in PostgreSQL and clears the cookie (`maxAge: 0`).
   - `getStudentSession()` never returns `nic_normalized`, `date_of_birth`, or `token_hash`.
5. **Audit Redaction & Monitoring (`src/lib/audit.ts`)**:
   - All `STUDENT_LOGIN`, `STUDENT_LOGIN_FAILED`, and `STUDENT_LOGOUT` events are recorded in `public.audit_logs`.
   - `redactSensitiveAuditValues()` recursively replaces sensitive keys (`nic`, `nic_normalized`, `dob`, `date_of_birth`, `password`, `token`, `secret`, `cookie`, `authorization`, camelCase variants) with `"[REDACTED]"` before writing to the database.
6. **Zero Privilege Escalation**:
   - Student sessions cannot access `/admin` routes, RBAC management, student CSV import/export, or full student records.

---

## 3. Why Client-Side DevTools / Right-Click Blocking Is NOT Implemented

BatchSphere **intentionally does not implement** browser "anti-DevTools", right-click disabling, `F12` interception, or text-selection blocking:

- **Security Theater vs. Real Controls**: Any JavaScript running in a user's browser can be paused, bypassed, inspected via browser menus, or bypassed completely with `curl` / `fetch`. Blocking right-click or `Ctrl+Shift+I` degrades accessibility (keyboard navigation, screen readers, copy/paste of registration numbers) while providing zero protection against an attacker.
- **How BatchSphere Enforces Real Data Security**:
  1. **Server-Side Authorization & Data Minimization**: Sensitive columns (`nic_normalized`, `date_of_birth`, `guardian_name`, `guardian_phone`, `address`) are never sent to the student directory (`getPortalDirectoryEntries`) or exposed by `getStudentSession()`. `sync_student_search_text()` explicitly excludes `nic_normalized` and `date_of_birth` from `search_text`.
  2. **PostgreSQL Row Level Security (RLS) & Column Guard Triggers**: `018_harden_students_rls.sql`, `025_security_indexes_hardening.sql`, and `026_student_auth_and_flexible_fields.sql` enforce RLS policies, `SET search_path = ''`, least-privilege table grants, and `guard_students_protected_columns()`.
  3. **Short-Lived Signed Storage URLs**: Document downloads (`/api/documents/[id]/download`) authenticate the caller (`getAuthContext` or `getStudentSession`), verify `portal_modules.documents`, department targeting, and `visibility`, log `DOCUMENT_DOWNLOAD`, and issue a **60-second signed URL** rather than exposing public bucket paths.
  4. **Anonymous Survey Isolation**: Anonymous survey submissions store `respondent_id: null` in `survey_responses` and scrub `actorId`, `studentActorId`, `ipAddress`, and `userAgent` from the audit log entry.
  5. **Hardened HTTP Headers (`next.config.ts`)**: Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy`, and production HSTS.

---

## 4. Super Admin RBAC, Department Isolation & Audit Log Scoping

- **Role Display & Escalation Prevention**:
  - `batch_owner` is labeled `"Super Admin"` across the UI (`formatRoleLabel("batch_owner") === "Super Admin"`) and migration `026`.
  - `/api/admin/roles` and `/api/admin/representatives` restrict role creation, role deletion, permission matrix updates, and `batch_owner` assignments strictly to `batch_owner` (`isSuperAdmin()`).
  - System roles (`is_system = true`) cannot be deleted, and `batch_owner` / `student` base roles cannot be renamed or edited.
- **Super Admin Deletion & Demotion Protection (Phase 2)**:
  - **UI (`src/components/admin/representatives-manager.tsx`)**: Revoke/delete buttons are completely removed on `batch_owner` rows and replaced with a `"Protected"` badge.
  - **API (`DELETE /api/admin/representatives`)**: Any attempt to revoke a `batch_owner` assignment or self-revoke a user's own highest-level governance assignment returns `403` and logs `REVOKE_ROLE_DENIED` (`category: "security"`, `status: "denied"`).
  - **Database Trigger (`027_phase2_rbac_themes_hardening.sql`)**: `public.guard_super_admin_role_protection()` (`BEFORE DELETE OR UPDATE ON public.user_roles`) blocks non-`service_role` modifications/deletions of `batch_owner` rows and blocks removing or demoting the last remaining `batch_owner` even via privileged paths (`ERRCODE 42501`).
- **Portal-Transfer Permission (`portal.access`)**:
  - Seeded in `027_phase2_rbac_themes_hardening.sql` without auto-granting to non-Super-Admin roles.
  - `AppShell` renders `"Switch to Student Portal"` in admin mode **only** for Super Admin (`batch_owner`) or roles explicitly granted `portal.access`.
- **Department Representative Immutability, Auto-Targeting & Cross-Department Prevention**:
  - `POST /api/admin/representatives` requires an active `department_id` when assigning `department_representative`.
  - `src/lib/auth/department-scope.ts` (`getDepartmentScope`, `enforceDepartmentScope`, `canAccessDepartmentResource`) and `027_phase2_rbac_themes_hardening.sql` (`current_assigned_department_id()`, `is_department_rep_only()`) enforce fail-closed `403` when unassigned, auto-target `POST` creations to the representative's assigned department, reject cross-department payloads with `403`, and block cross-department reads/updates/deletes across Students, Announcements, Events, Tasks, Surveys, Requests, Modules, Coordination Calendar, and CSV Import/Preview.
  - Department Representatives are blocked (`403`) from managing global `departments` or `academic_years` in `/api/admin/academics`, and `DELETE /api/admin/academics` enforces `409 Conflict` reference-integrity guards before deleting departments, modules, or academic years.
- **Google-Only Admin Auth & Dedicated Admin Profile**:
  - Both `/admin/login` and `/login` exclusively use Google OAuth (`Continue with Google`), with zero email/password login form or `signInWithPassword` calls.
  - Authenticated admins/reps manage their display name and theme preference at `/admin/profile` via `GET`/`PATCH /api/admin/profile` (`admin.access` required, strict Zod validation, `Cache-Control: no-store`, `UPDATE_ADMIN_PROFILE` audit log) and never route to `/portal/profile`.
- **7-Theme Clamping & CSV Data-Integrity Safeguards**:
  - `ThemeProvider` clamps student portal themes strictly to `student_enabled_themes` (configured in `/admin/settings`).
  - CSV Import (`/api/students/import/preview` and `/api/students/import`) guarantees empty cells never overwrite existing non-empty student data, blocks ambiguous multi-student identifier conflicts as errors, never deletes missing students, and rolls back partial writes on failure.
- **Audit Log Scoping (`GET /api/admin/audit-logs`)**:
  - **Super Admin (`batch_owner`)**: Full access to all audit logs (`security`, `rbac`, `auth_admin`, `auth_student`, `students`, `portal`, `documents`).
  - **Non-Super-Admin Representatives** (with `audit_logs.view`): Automatically filtered to exclude `security`, `rbac`, and `auth_admin` categories as well as sensitive actions (`ASSIGN_ROLE`, `REVOKE_ROLE`, `TOGGLE_ROLE_PERMISSION`, `BOOTSTRAP_SUPER_ADMIN`, `ADMIN_LOGIN_DENIED`).

---

## 5. Backend Permission Matrix

> Note: Seeded defaults are defined in `004_storage_and_seed.sql` and `027_phase2_rbac_themes_hardening.sql`. Custom roles and per-role permission toggles are configurable by **Super Admin** (`batch_owner`) in `/admin/representatives`.

| Role (`slug`) | Scope | `admin.access` & `/admin/profile` | `portal.access` (Admin→Portal Switch) | `students` (`GET`/`POST`/`PATCH`/`DELETE` & CSV) | `academics` (Depts, Years, Modules) | `announcements`, `events`, `tasks`, `surveys`, `documents` | `requests` (`PATCH /api/admin/requests`) | `roles.manage`, `settings.manage`, `audit_logs.view` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Super Admin** (`batch_owner`) | **Global** (all departments) | Full (`*` bypass) | **Yes** (always allowed) | Full CRUD + Verify + Import/Export across all depts | Full CRUD (Depts, Years, Modules) with `409` delete guards | Full CRUD + Coordination Calendar across all depts | Full review (`in_review`/`approved`/`rejected`) across all depts | Full RBAC, Roles, Settings, and all Audit Logs |
| **Main Representative** (`main_representative`) | **Global** (all departments) | **Yes** | Only if explicitly granted `portal.access` | View, Create, Edit, Verify, Import/Export (all depts) | Full CRUD on Depts, Years, Modules (all depts) | Full CRUD + `notifications.send` (all depts) | Full review across all depts | `roles.manage` (cannot assign/revoke `batch_owner`), `audit_logs.view` (scoped); **no** `settings.manage` |
| **Academic Representative** (`academic_representative`) | **Global** (all departments) | **Yes** | Only if explicitly granted `portal.access` | `students.view` (read-only) | Full CRUD on Depts, Years, Modules + `results.manage` + `department_selection.manage` | `announcements.manage`, `tasks.manage`, `documents.manage` (all depts) | Full review (`requests.manage`) | **Denied** (`403`) |
| **Department Representative** (`department_representative`) | **Department-Scoped** (`assignedDepartmentId` required; `403` if unassigned) | **Yes** | Only if explicitly granted `portal.access` | `students.view` seeded; if granted `create`/`edit`/`import_export`, strictly scoped to `assignedDepartmentId` (`403` cross-dept) | **Depts & Years: `403` Denied**. **Modules**: only if granted `academics.manage`, strictly scoped to `assignedDepartmentId` | Auto-targeted & strictly scoped to `assignedDepartmentId` (`announcements`, `events`, `tasks`, `surveys`, `documents`; `403` cross-dept) | If granted `requests.manage`, strictly scoped to students in `assignedDepartmentId` (`403` cross-dept) | **Denied** (`403`) |
| **Event Coordinator** (`event_coordinator`) | **Global** | **Yes** | Only if explicitly granted `portal.access` | `students.view` (read-only) | **Denied** (`403`) | `events.manage`, `announcements.manage`, `surveys.manage`, `notifications.send` (all depts) | **Denied** (`403`) | **Denied** (`403`) |
| **Finance Representative** (`finance_representative`) | **Global** | **Yes** | Only if explicitly granted `portal.access` | `students.view` (read-only) | **Denied** (`403`) | `announcements.manage`, `documents.manage`, `analytics.view` | Full review (`requests.manage`) | **Denied** (`403`) |
| **Student** (`student`) | **Self / Published Portal** | **Denied** (`403` / redirected) | Portal-only (`/` → `/portal`) | Own profile read via `bs_student_session` / RLS; privacy-filtered directory only (no NIC/DOB/guardian) | Read-only own enrolments/results & active depts via `/portal` | Read-only published & dept-targeted items; `/api/portal/actions` RSVP, submit, vote | Submit & view own requests only | **Denied** (`403`) |
