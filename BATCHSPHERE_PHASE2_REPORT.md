# BatchSphere Phase 2 Technical Contract and Integration Plan

**Status:** Initial repository inspection complete
**Branch:** `main`
**Working tree at inspection:** Clean
**Modified tracked files at inspection:** 0
**Untracked files at inspection:** 0
**Latest migration:** `029_security_remediation.sql`
**Implementation status:** Database contract approval pending; no Phase 2 implementation started

## 1. Repository Baseline

This repository is a Next.js 15 App Router and Supabase application. The working tree is clean on `main`, with no modified tracked files and no untracked source files. No branch was created and no existing work was changed.

Inspected baseline documents:

- `BATCHSPHERE_ARCHITECTURE_REPORT.md`
- `docs/SECURITY.md`
- `docs/DEPLOYMENT.md`
- `supabase/migrations/021_atomic_allocation_rpcs.sql`
- `supabase/migrations/026_student_auth_and_flexible_fields.sql`
- `supabase/migrations/028_academic_semesters_holidays_audit_snapshot.sql`
- `supabase/migrations/029_security_remediation.sql`

The migration set now continues through `029_security_remediation.sql`. Migration `029` restores the allocation-publish exception and department scope, hardens survey department and choice boundaries, and is covered by `tests/security-remediation.test.mjs`.

## 2. Existing Academic and Import Surfaces

The application already contains the following reusable surfaces:

- Academic semesters: `src/lib/academics/semesters.ts`
- GPA and traceability: `src/lib/academics/gpa.ts`
- Student CSV helpers: `src/lib/import/csv-students.ts`
- Result CSV helpers: `src/lib/import/csv-results.ts`
- Academic API: `src/app/api/admin/academics/route.ts`
- Allocation API: `src/app/api/academics/allocate/route.ts`
- Student import preview: `src/app/api/students/import/preview/route.ts`
- Student import execution: `src/app/api/students/import/route.ts`
- Results API: `src/app/api/admin/results/route.ts`
- GPA settings: `src/lib/settings.ts`
- GPA policy types: `src/types/database.ts`
- Supabase generated types: `src/types/supabase.ts`

These surfaces must be extended in place. Phase 2 must not introduce duplicate academic models, duplicate GPA engines, or a second import pipeline.

## 3. Shared Phase 2 Technical Contract

### 3.1 Academic Years

- An academic year is an institutional time-bound container identified by stable UUID.
- `academic_years.name`, `start_date`, `end_date`, and `is_current` remain the public identity fields.
- Exactly one row may represent the current academic year.
- Changing the current year must be transactional and audited.
- Historical academic years remain readable and must not be deleted while dependent semesters, modules, allocations, or results exist.

### 3.2 Semesters

- Semesters belong to exactly one academic year.
- The existing `(academic_year_id, semester_number)` uniqueness contract remains valid.
- Semester numbers are integers from 1 through 12; standard Semester 1 through Semester 8 helpers remain backward-compatible.
- Semester status values are `planned`, `active`, `completed`, and `archived`.
- Semester dates must be inside or at least logically associated with the owning academic year.
- One active semester per academic-year context is the default invariant unless a future approved migration explicitly defines overlapping semesters.

### 3.3 Curricula and Module Applicability

- A module belongs to zero or one department and may be marked as common or department-specific.
- Existing fields remain authoritative: `is_common`, `is_core`, `module_type`, `counts_toward_gpa`, `academic_year_id`, `semester_id`, `semester_number`, `department_id`, and `is_archived`.
- Common modules must be applicable across departments and must not require a department-specific assignment.
- Department modules must be scoped to the owning department.
- Curriculum applicability must be represented as module metadata and/or a separate curriculum applicability table; it must not be inferred only from UI text or import aliases.
- Module code uniqueness must be curriculum-aware. The existing global `UNIQUE (code)` constraint is incompatible with department/curriculum reuse and must be replaced through an explicitly approved database migration.
- Any proposed replacement unique key must include module code plus the relevant curriculum/academic-year/applicability scope.
- Semester 1 and 2 may default to common foundation scope; Semester 3 and later default to department curriculum scope.

