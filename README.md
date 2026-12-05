# BatchSphere

**One Batch. One Community. One Platform.**

BatchSphere is a production-ready, single-batch student coordination platform built from scratch with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, **shadcn/ui**, **Zod**, **React Hook Form**, and **Supabase (PostgreSQL, Auth, RLS, Storage)**.

---

## Architecture Highlights

- **Single-Batch Native**: Zero multi-tenant SaaS bloat — one shared database, one batch community, one Admin Panel (`/admin`), and one Student Portal (`/portal`).
- **8-Tier RBAC + Row Level Security**:
  - Roles: `batch_owner`, `main_representative`, `assistant_representative`, `academic_representative`, `department_representative`, `event_coordinator`, `finance_representative`, and `student`.
  - Enforced both server-side (`requirePermission()`) and at the PostgreSQL row level (`public.has_permission()`).
- **18 Integrated Modules**:
  - Dashboard, Student Directory (with CSV/Excel bulk import, duplicate detection, and export), Student Verification, Student Profiles, Academic Management, GPA & Results (configurable grading scales), Department Selection (GPA-ranked simulation + approval workflow + non-auto-publish), Announcements, Surveys & Polls, Events & Meetings, Tasks & Assignments, Documents & Resources, Notifications, Student Requests, Representative Management, Analytics & Reports, Settings, and Audit Logs.
- **Global Search (`Ctrl+K` / `Cmd+K`)**:
  - Debounced, keyboard-navigable command palette backed by PostgreSQL `pg_trgm` GIN indexes and an RLS-respecting `global_search()` RPC function.

---

## Setup & Deployment Guide

### 1. Create a New Supabase Project
1. Create a new project in [Supabase](https://supabase.com/dashboard).
2. Run the 6 SQL migrations in `supabase/migrations/` in order (`001_initial_schema.sql` → `006_bootstrap_security_hardening.sql`) via the Supabase SQL Editor or `supabase db push`.
3. Enable **Google OAuth** under **Authentication → Providers → Google** and add `https://your-domain.vercel.app/auth/callback` (and `http://localhost:3000/auth/callback` for local dev) as authorized redirect URLs.

### 2. Local Development
```bash
cp .env.example .env.local
# Fill in:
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

### 3. Deploy to Vercel & Initial Super Admin Setup
1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new).
3. Configure these environment variables in Vercel Project Settings:
   - `NEXT_PUBLIC_APP_URL`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY` (Server-only; never prefix with `NEXT_PUBLIC_`)
   - `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` (Server-only; set to the exact verified Gmail address of the first `batch_owner`)
4. Deploy and verify `/api/health` returns `{ "ok": true }`.
5. Sign in once with Google using the exact `BATCHSPHERE_INITIAL_SUPER_ADMIN_EMAIL` account. The `/auth/callback` route (or an authenticated `POST /api/auth/bootstrap-admin` call) will atomically assign `batch_owner`, lock `system_bootstrap_state`, and record an audit log entry.
6. After initialization, the one-time bootstrap is permanently disabled and subsequent attempts return `409 Conflict`.
