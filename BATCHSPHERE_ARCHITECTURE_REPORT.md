# BatchSphere — Phase 1 Architecture, Database, Security & Repository Audit Report

> **Audit Scope:** Read-only inspection of `batchsphere` (Next.js App Router + Supabase + Tailwind CSS).
> **Note on Working Tree:** At audit time, `git status --short` shows **38 modified** and **7 untracked** files (in-progress uncommitted work). All Phase 1 findings preserve these uncommitted changes.

---

## 1. Current Architecture

- **Framework & Runtime:** Next.js App Router (`src/app/`), TypeScript (`tsconfig.json` with `strict: true`, `incremental: true`), Tailwind CSS (`tailwind.config.ts` scoped to `src/`), and Supabase (`@supabase/supabase-js` + `@supabase/ssr`).
- **Rendering Model:**
  - `src/app/layout.tsx` sets `export const dynamic = "force-dynamic"` at the root, making every route dynamically server-rendered.
  - All `page.tsx` and `layout.tsx` files under `src/app/` are **Server Components**; only the 3 `error.tsx` boundaries use `"use client"`.
  - Interactive views are delegated to `"use client"` feature components under `src/components/` (45 of 98 `.tsx` files in `src/` are client components).
- **Route Groups & Surfaces:**
  - **Public / Auth:** `/` (`src/app/page.tsx`), `/login`, `/register`, `/admin/login` (`src/app/(admin-auth)/admin/login/page.tsx`), `/auth/callback`.
  - **Admin / Committee Console (`/admin/*`):** Dashboard, Analytics, Academics, GPA & Results, Dept Selection, Coordination Calendar, Students, Verification, Events, Tasks, Documents, Requests, Announcements, Surveys, Notifications, Representatives, Settings, Audit Logs, Profile.
  - **Student Portal (`/portal/*`):** Dashboard, My Profile, Directory, Academic Records, Dept Selection, Announcements, Surveys, Events, Tasks, Documents, Requests, Notifications.
  - **API Layer (`src/app/api/*`):** REST route handlers using Zod validation (`src/lib/validations/schemas.ts`), `getAuthContext()` / `hasPermission()` (`src/lib/auth/permissions.ts`), `createClient()` (`src/lib/supabase/server.ts`), and `createAdminClient()` (`src/lib/supabase/admin.ts`).

---

## 2. Complete Database Schema Overview

All `public` tables have Row Level Security (RLS) enabled (`002`, `005`, `023`, `026`, `028`).

### Core Identity, RBAC & Governance
| Table | Purpose & Key Columns | Key Constraints / Relationships |
|---|---|---|
| `profiles` | Authenticated user profiles (`id`, `email`, `full_name`, `avatar_url`, `theme_preference`, `notification_preferences`) | PK `id` → `auth.users(id)` |
| `roles` | 8 system roles (`slug`, `name`, `is_system`) | Unique `slug`; `batch_owner` displayed as Super Admin |
| `permissions` | 22 granular permission keys (`key`, `description`) | Unique `key` |
| `role_permissions` | Role-to-permission mapping (`role_id`, `permission_id`) | Composite PK/Unique; owner-only RLS (`006`) |
| `user_roles` | Role assignments (`profile_id`, `role_id`, `department_id`) | Links `profiles` ↔ `roles`; optional `department_id` for `department_representative` scoping (`027`) |
| `system_bootstrap_state` | Singleton lock for initial Super Admin bootstrap (`005`) | Atomic `bootstrap_initial_super_admin` RPC |
| `system_settings` | Key-value JSONB config (`app_branding`, `theme_settings`, `gpa_policy`, `portal_modules`, etc.) | Audited via trigger (`008`) |
| `audit_logs` | Immutable action log (`actor_id`, `actor_type`, `category`, `action`, `status`, `metadata`, snapshots) | Extended in `026`, `028` |