### 3.4 Student Department Assignments

- `students.department_id` is the student's current department assignment.
- Assignment changes must preserve the protected-column trigger and department representative boundaries.
- Department representatives may assign or modify only their assigned department.
- Global administrators may manage assignments.
- Student department assignment must remain fail-closed for unassigned department representatives.
- Import updates must never move department-representative-owned students to another department.
- Allocation publication must remain the only narrow exception for atomic department assignment updates and must continue to set `batchsphere.allocation_publish = 'true'` only inside the approved publishing transaction.

### 3.5 Result Records and Repeat Attempts

- A result belongs to one student, module, semester, and attempt.
- `attempt_number` starts at 1 and is monotonically positive.
- The existing `(student_id, module_id, semester_id)` uniqueness constraint must be replaced or supplemented so repeats in the same semester are representable.
- The intended uniqueness key is `(student_id, module_id, semester_id, attempt_number)`, subject to database review and existing data backfill.
- A single repeat attempt per key must be enforced.
- Allowed result statuses remain `graded`, `incomplete`, `withdrawn`, `absent`, and `exempt`.
- GPA eligibility must use both status and module metadata: `counts_toward_gpa`, `module_type`, and repeat policy.
- A result must not be marked published without passing validation and authorization.

### 3.6 Import Batch Lifecycle

- Student import batches already support `status` values `completed`, `rolled_back`, and `failed`, plus row counts and rollback metadata.
- Student import rollback must preserve the non-destructive rule: no existing student deletion and no deletion of missing roster records.
- Result import batches must gain an equivalent lifecycle contract:
  - status
  - rollback metadata
  - created-at and completed-at timestamps
  - imported, updated, skipped, error, and rolled-back row counts
  - stable batch ID
  - errors without PII leakage
- Import rollback must operate on the exact inserted/updated row snapshots for that batch.
- Batch creation and result mutation must be ordered to prevent orphaned success or ambiguous failure records.
- Department representatives must remain restricted to their assigned department for preview and execution.

### 3.7 GPA Configuration and Traceability

- GPA policy remains stored in `system_settings.gpa_policy`.
- Existing settings remain authoritative:
  - `decimal_places`
  - `include_failed_in_gpa`
  - `repeat_grade_policy`
  - `auto_publish_results`
  - `exclude_incomplete_from_gpa`
  - `exclude_withdrawn_from_gpa`
  - `include_absent_as_zero`
- `calculateGPA()` and `calculateSemesterAndCumulativeGPA()` must remain the shared engines.
- Each traceable GPA row must expose included/excluded status, exclusion reason, repeat supersession, semester context, and policy inputs.
- Grade conversion and GPA policy must use the same configured grading scale and policy snapshot for a calculation.
- Allocation and portal/admin views must not silently use different repeat, failed-result, or decimal-place policies.

### 3.8 Authorization and RLS Boundaries

- Admin and student authentication boundaries remain unchanged.
- Mutating APIs require both permission checks and matching RLS constraints.
- Student-session requests must continue to use application-level student scoping and must not expose cross-student or cross-department records.
- Department-scoped roles fail closed when no assigned department exists.
- Super Admin is never weakened.
- No student delete operation may be introduced.
- Student import and result import require the existing `students.import_export` or `results.manage` permissions respectively.
- Academic mutations require `academics.manage`; department representatives remain blocked from global departments and academic-year mutations.
- Allocation publishing requires `department_selection.manage` and is limited to the assigned department for department representatives.
- Audit metadata must be redacted and historical role/department snapshots must remain stable.

## 4. Database Approval Gate

Implementation of each agent is gated on database approval.

The database migration contract must first approve:

