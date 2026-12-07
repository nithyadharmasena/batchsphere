# BatchSphere

**One Batch. One Community. One Platform.**

BatchSphere is a production-ready, single-batch student coordination platform built from scratch with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, **shadcn/ui**, **Zod**, and **Supabase (PostgreSQL, Auth, RLS, Storage)**.

---

## Architecture Highlights

- **Single-Batch Native**: Zero multi-tenant SaaS bloat — one shared database, one batch community, one Admin Console (`/admin`), and one Student Portal (`/portal`).
- **Dual Auth & Strict Privilege Separation**:
  - **Student Portal Sign-In (`/`)**: Frictionless 3-field verification (`Student ID / Registration Number`, `NIC Number`, and `Date of Birth`) backed by server-only `public.student_sessions`, `HttpOnly` `bs_student_session` cookies, brute-force rate limiting, and generic `401` enumeration protection.
  - **Admin Console Sign-In (`/admin/login`)**: Restricted **Google OAuth** exclusively for authorized administrators, coordinators, and batch representatives (`ADMIN_LOGIN_DENIED` auto-signout for unauthorized accounts).
- **Super Admin & Dynamic 8-Tier RBAC + Row Level Security**:
  - Roles: `batch_owner` (**Super Admin**), `main_representative`, `assistant_representative`, `academic_representative`, `department_representative`, `event_coordinator`, `finance_representative`, `student`, plus Super Admin-managed custom roles.
  - Enforced both server-side (`requirePermission()` / `hasPermission()`) and at the PostgreSQL row level (`public.has_permission()`).
- **Flexible CSV/XLSX Import & Custom Student Fields**:
  - 4-step import wizard with smart header auto-detection, custom field definitions (`student_custom_field_definitions`), reusable column mappings (`student_import_mappings`), zero-write dry-run preview, explicit overwrite confirmation, and transactional rollback on failure.
- **Intelligent Multi-Field Search & Privacy Controls**:
  - Admin search across `pg_trgm`-indexed `search_text`, custom fields, and `nic_normalized`; privacy-filtered student portal directory honoring `privacy_policy` and `is_visible_to_student` while stripping NIC, DOB, and guardian data.
- **Dynamic Portal Modules & Department Targeting**:
  - Per-module visibility (`visible`, `read_only`, `maintenance`, `hidden`), department-targeted announcements/events/tasks/surveys/documents, anonymous survey isolation, and Midnight Aurora UI with circular View Transitions theme reveal and `prefers-reduced-motion` support.
- **Comprehensive Audit Logging & PII Redaction**:
  - Deep recursive PII/secret redaction (`nic`, `dob`, tokens, cookies, passwords) and Super Admin vs. Representative log scoping.

---

## Setup & Deployment Guide

For full production deployment details, security headers, manual QA checklist, and dependency audit notes, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [docs/SECURITY.md](docs/SECURITY.md).

### 1. Create a New Supabase Project
1. Create a new project in [Supabase](https://supabase.com/dashboard).
2. Run all **24 SQL migrations** in `supabase/migrations/` in numeric order (`001_initial_schema.sql` → `026_student_auth_and_flexible_fields.sql`; `012` and `014` are intentionally unused) via the Supabase SQL Editor or `supabase db push`.
3. Enable **Google OAuth** under **Authentication → Providers → Google** and add `https://your-domain.vercel.app/auth/callback` (and `http://localhost:3000/auth/callback` for local dev) as authorized redirect URLs. Set your Supabase **Site URL** to match `NEXT_PUBLIC_SITE_URL`.

### 2. Local Development
```bash
cp .env.example .env.local
# Fill in:
# - NEXT_PUBLIC_SITE_URL (e.g. http://localhost:3000)
# - NEXT_PUBLIC_SUPABASE_URL
# - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or legacy NEXT_PUBLIC_SUPABASE_ANON_KEY)
# - SUPABASE_SERVICE_ROLE_KEY (server-only)
# - BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL (server-only, e.g. your trusted Gmail address)
npm install
npm run lint
npm run typecheck
npm run test
npm run dev
```

> On Windows PowerShell, invoke `npm.cmd` (for example `npm.cmd run test`) if script execution policy blocks `npm`.

### 3. Deploy to Vercel & Initial Super Admin Setup
1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new) (Framework Preset: **Next.js**).
3. Configure these environment variables in Vercel Project Settings:
   - `NEXT_PUBLIC_SITE_URL` (your canonical `https://...` Vercel/custom domain)
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY` (Server-only; never prefix with `NEXT_PUBLIC_`)
   - `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` (Server-only; set to the exact verified Gmail address of the first `batch_owner` / **Super Admin**)
4. Deploy and verify `GET /api/health` returns `{ "ok": true }`.
5. Visit `/admin/login` and sign in once with Google using the exact `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` account. The `/auth/callback` route (or an authenticated `POST /api/auth/bootstrap-admin` call) will atomically assign `batch_owner` (**Super Admin**), lock `system_bootstrap_state`, and record an audit log entry.
6. After initialization, the one-time bootstrap is permanently disabled and subsequent attempts return `409 Conflict`.
7. Import active students via **Admin → Students → Import Wizard** so students can log in at `/` using their Student ID / Registration Number, NIC Number, and Date of Birth.