### Students, Sessions & Custom Fields
| Table | Purpose & Key Columns | Key Constraints / Relationships |
|---|---|---|
| `students` | Master batch student records (`registration_number`, `student_id`, `index_number`, `nic_normalized`, `date_of_birth`, `full_name`, `email`, `department_id`, `profile_id`, `status`, `verification_status`, `custom_fields`, `metadata`, `search_text`) | `profile_id` → `profiles(id)`; `department_id` → `departments(id)`; protected columns guarded by `guard_students_protected_columns()` trigger (`018`, `021`, `026`, `028`) |
| `student_sessions` | DB-backed sessions for cookie-based student auth (`026`) | `service_role`-only RLS |
| `student_custom_field_definitions` | Dynamic student profile fields (`026`) | Admin-managed |
| `student_import_batches` & `student_import_mappings` | CSV student import history, rollback state, and saved column mappings (`026`) | Supports rollback |

### Academics, Results & Department Selection
| Table | Purpose & Key Columns | Key Constraints / Relationships |
|---|---|---|
| `departments` | Academic departments (`code`, `name`, `capacity`, `hod_name`, `is_active`) | Unique `code` |
| `academic_years` | Academic year definitions (`name`, `start_date`, `end_date`, `is_current`) | Referenced by `semesters` & `modules` |
| `semesters` | Semesters 1–8+ (`academic_year_id`, `semester_number`, `name`, `start_date`, `end_date`, `status`, `is_current`) | `028` adds seeding for Semesters 1–8 |
| `modules` | Course modules (`code`, `title`, `credits`, `semester_id`, `semester_number`, `academic_year_id`, `department_id`, `is_common`, `is_core`, `module_type`, `counts_toward_gpa`, `is_archived`) | **Limitation:** `modules.code` is globally `UNIQUE` (`001:154`) |
| `enrolments` | Student module enrolments (`student_id`, `module_id`, `semester_id`) | Links students to modules |
| `grading_scales` | Configurable grade-to-point rules (`name`, `rules` JSONB, `is_default`) | Global default singleton |
| `results` | Student module results (`student_id`, `module_id`, `semester_id`, `marks`, `grade`, `grade_point`, `result_status`, `attempt_number`) | **Limitation:** `UNIQUE (student_id, module_id, semester_id)` (`001:207`) prevents multiple attempts in the same semester |
| `result_import_batches` | Result CSV import audit/batch tracking (`028`) | **Limitation:** Lacks `status` / rollback tracking |
| `department_selection_cycles`, `department_preferences`, `department_allocations` | Merit-based department preference submission & GPA-ranked allocation | Atomic RPCs (`021`, `022`) |

### Coordination, Communication & Operations
- `events` (extended in `017` for coordination calendar: `all_day`, `responsible_rep_id`, `attachment_document_id`, `visibility_status`, `target_department_id`)
- `public_holidays` (Sri Lankan Poya/public/bank/mercantile/special holidays, `028`)
- `announcements`, `surveys`, `survey_questions`, `survey_submissions` (anonymity in `023`, editing in `015`), `tasks`, `task_submissions` (grading guard in `022`), `documents` (storage RLS aligned in `019`), `requests`, `notifications`.

---

## 3. Existing Migration History

26 migration files exist under `supabase/migrations/` (`012` and `014` are absent):