1. Replacement of global module code uniqueness.
2. Replacement of result `(student_id, module_id, semester_id)` uniqueness.
3. Result batch lifecycle and rollback columns.
4. Any curriculum applicability table or constraints.
5. Preservation of allocation publish, protected student columns, department RLS, and role seeds.

Database work is owned by one migration, not delegated as incompatible ad hoc schema changes by application engineers.

## 5. Agent File Ownership

### 5.1 Database Architect

Primary ownership:

- `supabase/migrations/030_phase2_academic_contract.sql` (approved migration name/number only after migration inventory confirmation)
- `src/types/supabase.ts`
- `src/types/database.ts`
- Database-only additions to `tests/phase2-upgrade.test.mjs` and `tests/security-remediation.test.mjs`

No application implementation agent may edit database contract fields before this owner approves and records the migration contract.

### 5.2 Student CSV Import Engineer

Primary ownership:

- `src/lib/import/csv-students.ts`
- `src/app/api/students/import/preview/route.ts`
- `src/app/api/students/import/route.ts`
- `src/components/admin/csv-import-wizard.tsx`
- Student-import portions of `src/app/admin/students/page.tsx`

This owner must preserve `empty cells never overwrite` behavior, `confirmOverwrite` semantics, and non-destructive rollback. Shared academic or GPA files remain read-only.

### 5.3 Results CSV Import Engineer

Primary ownership:

- `src/lib/import/csv-results.ts`
- `src/app/api/admin/results/route.ts`
- `src/components/admin/results-manager.tsx`
- Result-import portions of `src/lib/validations/schemas.ts`

This owner must implement repeat-aware upsert behavior only after the database repeat key is approved. Existing GPA and student import files remain read-only.

### 5.4 GPA Engine Engineer

Primary ownership:

- `src/lib/academics/gpa.ts`
- `src/lib/settings.ts`
- GPA policy portions of `src/lib/validations/schemas.ts`
- Existing GPA call sites may be edited only for contract adaptation:
  - `src/app/portal/academics/page.tsx`
  - `src/app/portal/page.tsx`
  - `src/app/admin/students/[id]/page.tsx`
  - `src/app/api/academics/allocate/route.ts`

No database migration or import implementation work is owned by this agent.

### 5.5 QA and Security Auditor

Primary ownership:

- `tests/`
- Audit-only additions to Phase 2 documentation
- Cross-file integration verification

This owner may add focused tests but must not fix implementation defects directly. Defects are returned to the owning implementation agent.

## 6. Integration Sequence

1. Database Architect approves migration contract and adds a migration.
2. Database Architect updates generated and handwritten TypeScript types.
3. Student Import Engineer adapts student imports to the approved department and batch contracts.
4. Results Import Engineer adapts repeat-attempt records and result batch lifecycle.
5. GPA Engine Engineer adapts policy and traceability call sites.
6. QA and Security Auditor verifies migration compatibility, permissions, RLS, department isolation, import rollback, repeat uniqueness, and GPA traceability.
7. Lead Architect reviews all diffs and resolves integration conflicts without reverting existing work.

## 7. Verification Scope

After implementation:

- Run `npm test`
- Run `npm run typecheck`
- Run the smallest relevant build or full `npm run build` if code changes reach render/build surfaces
- Review `git diff --stat`, `git diff --name-status`, and untracked files
- Verify migrations remain ordered and compatible; do not apply to production
- Verify no student deletion paths are introduced
- Verify no RLS, RBAC, or department-isolation controls are weakened

## 8. Known Contract Risks

- `001_initial_schema.sql` globally unique module codes and globally unique result semester keys must not be assumed compatible with Phase 2 repeat/curriculum behavior.
- `028_academic_semesters_holidays_audit_snapshot.sql` created repeat fields but did not replace the result uniqueness constraint.
- `028` created result batch metadata but not the student-batch-equivalent lifecycle fields.
- GPA policy has newer flags not represented in every older call site; centralized traceable calculation must be preserved.
- Migration `029` has already remediated allocation publishing and department allocation guard scope; the next migration must not overwrite or omit that trigger.
