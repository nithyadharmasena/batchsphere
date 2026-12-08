# BatchSphere Deployment & Operations Guide

This guide covers environment configuration, Supabase database setup, Vercel deployment, security controls, manual QA verification, and known dependency audit notes for BatchSphere.

---

## 1. Environment Variables

Copy [.env.example](../.env.example) to `.env.local` for local development and configure the same keys in Vercel Project Settings for Preview and Production.

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Public / Server | Recommended | Canonical `https://` origin (or `http://localhost:3000` locally) used for registration email confirmation and auth callback redirects (`src/app/api/auth/register/route.ts`, `src/app/auth/callback/route.ts`). |
| `NEXT_PUBLIC_SUPABASE_URL` | Public / Server | Yes | Supabase project URL (`https://<ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public / Server | Yes* | Supabase client publishable key (`sb_publishable_...`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public / Server | Legacy fallback* | Legacy anon JWT fallback if `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is unset (`src/lib/supabase/config.ts`). |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Yes | Supabase `service_role` / `sb_secret_...` key. Never prefix with `NEXT_PUBLIC_`. Validated against project ref & role in `src/lib/supabase/admin.ts`. |
| `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` | **Server-only** | Yes (for bootstrap) | Exact verified Google email allowed to claim the one-time initial `batch_owner` (**Super Admin**) role (`src/lib/auth/bootstrap.ts`). |

\* Either `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` must be configured.

---

## 2. Supabase Setup & Database Migrations

### Running Migrations
Apply all **28 SQL migration files** under `supabase/migrations/` in exact numeric order (`001` through `030`; numbers `012` and `014` are intentionally unused):

1. `001_initial_schema.sql` — Core tables, enums, and `updated_at` trigger function
2. `002_rls_policies.sql` — Row Level Security policies and RBAC helpers
3. `003_indexes_and_search.sql` — `pg_trgm` GIN indexes and `global_search()` RPC
4. `004_storage_and_seed.sql` — Storage buckets (`documents`, `submissions`, `avatars`, etc.) and initial roles/permissions seed
5. `005_super_admin_bootstrap.sql` & `006_bootstrap_security_hardening.sql` — Atomic one-time `batch_owner` bootstrap and immutability guards
6. `007_authenticated_auth_select_grants.sql` – `011_students_insert_grant.sql` — Incremental auth/table grants
7. `013_restricted_student_directory.sql` — Privacy-aware `get_student_directory()` RPC
8. `015_survey_response_editing.sql` & `016_survey_response_access_control.sql` — Survey response editing and role-scoped access control
9. `017_coordination_calendar_extensions.sql` — Calendar event/attachment extensions
10. `018_harden_students_rls.sql` – `020_minimal_table_grants.sql` — Protected-column triggers, document storage RLS, and least-privilege table grants
11. `021_atomic_allocation_rpcs.sql` — Transactional department allocation RPCs
12. `022_harden_registration_tasks_preferences.sql` — Deferred email-confirmation linking, task grading immutability, and preference deadline RLS
13. `023_survey_anonymity_and_analytics_rpcs.sql` — Survey anonymity enforcement and `get_admin_analytics_summary()` RPC
14. `024_portal_policy_announcements_rls.sql` — Maintenance mode & announcement visibility policies
15. `025_security_indexes_hardening.sql` — `SET search_path = ''` on core RLS helpers, tighter `profiles`/`storage.objects` policies, and hot-path indexes
16. `026_student_auth_and_flexible_fields.sql` — Extended student identity/custom fields, nullable email, `search_text` trigram index & trigger, `student_sessions` (`service_role`-only), `student_custom_field_definitions`, `student_import_mappings`, `Super Admin` display name update, extended `audit_logs`, and portal `visibility_status` / `target_department_id` RLS
17. `027_phase2_rbac_themes_hardening.sql` — Seeds `portal.access` permission (without auto-granting to non-Super-Admin roles), adds `current_assigned_department_id()` and `is_department_rep_only()` helpers, adds `guard_super_admin_role_protection()` trigger on `public.user_roles`, hardens `sync_student_search_text()` as `SECURITY DEFINER`, adds `events.all_day`, and enforces department-scoped RLS across `students`, `announcements`, `events`, `tasks`, `surveys`, and `modules`
18. `028_academic_semesters_holidays_audit_snapshot.sql` — Academic semester/result extensions, curated Sri Lankan holidays, audit snapshots, and supporting indexes
19. `029_security_remediation.sql` — Additional role-scope, security, and privilege-remediation fixes
20. `030_google_calendar_holidays.sql` — Isolated Google holiday storage, admin-readable RLS, sync-state tracking, and an atomic service-role-only synchronization RPC

### Sri Lankan Google Holiday Synchronization
- The calendar imports from Google's public **Holidays in Sri Lanka** iCalendar feed (`en.lk#holiday@group.v.calendar.google.com`). No Google API key or personal Google OAuth connection is required.
- Migration `030_google_calendar_holidays.sql` must be applied before synchronization. Imported rows are stored separately from manually curated `public_holidays` and BatchSphere events.
- A `batch_owner` (**Super Admin**) can trigger **Sync holidays** from `/admin/calendar`; the server validates the feed and writes the snapshot atomically. Other roles cannot trigger synchronization, and imported holidays are read-only.
- No scheduled-job configuration is present in this deployment setup. Synchronization is therefore manual; no cron secret or new environment variable is required. Existing server-only Supabase configuration remains required.

### Staging Verification & Rollback Considerations for Migration `027`
- **Before Applying in Production**: Take a Supabase database snapshot/backup and verify at least one active `batch_owner` row exists in `public.user_roles` (because `guard_super_admin_role_protection()` blocks removing or demoting the last remaining `batch_owner`).
- **Staging Checks**:
  1. Run `027_phase2_rbac_themes_hardening.sql` inside its `BEGIN; ... COMMIT;` transaction on staging and verify idempotency by running a second dry-run or confirming `ON CONFLICT DO NOTHING` / `ADD COLUMN IF NOT EXISTS` succeed cleanly.
  2. Verify `SELECT key FROM public.permissions WHERE key = 'portal.access';` returns 1 row and is not auto-assigned to `department_representative` or other non-`batch_owner` roles.
  3. Verify `SELECT column_name FROM information_schema.columns WHERE table_name = 'events' AND column_name = 'all_day';` returns `all_day`.
  4. Verify non-`service_role` attempts to delete a `batch_owner` row in `public.user_roles` raise `42501`.
- **Rollback Considerations**:
  - `027` only adds `events.all_day` (`BOOLEAN NOT NULL DEFAULT FALSE`), seeds `portal.access`, adds helper functions/triggers, and updates RLS policies without destructive column drops.
  - If an emergency rollback is required, drop trigger `trg_guard_super_admin_role_protection` on `public.user_roles`, restore prior RLS policies from `024`/`026`, and optionally drop `events.all_day` only if no calendar events rely on it.

### Auth Providers & Redirect URLs
In **Supabase Dashboard → Authentication**:
- **URL Configuration → Site URL**: Set to your canonical `NEXT_PUBLIC_SITE_URL` (`https://your-domain.vercel.app` in production, `http://localhost:3000` locally).
- **Redirect URLs**: Allowlist:
  - `https://your-domain.vercel.app/auth/callback`
  - `http://localhost:3000/auth/callback`
- **Providers → Google**: Enable Google OAuth and configure your Google Cloud OAuth Client ID and Secret (used exclusively by `/admin/login` for authorized administrators and representatives; students sign in at `/` with Student ID / Registration Number, NIC, and Date of Birth).

---

## 3. Production Deployment Checklist

1. **Apply Database Migrations**: Confirm all **28 migrations** (`001`–`030`, skipping `012` & `014`) have succeeded on your target Supabase project.
2. **Import Repository in Vercel**: Connect the GitHub repository (**Framework Preset**: Next.js, Node.js `20.x` or `22.x` LTS).
3. **Configure Environment Variables**: Set all variables from Section 1 in Vercel Project Settings (`SUPABASE_SERVICE_ROLE_KEY` and `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` marked server-only/sensitive).
4. **Verify Health Endpoint**:
   - Request `GET https://your-domain.vercel.app/api/health`.
   - Expected `200 OK`: `{ "ok": true, "service": "batchsphere", "timestamp": "..." }`.
   - On DB connectivity failure, returns `503` without exposing raw database errors.
5. **One-Time Initial Super Admin Bootstrap**:
   - Visit `https://your-domain.vercel.app/admin/login` and sign in once via Google OAuth using the exact email configured in `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL`.
   - `/auth/callback` promotes the user to `batch_owner` (**Super Admin**), locks `system_bootstrap_state`, and logs `ADMIN_LOGIN` / `BOOTSTRAP_SUPER_ADMIN`.
   - Subsequent bootstrap attempts fail closed with `409 Conflict`.
6. **Import Student Roster**:
   - In `/admin/students`, open the **Import Wizard** to auto-map headers, preview dry-run changes, and import active student records (including `registration_number` / `student_id`, `nic_normalized`, and `date_of_birth`) so students can sign in at `/`.

---

## 4. Manual QA Testing Checklist

1. **Student 3-Field Login (`/`)**:
   - Verify `/` renders strictly 3 inputs (`Student ID / Registration Number`, `NIC Number`, `Date of Birth`) with no password, OTP, or Google button.
   - Confirm active verified student signs in with normalized inputs (case-insensitive ID, hyphenated NIC, `YYYY-MM-DD` DOB), lands on `/portal`, and sets an `HttpOnly` `bs_student_session` cookie.
   - Confirm invalid NIC/DOB, unknown ID, and `suspended`/`graduated`/`withdrawn`/`pending_verification`/`rejected` accounts all show the same generic error without leaking account existence.
   - Confirm `/admin` redirects student-session users to `/admin/login`.
   - Confirm Sign Out revokes the session and returns to `/`.
2. **Admin Google OAuth & Super Admin RBAC (`/admin/login`, `/admin/representatives`)**:
   - Attempt Google login with an unauthorized/student-only Google account via `/admin/login`: verify it is signed out, redirected to `/admin/login?error=unauthorized_admin`, and recorded as `ADMIN_LOGIN_DENIED`.
   - Sign in as Super Admin (`batch_owner`): verify `Super Admin` label in sidebar/profile dropdown, create a custom role, assign/revoke permissions, and confirm non-Super-Admin reps cannot escalate roles or edit `is_system` roles.
3. **Flexible CSV/XLSX Import & Custom Fields (`/admin/students`)**:
   - Upload a spreadsheet with varied headers (`Reg No`, `NIC`, `DOB`, custom columns, and an ignored column).
   - Run **Dry-Run Preview** and verify new vs. existing vs. duplicate vs. error counts without database mutation.
   - Test import with `confirmOverwrite` unchecked (skips existing) and checked (updates existing without deleting missing students).
4. **Search & Privacy Separation**:
   - In `/admin/students`, search by name, registration number, district, custom field value, and NIC.
   - In `/portal/directory`, confirm NIC, Date of Birth, guardian info, and hidden custom fields (`is_visible_to_student = false`) are never exposed, and privacy toggles (`hidden`, `verified_only`, `show_email_in_directory`, `show_phone_in_directory`) apply.
5. **Dynamic Portal Content, Department Targeting & Theme Toggle**:
   - Set a portal module to `read_only`, `maintenance`, or `hidden` in `/admin/settings` and verify `/portal/*` and `/api/portal/actions` enforce it.
   - Publish department-targeted events/tasks/surveys and confirm cross-department visibility isolation and `"You're all caught up!"` empty states.
   - Toggle light/dark theme in the header and confirm circular View Transition reveal (and reduced-motion fallback).
6. **Audit Logs (`/admin/audit-logs`)**:
   - Verify PII (`nic`, `dob`, tokens) is `[REDACTED]` in stored payloads and non-Super-Admin reps do not see `security` / `rbac` / `auth_admin` events.
7. **Phase 2 Controls (Google-Only Admin Login, Admin Profile, Student Diff Update, Dept Rep Isolation, 7 Themes, Calendar & Feedback)**:
   - Visit `/admin/login` and `/login`: confirm only `"Continue with Google"` appears (no email/password fields).
   - Sign in as admin/rep and click **My Profile** and the **Notifications** bell in `AppShell`: confirm routing to `/admin/profile` and `/admin/notifications` (never `/portal/profile` or `/portal/notifications`), save display name, and confirm global success checkmark feedback.
   - Verify `"Switch to Student Portal"` is visible to Super Admin and hidden from reps lacking `portal.access`.
   - In `/admin/students`, edit a student leaving `z_score` blank and verify `PATCH` succeeds (`200`), preserves `null` (not `0`), and logs no PII in server errors.
   - In `/admin/representatives`, verify `batch_owner` rows display `"Protected"` with no revoke button, and assigning `department_representative` requires an active department.
   - Sign in as a `department_representative`: confirm auto-targeting to their assigned department, `403` on cross-department API payloads or global Departments/Academic Years mutations, and `409` delete protection on referenced departments/modules/academic years.
   - In `/admin/settings`, preview and save one of the 7 themes (`midnight-aurora`, `ocean-depth`, `emerald-night`, `royal-violet`, `arctic-light`, `graphite`, `sunset-glow`), verify `student_enabled_themes` clamps the Student Portal theme picker, and confirm Coordination Calendar `All-day` events + search/department filters persist via `/api/admin/events`.
   - Import a CSV with reordered headers, empty cells on existing students, and an ambiguous multi-student identifier conflict: verify empty cells preserve existing values and conflicts are blocked without overwriting either student.
8. **Sri Lankan Google Holidays (`/admin/calendar`)**:
   - After applying migration `030`, sign in as `batch_owner`, run **Sync holidays**, and verify imported/updated/unchanged/cancelled counts and the last-sync timestamp.
   - Verify multi-day and Poya holidays appear in month, week, day, and agenda views, the visibility toggle does not affect BatchSphere events, and holiday details identify Google Calendar as the source and are read-only.
   - Verify representatives and students cannot trigger synchronization (`403`) and do not receive the sync action.

---

## 5. Security Headers, Runtime Controls & Architecture Docs

- See [docs/SECURITY.md](SECURITY.md) for the complete 3-field student authentication threat model, defense-in-depth mitigations, and why BatchSphere uses server-side RLS, signed URLs, and minimized responses instead of unreliable client-side DevTools blocking.
- **HTTP Security Headers (`next.config.ts`)**:
  - `poweredByHeader: false`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()`
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Content-Security-Policy` (scoped to `'self'`, Supabase HTTPS/WSS origins, `lh3.googleusercontent.com`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`)
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains` (production only)
- **Middleware (`src/middleware.ts`)**:
  - Unauthenticated non-public `/api/*` requests receive `401` JSON instead of HTML login redirects.
  - Unauthenticated `/portal` redirects to `/?redirectTo=%2Fportal`; unauthenticated `/admin` redirects to `/admin/login?redirectTo=%2Fadmin`.
  - Mutating `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce same-origin / `Sec-Fetch-Site` checks (`403` JSON on cross-site attempts).
- **Rate Limiting (`src/lib/security/rate-limit.ts`)**:
  - Uses a bounded in-memory sliding-window limiter per serverless instance. In high-concurrency multi-region or multi-instance deployments on Vercel, consider backing rate limiting with an external store (e.g., Upstash Redis) if strict global limits are required across warm lambdas.

---

## 6. Dependency & Security Audit Notes

The findings below reflect `npm.cmd audit --json` against the current `package-lock.json` (kept untouched so `npm ci` stays reproducible until a coordinated dependency maintenance PR):

### Known Advisories (`npm audit`: 5 total — 1 Critical, 4 High)
1. **`next` (`15.1.12`)** — *Critical / High / Moderate*:
   - Includes advisories patched in later `15.5.x` releases (including `GHSA-f82v-jwr5-mffw`, `GHSA-p293-qw3h-jr36`, `GHSA-2464-fhr4-w9xw`, plus transitive `postcss` and `sharp` high advisories).
   - **Recommended action**: Upgrade `next` and `eslint-config-next` together to the latest `15.5.x` patch release (avoiding an unvalidated `16.x` major jump) in a dedicated PR with lockfile regeneration and full regression testing.
2. **`xlsx` (`0.18.5`)** — *High* (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution `<0.19.3`, `GHSA-5pgg-2g8v-p4x9` ReDoS `<0.20.2`; no patched version on npm registry):
   - **Current mitigation**: Dynamically imported (`import("xlsx")`) only inside the admin-only student import flow (`src/components/admin/csv-import-wizard.tsx` / `src/components/admin/students-manager.tsx`) with client-side file size/type guards and server-side Zod + CSV validation (`src/app/api/students/import/route.ts`).
   - **Recommended action**: If untrusted spreadsheet uploads expand, consider replacing `xlsx` with an actively maintained parser (e.g., `exceljs` or CSV-only server parsing).
3. **`zod` (`3.25.76`)** — *High* (`GHSA-mrhx-c7xc-m3w5` `<4.6.6`; fix requires semver-major `4.x`):
   - **Current mitigation**: Payload sizes and array/string `.max()` bounds are explicitly enforced across API routes and `src/lib/validations/schemas.ts`.
   - **Recommended action**: Plan a dedicated Zod v4 migration PR when ready to absorb breaking schema API changes.

### Unused Dependencies in `package.json`
Static scan across `src/` found **0 imports** for the following packages (retained in `package.json` to keep `package-lock.json` consistent offline; safe to remove in a dedicated lockfile-update PR):
- `recharts` (`^2.15.0`)
- `date-fns` (`^4.1.0`)
- `react-hook-form` (`^7.54.2`)
- `@hookform/resolvers` (`^3.9.1`)
- `@radix-ui/react-avatar` (`^1.1.2`)
- `@radix-ui/react-label` (`^2.1.1`)
- `@radix-ui/react-separator` (`^1.1.1`)
- `@radix-ui/react-switch` (`^1.1.2`)