1. `001_initial_schema.sql` — Core tables, enums, FKs, and constraints.
2. `002_rls_policies.sql` — Initial RLS enablement and policies.
3. `003_indexes_and_search.sql` — `pg_trgm` indexes and `global_search` RPC.
4. `004_storage_and_seed.sql` — Storage buckets, 8 roles, 20 permissions, default grading scale & settings.
5. `005_super_admin_bootstrap.sql` — `system_bootstrap_state` & atomic `bootstrap_initial_super_admin`.
6. `006_bootstrap_security_hardening.sql` — Locks `role_permissions` to owner-only.
7. `007_authenticated_auth_select_grants.sql` — Minimal `SELECT` grants for authenticated users.
8. `008_system_settings_defaults_and_grants.sql` — `system_settings` defaults and audit trigger.
9. `009_service_role_settings_read_grant.sql` — Service role read grant on `system_settings`.
10. `010_departments_select_grant.sql` — Public/authenticated `SELECT` on `departments`.
11. `011_students_insert_grant.sql` — `INSERT` grant on `students` for registration.
12. `013_restricted_student_directory.sql` — Privacy-aware `get_student_directory` RPC.
13. `015_survey_response_editing.sql` — Allows editing survey responses while open.
14. `016_survey_response_access_control.sql` — Adds `surveys.responses.view` permission.
15. `017_coordination_calendar_extensions.sql` — Extends `events` for coordination calendar.
16. `018_harden_students_rls.sql` — Hardens `students` RLS & adds `guard_students_protected_columns()` trigger.
17. `019_harden_documents_storage_rls.sql` — Aligns `can_access_document` storage and table RLS.
18. `020_minimal_table_grants.sql` — Enforces least-privilege table grants.
19. `021_atomic_allocation_rpcs.sql` — Atomic department allocation RPCs + `batchsphere.allocation_publish` bypass in `guard_students_protected_columns()`.
20. `022_harden_registration_tasks_preferences.sql` — Deferred email-confirmation student linking, `task_submissions` grading guard, `replace_department_preferences` RPC.
21. `023_survey_anonymity_and_analytics_rpcs.sql` — Survey anonymity enforcement & `get_admin_analytics_summary` RPC.
22. `024_portal_policy_announcements_rls.sql` — `portal_allows_unverified_announcements` policy support.
23. `025_security_indexes_hardening.sql` — Restricts `profiles` `SELECT` and adds hot-path indexes.
24. `026_student_auth_and_flexible_fields.sql` — Extended `students` fields, `student_sessions`, `student_custom_field_definitions`, `student_import_mappings`, `audit_logs` extensions, content `visibility_status`/`target_department_id` (**regression:** overwrote `guard_students_protected_columns()` without allocation bypass).
25. `027_phase2_rbac_themes_hardening.sql` — Adds `portal.access` permission, `department_representative` scoping (`is_department_rep_only()`), `guard_super_admin_role_protection`.
26. `028_academic_semesters_holidays_audit_snapshot.sql` — Restores `service_role` grants, semesters 1–8 seeding, module `is_common`/`module_type`/`counts_toward_gpa`, `results.result_status`/`attempt_number`, `result_import_batches`, `public_holidays`, audit snapshots (**regression:** also overwrote `guard_students_protected_columns()` without allocation bypass).

---

## 4. Authentication Architecture

### Admin / Representative Authentication
- **Supabase Auth:** Email/password and Google OAuth (`src/app/auth/callback/route.ts`).
- **Session & Route Guard:** `src/middleware.ts` refreshes Supabase SSR cookies and enforces `/admin/*` vs `/portal/*` access.
- **Bootstrap:** `src/lib/auth/bootstrap.ts` + `POST /api/auth/bootstrap-admin` atomically promotes the first Super Admin when `system_bootstrap_state` is uninitialized.

### Dual-Path Student Authentication
Students can authenticate via two mechanisms (`src/lib/auth/portal-auth.ts`):
1. **Supabase Auth (Google OAuth / Email):** Links `students.profile_id` upon email confirmation (`022:14-96`). Compatibility note: Google OAuth works cleanly when the student's `students.email` matches their Google account email and is verified, or when registered via `/register`.
2. **Credential-Based Student Session (`bs_student_session`):** `POST /api/student-auth/login` verifies `registration_number`/`student_id` + `nic_normalized` + `date_of_birth` using `constantTimeEqual` (`src/lib/auth/student-session.ts`), rate-limiting (`src/lib/security/rate-limit.ts`), and an HTTP-only cookie backed by `student_sessions`.
   - **Architectural Implication:** `bs_student_session` users have `auth.uid() IS NULL` in PostgreSQL, so `createPortalDataClient()` (`src/lib/auth/portal-auth.ts:157-162`) uses `createAdminClient()` (`service_role`) and relies on application-level filtering.

---

## 5. RBAC and Permission Structure

- **8 System Roles (`roles`):** `batch_owner` (UI label: `Super Admin`), `main_representative`, `assistant_representative`, `academic_representative`, `department_representative`, `event_coordinator`, `finance_representative`, `student`.
- **22 Permissions (`permissions`):** 20 seeded in `004_storage_and_seed.sql`, plus `surveys.responses.view` (`016`) and `portal.access` (`027`).
- **Department Scoping:** `department_representative` is scoped to its assigned `user_roles.department_id` via `isDepartmentScoped` (`src/lib/auth/permissions.ts:118-119`), `canAccessDepartmentResource()` / `enforceDepartmentScope()` (`src/lib/auth/department-scope.ts`), and `is_department_rep_only()` in RLS (`027:53-74`).

### Root Cause of Student Editing "Forbidden" (403) Errors
1. **Missing `students.edit` on Seeded Roles:** `PATCH /api/admin/students` (`src/app/api/admin/students/route.ts:646-648`) requires `students.edit`. In `004_storage_and_seed.sql:76-112`, only `batch_owner`, `main_representative`, and `assistant_representative` are seeded with `students.edit`. `department_representative` and `academic_representative` only have `students.view`—so even though `027:239-261` added department-scoped `UPDATE` RLS for `department_representative`, the API rejects them with `403 Forbidden` unless `students.edit` is explicitly granted.
2. **Department Scope / Unassigned Students:** Even when `department_representative` has `students.edit`, `canAccessDepartmentResource()` (`route.ts:689-694`), `enforceDepartmentScope()` (`route.ts:815-825`), and `students_update_own_or_admin` (`027:240-261`) return `403` if the rep has no `department_id` in `user_roles`, if the student is unassigned (`department_id IS NULL`), or if the student/target belongs to another department.
3. **Student Self-Edit Removed:** `018_harden_students_rls.sql:23-33` removed student self-update RLS; `src/app/portal/profile/page.tsx` is read-only.
4. **Allocation Publish `42501` Error:** `publish_department_allocation_cycle()` fails for roles without `students.edit`/`students.verify` (e.g., `academic_representative`) because `026` and `028` overwrote `guard_students_protected_columns()` and dropped the `batchsphere.allocation_publish = 'true'` bypass from `021`.

---

## 6. Existing Academic Management Implementation

- **Semester & Year Helpers (`src/lib/academics/semesters.ts`):** Defines `STANDARD_SEMESTERS` (1–8) and `MIN/MAX_SEMESTER_NUMBER` (1–12). Classifies Semesters 1–2 as **Year 1 — Common Foundation** (`isCommonFoundationSemester`), Semesters 3–6 as **Department Curriculum**, and Semesters 7–8 as **Final Year**. Includes `computeStandardSemesterDates()` for deterministic 6-month semester date generation.
- **GPA & Grading (`src/lib/academics/gpa.ts`):**
  - Provides `DEFAULT_GRADING_SCALE` (A+ down to E) and configurable `GradeRule[]` resolution (`resolveGradeFromMarks`, `resolveGradePointFromLetter`, `resolveCanonicalGradeLetter`).
  - Handles special result statuses (`incomplete` → `I`, `withdrawn` → `W`, `absent` → `AB`, `exempt` → `EX`).
  - Supports repeat policies (`highest`, `latest`, `all`), `includeFailed`, and `decimalPlaces` via `calculateGPA()`.
- **Department Allocation (`src/lib/academics/allocation.ts`):** Merit-based GPA-ranked simulation (`simulateDepartmentAllocation()`) sorting candidates by GPA descending (tie-broken by `registrationNumber` ascending) against department capacities.
- **Monolithic API (`src/app/api/admin/academics/route.ts`):** 1,991-line handler with 81 `.from(` calls handling `academic_year`, `semester`, `seed_standard_semesters`, `module`, `grading_scale`, `department`, etc.

---

## 7. Existing CSV Import Architecture

- **Student CSV Import:**
  - `src/lib/import/column-mapper.ts` (857 lines) + `src/lib/import/csv-students.ts` (625 lines) + `src/app/api/students/import/preview/route.ts` + `src/app/api/students/import/route.ts` (876 lines).
  - Supports auto-detection of column aliases, saved mappings (`student_import_mappings`), custom fields, NIC/date normalization, Zod row validation, and batch rollback (`student_import_batches`).
  - **Formula Injection Protection:** `src/app/api/students/export/route.ts` (`L12-22`) neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r`.
- **Results CSV Import:**
  - `src/lib/import/csv-results.ts` (578 lines) + `src/app/api/admin/results/route.ts` + `result_import_batches` (`028`).
  - Auto-maps `registration_number`, `student_id`, `index_number`, `module_code`, `marks`, `grade`, `credits`, `result_status`, `attempt_number`.
  - **Gap:** `result_import_batches` lacks `status`/rollback support present in `student_import_batches`.
- **Client Wizard:** `src/components/admin/csv-import-wizard.tsx` (1,386 lines) lazy-loads `papaparse` and `xlsx` via dynamic `import()`.

---

## 8. Existing Calendar Implementation

- **Aggregator (`src/lib/calendar/aggregator.ts`, 549 lines):** Unified `CalendarItem` model aggregating 4 sources: `event`, `survey` (`closes_at`), `announcement` (`expires_at`), and `task` (`due_date`), timezone-aware (default `Asia/Colombo`), with overdue/due-soon/upcoming flags.
- **Sri Lanka Holidays (`src/lib/calendar/sri-lanka-holidays.ts`, 1,269 lines & `src/app/api/admin/holidays/route.ts`, 850 lines):** Supports `poya`, `public`, `bank`, `mercantile`, and `special` holidays stored in `public_holidays` (`028`).
- **UI (`src/components/admin/coordination-calendar.tsx`, 1,273 lines):** Large client component rendering month/agenda views, filters, and holiday overlays.

---

## 9. Existing Theme System

- **Catalog (`src/lib/themes/catalog.ts`):** 7 built-in themes: `midnight-aurora` (default), `ocean-depth`, `emerald-night`, `royal-violet`, `arctic-light`, `graphite`, `sunset-glow`.
- **CSS Tokens (`src/app/globals.css`, 672 lines):** `:root[data-theme="..."]` CSS custom properties (`--background`, `--foreground`, `--card`, `--primary`, `--aurora-*`, `--glass-*`, `--shadow-*`, `--aurora-mesh`).
- **SSR Bootstrap & Persistence (`src/app/layout.tsx:33-58`):** Inline `<script>` in `<head>` prevents FOUC by resolving `data-theme` from `localStorage` clamped against admin-configured `enabledThemes` (for `/admin`) and `studentEnabledThemes` (for `/portal`), paired with `ThemeProvider` (`next-themes`).

---

## 10. Existing UI Component Architecture

- **Shell (`src/components/layout/app-shell.tsx`, 632 lines):** Shared responsive sidebar + header + `GlobalSearchDialog` + `ThemeToggle` for both `/admin` (grouped nav with permission checks) and `/portal` (module-visibility-gated nav).
- **UI Primitives (`src/components/ui/`):** Radix-based/Tailwind primitives (`badge`, `brand-loader`, `button`, `card`, `dialog`, `input`, `select`, `skeleton`, `success-feedback`, `table`, `tabs`, `theme-toggle`).
- **Admin Monoliths:** `students-manager.tsx` (2,257 lines), `settings-manager.tsx` (1,824 lines), `academics-manager.tsx` (1,746 lines), `csv-import-wizard.tsx` (1,386 lines), `coordination-calendar.tsx` (1,273 lines), `surveys-admin.tsx` (988 lines), `analytics-dashboard-client.tsx` (979 lines), `representatives-manager.tsx` (974 lines), `audit-logs-viewer.tsx` (870 lines).

---

## 11. Repository Size & Optimization Opportunities

- **Git Tracking Hygiene:** 207 tracked files (`git count-objects -vH`: 582 loose / 1.10 MiB, 3 packs / 99.71 MiB, 0 garbage). **Zero** build artifacts (`tsconfig.tsbuildinfo`, `.next/`, `node_modules/`, logs, `.env*`) or large binaries are tracked. No `public/` directory exists; largest tracked file is `package-lock.json` (265,988 B).
- **Unused Dependencies (7 in `package.json` with 0 occurrences in `src/` or `tests/`):**
  `@radix-ui/react-avatar`, `@radix-ui/react-label`, `@radix-ui/react-separator`, `@radix-ui/react-switch`, `date-fns`, `react-hook-form`, `@hookform/resolvers`.
- **Safe Cleanup Opportunities:** Remove the 7 unused dependencies (after `typecheck` + `build` verification) and decompose the 53 files in `src/` that exceed 300 lines.

---

## 12. Security Vulnerabilities & Risks

1. **Critical — `guard_students_protected_columns()` Regression (`026`, `028`):** Overwrote `021`'s `batchsphere.allocation_publish = 'true'` bypass, breaking `publish_department_allocation_cycle()` for non-`students.edit` roles.
2. **High — `service_role` Reliance for `bs_student_session` (`src/lib/auth/portal-auth.ts`, `src/app/api/search/route.ts`):** Cookie-authenticated students have `auth.uid() IS NULL`, forcing `createPortalDataClient()` to use `createAdminClient()` (`service_role`). Any missing manual filter in a portal query would expose cross-student/cross-department data.
3. **Medium — RBAC / RLS Mismatch on `students.edit`:** `027` added department-scoped `UPDATE` RLS for `department_representative`, but `004` did not seed `students.edit` for `department_representative`, and `DELETE /api/admin/students` (`route.ts:907`) checks `students.delete` which is not a seeded permission.
4. **Low — `result_import_batches` Lacks Rollback State:** Unlike `student_import_batches`, result imports cannot be cleanly rolled back via batch status.
5. **Verified Clean:** No hardcoded secrets in repo; `validateAdminEnv()` rejects anon/publishable keys; CSV export neutralizes formula injection.

---

## 13. Performance Bottlenecks

1. **Redundant RPC Call (`src/app/portal/directory/page.tsx:80-108`):** Calls `supabase.rpc("get_student_directory", { max_rows: 100 })` alongside `getPortalDirectoryEntries(...)` for Supabase-auth users and discards `rpcResult.data`.
2. **Sequential N+1 DB Updates (`src/app/api/students/import/route.ts:800-814`):** `confirmOverwrite` updates students one-by-one in a `for` loop instead of batched RPC/upserts.
3. **2,000-Row Facet Scan (`src/app/admin/students/page.tsx:182-231`):** Fetches up to 2,000 `district, gender` rows on every directory load to compute filter facets in JS.
4. **Root `force-dynamic` (`src/app/layout.tsx:12`):** Prevents static optimization on public/auth routes (`/`, `/login`, `/register`).
5. **Static `recharts` Import (`src/components/admin/analytics-dashboard-client.tsx:15-27`):** Bundled eagerly on `/admin/analytics` instead of lazy-loaded via `next/dynamic`.
6. **Oversized Client & API Files:** `students-manager.tsx` (2,257 lines), `academics/route.ts` (1,991 lines, 81 `.from(` calls), `settings-manager.tsx` (1,824 lines), `academics-manager.tsx` (1,746 lines).

---

## 14. Existing Features That Must Be Preserved

- Dual-path student authentication (Supabase Auth Google OAuth/Email + `bs_student_session` NIC/DOB/RegNo cookie).
- 8-role RBAC + `department_representative` scoping + Super Admin bootstrap lock.
- 7-theme CSS token system with FOUC-free `<head>` bootstrap and per-surface (`admin` vs `portal`) theme clamping.
- Student & Results CSV import wizards with column-alias auto-detection, saved mappings, and formula-injection-safe export.
- Merit-based GPA-ranked department allocation simulation & atomic publish RPCs.
- Coordination calendar aggregating events, surveys, announcements, tasks, and Sri Lankan public holidays.
- Comprehensive `audit_logs` with actor/category/status and before/after snapshots.

---

## 15. Academic Database Design Preparation (Unified Proposed Schema)

> **Principle:** Extend and normalize the existing `001`/`028` tables without creating duplicate parallel tables and **without inventing University of Ruhuna grading rules** (grading rules remain configurable in `grading_scales`).

| Domain | Existing Table(s) | Proposed Unified Enhancements (Phase 2+) |
|---|---|---|
| **Academic Years** | `academic_years` | Keep as canonical year anchor (`id`, `name`, `start_date`, `end_date`, `is_current`). |
| **Semesters 1–8** | `semesters` | Keep `academic_year_id`, `semester_number` (1–8 standard, up to 12 extended), `status` (`planned`/`active`/`completed`/`archived`), `is_current`. Add unique constraint `(academic_year_id, semester_number)` if not enforced. |
| **Common 1st-Year & Dept Modules** | `modules` | Keep `is_common` (true for Semesters 1–2 foundation), `department_id` (nullable when `is_common = true`, required when `is_common = false`), `semester_number`, `credits`, `module_type` (`core`/`elective`/`optional`/`non_gpa`), `counts_toward_gpa`. **Change:** Replace global `UNIQUE(code)` with `UNIQUE(code, academic_year_id)` (or `UNIQUE(code, department_id, semester_number)`) to support curriculum versioning across years. |
| **Student Dept Assignments** | `students.department_id` + `department_allocations` | Keep `students.department_id` as current assignment; restore `batchsphere.allocation_publish = 'true'` bypass in `guard_students_protected_columns()`. Optionally add `student_department_history` or audit metadata for transfers. |
| **Semester Results & Repeats** | `results` | Keep `student_id`, `module_id`, `semester_id`, `marks`, `grade`, `grade_point`, `result_status`, `attempt_number`, `import_batch_id`. **Change:** Update `UNIQUE(student_id, module_id, semester_id)` → `UNIQUE(student_id, module_id, semester_id, attempt_number)` so repeat attempts in any semester are cleanly stored. |
| **Grade Scales** | `grading_scales` | Keep configurable `rules` JSONB (`grade`, `min_marks`, `max_marks`, `grade_point`). Add optional `academic_year_id` / `department_id` nullable FKs so institutions can override scales per cohort without hardcoding university rules. |
| **GPA Calculation Rules** | `system_settings` (`gpa_policy`) | Formalize `gpa_policy` (`repeat_policy`: `highest`/`latest`/`all`, `decimal_places`, `include_failed`) and optionally add a `student_semester_gpa_summaries` materialized/cached table updated on result write/import. |
| **CSV Import History** | `student_import_batches`, `result_import_batches` | Align `result_import_batches` with `student_import_batches` by adding `status` (`completed`/`rolled_back`/`failed`), `rolled_back_at`, `rolled_back_by`, and `file_name` for full auditability and rollback. |

---

## 16. Recommended Implementation Strategy & Phase 2 Plan

### Implementation Dependencies
1. **Uncommitted Changes First:** Review/commit or stash the 38 modified + 7 untracked files before creating any new migrations or branches.
2. **DB Trigger Fix Before Allocation Testing:** `guard_students_protected_columns()` must be fixed before testing `publish_department_allocation_cycle()`.
3. **Schema Constraints Before Repeat Results:** `results` unique constraint (`attempt_number`) and `modules.code` uniqueness must be updated before importing repeat/multi-year results.
4. **RBAC Seed Alignment Before UI Edits:** Decide whether `department_representative` / `academic_representative` should receive `students.edit` by default, and align `004` / `027` / `PATCH /api/admin/students`.

### Concise Phase 2 Execution Plan (Awaiting Explicit Approval)
1. **Migration 029 (Database & Security Fixes):**
   - Restore `batchsphere.allocation_publish = 'true'` bypass in `guard_students_protected_columns()`.
   - Update `results` unique constraint to include `attempt_number` and `modules.code` uniqueness for curriculum versioning.
   - Add `status` / rollback columns to `result_import_batches`.
   - Align `students.edit` / `students.delete` RBAC seeding and `department_representative` permissions as approved.
2. **Quick-Win Performance & Hygiene Fixes:**
   - Remove redundant `get_student_directory` RPC in `src/app/portal/directory/page.tsx`.
   - Batch `confirmOverwrite` updates in `src/app/api/students/import/route.ts`.
   - Replace 2,000-row facet scan in `src/app/admin/students/page.tsx` with a distinct SQL/RPC query.
   - Remove the 7 unused `package.json` dependencies after `npm run typecheck && npm run build`.
3. **Modularization (Phase 2/3):**
   - Split `src/app/api/admin/academics/route.ts` into resource-specific handlers.
   - Lazy-load `recharts` in `analytics-dashboard-client.tsx` and split top client monoliths (`students-manager.tsx`, `academics-manager.tsx`, `settings-manager.tsx`).
