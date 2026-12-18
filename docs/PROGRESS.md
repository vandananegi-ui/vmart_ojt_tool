# Project Progress

## Stage 1.7B.13 — Automatic Employee Access, Role Recognition, Reviewer Routing & Organizational Dashboards

**Status:** Implemented and verified (`115/115` backend tests passing, `8/8` frontend tests passing, `eslint .` passing, `vite build` passing, `impeccable detect --json --changed` returning `[]`).

**What was built:**
- **Authoritative Read-Only ClickHouse Directory Sync & Auto-Assignment (`backend/src/services/employeeDirectorySyncService.js`, `backend/src/routes/authRoutes.js`, `backend/src/models/AppUser.js`, `backend/src/models/AuditLog.js`):**
  - Syncs employee status (`ACTIVE`, `ON NOTICE PERIOD`, `INACTIVE`, `EXITED`), designation, store, region, and zone from ClickHouse `vmart_employee.employee_master` on login, password setup, `/api/auth/me`, and `/api/auth/access` (credentials are always verified first; employee code is never a standalone credential).
  - Auto-provisions backend-enforced roles and scopes for **Associate**, **Floor Manager** (completes own OJT; never granted store review access), **Store Manager / ASM** (auto-scoped to store and provisioned as store reviewer), and **Regional Manager** (auto-scoped to region).
  - Keeps **Zonal Trainer** and **Admin / Super Admin** gated on explicit Super Admin authorization (`grantSource: 'explicit-admin'`), preventing silent scope expansion on ClickHouse zone transfers.
  - Revokes obsolete/departed access and invalidates active sessions when employees become `INACTIVE` or `EXITED`, while keeping all historical assignments, submissions, scores, and audit logs intact.
  - Automatically creates eligible initial 7-day OJT cycles for Associate and Floor Manager employees on first login without creating duplicates or bypassing 3-month refresher rules.
- **Same-Store Multi-Reviewer Routing & Pending Reviewer Exceptions (`backend/src/models/ConversionOjtAssignment.js`, `backend/src/services/conversionReviewService.js`, `backend/src/routes/conversionChecklistRoutes.js`, `backend/src/routes/adminRoutes.js`):**
  - Supports multiple active Store Managers / ASMs per store (`eligibleReviewerEmployeeKeys`) without duplicate employee grants, while blocking cross-store, cross-region, and self-reviews.
  - Preserves submissions with `reviewerConfigurationPending: true` and an audit event (`reviewer_routing_unresolved`) when a store has no eligible reviewer, never auto-approving.
  - Added Admin exception endpoints (`GET /api/admin/reviewer-exceptions`, `POST /api/admin/reviewer-exceptions/reconcile`) and automatic store exception reconciliation when a Store Manager / ASM is provisioned or synced.
  - Fixed `enrichDirectoryEmployees` (`status`, `+passwordHash`, `checklistSnapshot`, `dueAt`), ClickHouse scope verification in `POST /api/admin/role-assignments`, and `POST /api/admin/directory/stores/:storeCode/reviewers` multi-reviewer provisioning.
- **Backend-Enforced Cascading Dashboards & Reports (`backend/src/app.js`, `backend/src/routes/conversionChecklistRoutes.js`, `frontend/src/roleConfig.js`, `frontend/src/App.jsx`, `frontend/src/services/api.js`, `frontend/src/components/ConversionKpiPanel.jsx`, `frontend/src/components/ConversionResultsReport.jsx`, `frontend/src/components/ScopedDashboard.jsx`, `frontend/src/components/AdminDashboard.jsx`, `frontend/src/components/ClickHouseDirectoryPanel.jsx`):**
  - Added `GET /api/conversion/dashboard/filters` and enhanced `GET /api/conversion/dashboard/kpis`, `GET /api/conversion/checklists/reports/scoped`, and `GET /api/conversion/checklists/reports/organisation` with backend-enforced cascading `Zone -> Region -> Store` scope enforcement.
  - Added scoped workspaces and reports for Regional Managers, Zonal Trainers, and L&D Admins, Admin pending-reviewer exception visibility & reconciliation controls, and setup URL formatting from `setupToken` in `ClickHouseDirectoryPanel.jsx`.
  - Verified with new integration tests in `backend/test/stage17b13DirectorySync.test.js`, updated `backend/test/auth.test.js`, and expanded `frontend/test/navigation.test.js`.

## Stage 1.7B.12 — Conversion OJT Professional Dashboard & Business KPI Upgrade

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**What was built:**
- `backend/src/routes/conversionChecklistRoutes.js`: Added `GET /api/conversion/dashboard/kpis` with backend-enforced role/geographic scope (`store`, `region`, `zone`, `organisation`), computing live MongoDB KPIs: total assigned, completion %, pass/fail rate (80% threshold), average score %, pending approvals, overdue & due-in-3-days counts, designation breakdown, store-wise breakdown, and recent assignments.
- `frontend/src/services/api.js` & `frontend/src/components/ConversionKpiPanel.jsx`: Added interactive KPI cards, designation/status filters with **Reset Filters**, Associate vs Floor Manager comparison table, Store Performance table, and recent assignments drill-down.
- `frontend/src/components/ReviewerDashboard.jsx` & `frontend/src/components/AdminDashboard.jsx`: Integrated `ConversionKpiPanel` with direct **Open Approvals** drill-down for Store Manager/ASM.

## Stage 1.7B.11 — Conversion OJT User-Friendly UI/UX & Employee Communication Enhancement

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**What was improved:**
- `frontend/src/utils/statusLabels.js`: Added standardized employee-friendly status labels (`Not Started`, `In Progress`, `Submitted for Review`, `Returned for Correction`, `Approved`, `Passed`, `Failed`) and plain-language next-action guidance.
- `frontend/src/components/ConversionApprovals.jsx`: Simplified empty-state message (`No assessments are waiting for your review right now.`) and standardized reviewer action buttons (`Approve Assessment`, `Return for Correction`).
- Preserved all approved checklist observations, scoring (`Always=2, Sometimes=1, Never=0`), 80% pass threshold, 7-day due date, 3-month refresher rule, and single-level L1 Store Manager/ASM review workflow.

## Stage 1.7B.10 — Store Manager/ASM Assessment Answer Correction & Final Scoring

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**What was implemented:**
- `backend/src/models/ConversionOjtSubmission.js`: Added `originalRating`, `correctedByEmployeeKey`, and `correctedAt` to `conversionOjtResponseSnapshotSchema` so employee-submitted answers are preserved alongside Store Manager/ASM corrections.
- `backend/src/routes/conversionChecklistRoutes.js`: Updated `POST /api/conversion/reviews/:assignmentId/decision` to accept and validate `correctedResponses`, preserve `originalRating`, record reviewer identity/timestamp and `AuditLog` correction metadata, and compute final score/percentage/Pass-Fail from finalized answers.
- `frontend/src/components/ConversionApprovals.jsx`: Added **Final Answer (Store Manager / ASM)** selector (`Always (2)`, `Sometimes (1)`, `Never (0)`) per observation alongside the employee's original answer.

## Stage 1.7B.9 — Existing Employee Store Mapping Audit & Safe Correction

**Status:** Completed and verified (`112/112` backend tests passing).

**Audit & Correction (`vmart_digital_ojt`):**
- Backed up `app_users` and `role_assignments` for `59631` and `67151` to `C:\Users\90000669\AppData\Local\Temp\opencode\vmart_digital_ojt_backup_1.7B.9.json` (`3,002` bytes).
- Verified ClickHouse `employee_master` directory data for both `59631` (Store Manager / ASM) and `67151` (Associate): `STORE_CODE: "101265"` (`AGRA-SIKANDRA`), `REGION: "UP7"`, `ZONE: "North"`, `EMPLOYMENT_STATUS: "Active"`.
- Updated `app_users` for `59631` and `67151` from `homeStoreKey: null` to `homeStoreKey: "101265"`, `regionKey: "UP7"`, `zoneKey: "North"`.
- Updated `59631`'s active `store-manager` `RoleAssignment` scope from `{ type: "store", id: "UNASSIGNED" }` to `{ type: "store", id: "101265" }`.
- Preserved `67151`'s existing `conversion_ojt_assignments` (`_id: 6b23ca7921dfbccd58f5c608`, `status: "in_progress"`) and all historical snapshots.

## Stage 1.7B.8 — Database-Driven Conversion OJT Configuration & Assessment Administration

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**Database-Driven vs Code-Driven Audit:**
- **Database-Driven (MongoDB `vmart_digital_ojt`):**
  - `ConversionChecklistTemplate`: Associate (`conversion-associate-v1`, 17 observations) and Floor Manager (`conversion-floor-manager-v1`, 26 observations), evaluation scale (`Always=2, Sometimes=1, Never=0`), `passThresholdPercentage` (`80%`), `version`, `status` (`draft`/`published`/`retired`).
  - `ConversionOjtRuleTemplate`: `initialDueDays` (`7`), `refresherIntervalMonths` (`3`), `designation`, `isActive`.
  - `ConversionOjtAssignment`: Immutable `checklistSnapshot` per assignment so publishing new versions affects future assignments only.
- **Intentionally Code-Driven (Security & Workflow Integrity):**
  - RBAC permissions, CSRF/session security, L1 Store Manager/ASM single-level approval hierarchy, and ClickHouse read-only employee directory lookup.

**What was added:**
- `backend/src/routes/ojtAdminRoutes.js`: Added `GET /api/admin/ojt/templates/audit` for template audit history.
- `frontend/src/services/api.js` & `frontend/src/components/ChecklistMaster.jsx`: Added observation reordering (`Up` / `Down`) in draft editor and **Template Audit History** table in the **Assessment Templates** tab.

## Stage 1.7B.7 — Conversion OJT Template Audit & Admin Assessment Management

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**What was audited & fixed in `vmart_digital_ojt`:**
- Backed up `conversion_checklist_templates` and `conversion_ojt_rule_templates` to `C:\Users\90000669\AppData\Local\Temp\opencode\vmart_digital_ojt_backup_1.7B.7.json` (`18,262` bytes).
- Verified `conversion-associate-v1` (`_id: 6b1a950e8acd0aeddf176aa7`, `17` observations) and `conversion-floor-manager-v1` (`_id: 6b1a950e8acd0aeddf176aa8`, `26` observations) and standardized both titles to `'Conversion OJT'` with `scoredObservationCountConfirmed: true` while preserving all `9` existing `conversion_ojt_assignments`.
- Added backend template management APIs (`POST /api/admin/ojt/templates`, `PUT /api/admin/ojt/templates/:id`, `POST /api/admin/ojt/templates/:id/publish`, `POST /api/admin/ojt/templates/:id/status`) protected by `training.content.manage` and audit-logged.
- Updated **Assessment Templates** tab (`frontend/src/components/ChecklistMaster.jsx`, `frontend/src/roleConfig.js`, `frontend/src/services/api.js`) with template list, preview, draft creation/editing, CSV/JSON upload with validation & preview, publish, and activate/deactivate.

## Stage 1.7B.6 — Standardize Application Naming to “Conversion OJT”

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `npm run check` passing, `vite build` passing).

**What was changed:**
- `backend/src/data/conversionChecklistTemplates.js`: Standardized both Associate and Floor Manager template `title` fields from `'On the Job Checklist-Floor Staff-GUEST Model'` and `'DILO Evaluation Checklist (for the evaluator)'` to `'Conversion OJT'`.
- `backend/src/routes/ojtAdminRoutes.js`: Updated assignment notification message to `'Your Conversion OJT is ready. Check your workspace for the assignment and due date.'`.

## Stage 1.7B.5 — Fix Store Manager/ASM Account Creation and Role-Based Interface

**Status:** Implemented and verified (`112/112` backend tests passing, `7/7` frontend tests passing, `vite build` passing).

**Root cause & fix:**
- `backend/src/routes/adminRoutes.js`: `employeeAccessMapping` only mapped `associate` and `floor manager`, and `ensureEmployeeRoleDefinition` required personal checklist permissions (`conversion.assignment.read.self`, `conversion.assignment.submit.self`) that `store-manager` does not hold. Added `store manager`, `store manager / asm`, `store manager/asm`, `asm`, and `assistant store manager` mappings to `store-manager`, and updated `ensureEmployeeRoleDefinition` to validate `store-manager` against `conversion.review.store`. Also restricted store reviewer provisioning (`/directory/stores/:storeCode/reviewers`) to `store-manager` only.
- `frontend/src/components/UserManagement.jsx` & `frontend/src/components/ClickHouseDirectoryPanel.jsx`: Added `Store Manager / ASM` / `Store Manager` / `ASM` designation options and removed `floor-manager` from the Store Reviewer Provisioning selector.

## Stage 1.7B.3 — Live Browser Acceptance and Pilot Readiness

**Status:** Readiness audit completed (no main-DB or ClickHouse writes performed). **No-Go for controlled store testing** until the main database (`vmart_digital_ojt`) is initialized with the Associate (17-item) and Floor Manager (26-item) templates and rules, `scoredObservationCountConfirmed` is verified/confirmed, and live browser acceptance is completed.

**Key findings:**
- **Startup & Auth (`backend/.env.example`, `frontend/.env.local`)**: Backend runs on `http://127.0.0.1:3000` (`npm run dev`), frontend runs on `http://127.0.0.1:5173/` (`npm run dev`, `VITE_AUTH_MODE=standalone`).
- **Scoring & Configuration Audit (`vmart_digital_ojt`)**: Read-only inspection found `conversionchecklisttemplates: []` and `conversionojtruletemplates: []` in `vmart_digital_ojt` (main DB has not been seeded/initialized yet).
- **Deployment & Scheduled Work**: `backend/scripts/processOjtScheduledWork.js` has an npm script (`process:ojt-scheduled-work`) but no active recurring cron/scheduler configured in the repository.

## Business Requirement Correction — Conversion OJT Approval Hierarchy

**Status:** Implemented and verified against isolated MongoDB test database (`npm test`: 112/112 backend tests passing, 7/7 frontend tests passing, `npm run check` passing, `vite build` passing). Supersedes Stage 1.7B.2.

**What was changed:**
- **Reviewer provisioning (`backend/src/dev/roleCatalog.js`)**: Removed `conversion.review.store` and `scope.read.store` from `floor-manager` (now self-scoped only). Only `store-manager` (Store Manager / ASM) holds `conversion.review.store`.
- **Review-chain resolution (`backend/src/services/conversionReviewService.js`)**: Both `associate` and `floor_manager` designations now resolve to a single `L1` step assigned to the store's active `store-manager`. No `L2` step is provisioned or required. Missing or ambiguous `store-manager` mappings block submission safely.
- **Frontend queues & navigation (`frontend/src/roleConfig.js`, `frontend/src/components/OjtApprovals.jsx`, `frontend/src/components/ReviewerDashboard.jsx`, `frontend/src/components/ConversionApprovals.jsx`, `frontend/src/components/ClickHouseDirectoryPanel.jsx`, `frontend/src/components/AdminDashboard.jsx`)**: Removed Floor Manager reviewer navigation; updated Store Manager/ASM OJT Approvals and Reviewer Dashboard to show both `Associate OJT` (`associate-observations`, L1 approval) and `Floor Manager OJT` (`floor-manager-reviews`, L1 approval) queues; updated directory provisioning copy.
- **Isolated acceptance tests (`backend/test/auth.test.js`, `frontend/test/navigation.test.js`)**: Updated and verified Associate → Store Manager/ASM (L1), Floor Manager → Store Manager/ASM (L1), Floor Manager blocked (403), wrong-store/inactive/missing/self-approval rejection, return/resubmission, audit history, and 80% Pass/Fail threshold.

## Stage 1.7B.1 — Super Admin Store Reviewer Provisioning

**Status:** Implemented and verified with backend syntax checks, ClickHouse/directory unit tests, frontend tests, and Vite production build. Isolated MongoDB/ClickHouse end-to-end reviewer-provisioning acceptance remains.

**What was implemented:**
- **Backend Store Reviewer Provisioning APIs (`backend/src/routes/adminRoutes.js`)**:
  - `GET /api/admin/directory/stores/:storeCode/reviewers` — lists active store-scoped `floor-manager` and `store-manager` assignments for the store.
  - `POST /api/admin/directory/stores/:storeCode/reviewers` — validates active `AppUser`, ClickHouse store membership (`STORE_CODE === storeCode`), employment eligibility, matching designation (`Floor Manager` or `Store Manager` / `ASM`), and no conflicting active reviewer for that role at that store; sets `AppUser.homeStoreKey`, creates store-scoped `RoleAssignment`, and writes `store_reviewer_provisioned` audit log.
- **Super Admin UI (`frontend/src/components/ClickHouseDirectoryPanel.jsx`, `frontend/src/services/api.js`)**:
  - Added Store Reviewer Provisioning panel when a store is selected in the Zone → Region → Store filter.

## Stage 1.7A — ClickHouse Employee Directory and Super Admin Organisation Filters

**Status:** Implemented and verified against real read-only ClickHouse (`connected`, 7 zones) and isolated MongoDB test database (`vmart_digital_ojt_stage17a_test`), plus mocked ClickHouse unit tests, frontend build/tests, and backend syntax checks. Browser acceptance remains.

**Acceptance & hardening findings:**
- Verified that the earlier `409` (`rule_unavailable`) in the isolated test DB was caused by `initializeOjtConfiguration()` not having been run in that test DB; once initialized, `ojtAssignmentService.js` maps `Associate` → `associate` (`Associate Conversion OJT`, `On the Job Checklist-Floor Staff-GUEST Model`, 17 observations) and `Floor Manager` → `floor_manager` (`DILO Evaluation Checklist (for the evaluator)`, 26 observations) with `cycleId: 'initial'` and a 7-calendar-day `dueAt`. Both titles match the approved workbook templates in `backend/src/data/conversionChecklistTemplates.js`.
- Updated `ClickHouseDirectoryPanel.jsx` to disable/hide OJT assignment when `accountStatus.passwordSetupPending` is true, displaying `Setup pending` so Super Admin sees why assignment is unavailable before account activation.

**What was implemented:**
- **Backend ClickHouse Directory Service (`backend/src/services/clickHouseEmployeeDirectoryService.js`)**:
  - Read-only parameterized queries against `vmart_employee.employee_master` for distinct zones, regions by zone, stores by zone/region, and paginated/searchable employee directory listings.
  - Preserves existing single-employee lookup and eligibility evaluation in `clickHouseEmployeeLookupService.js`.
- **Protected Super Admin Directory APIs (`backend/src/routes/adminRoutes.js`)**:
  - `GET /api/admin/directory/zones`
  - `GET /api/admin/directory/regions`
  - `GET /api/admin/directory/stores`
  - `GET /api/admin/directory/employees` (enriched with MongoDB `AppUser` account status and `ConversionOjtAssignment` status)
  - `GET /api/admin/directory/employees/:employeeCode`
  - All endpoints require authentication and `platform.role_assignment.manage`.
- **Super Admin Employee Management UI (`frontend/src/components/ClickHouseDirectoryPanel.jsx`, `frontend/src/components/UserManagement.jsx`, `frontend/src/services/api.js`)**:
  - Added cascading **Zone → Region → Store** filters, designation and employment-status filters, employee code/name search, clear filters, and paginated results.
  - Supports creating an application account (via existing `POST /api/admin/users` + one-time setup link) for eligible, supported designations without auto-assigning OJT.
  - Supports assigning Conversion OJT (via existing `POST /api/admin/ojt/assignments`) for active accounts without auto-creating accounts.

## Stage 1.6C Task 3 — Store Manager navigation alignment (synthetic acceptance)

**Status:** Navigation corrected and the Stage 1.6C workflow independently
re-verified with automated HTTP tests against the isolated
`vmart_digital_ojt_auth_test` database. Synthetic acceptance only; real-store
rollout remains blocked (see below).

**Final role navigation:**

| Role | Navigation |
| --- | --- |
| Associate | Dashboard, My Conversion OJT, History, Notifications |
| Floor Manager | Dashboard, My Conversion OJT, History, Notifications, Associate Observations (L1 Associate review, separate from the personal checklist) |
| Store Manager / ASM | Dashboard, OJT Approvals, Reports. No My Conversion OJT and no personal checklist. |

**Store Manager corrections:**

- The separate **Final Approvals** and **Floor Manager Reviews** entries were
  replaced by one **OJT Approvals** entry. **Store OJT Results** was renamed
  to **Reports** for this role.
- The OJT Approvals page contains two clearly separated tabs:
  1. **Associate OJT — L2 approval**
  2. **Floor Manager OJT — L1 approval**
  The tabs reuse the existing `ConversionApprovals` component and its queue
  API; no reviewer authorization was changed.
- A Store Manager dashboard was added so the new Dashboard entry is not
  empty. It shows the pending count for both approval queues and states that
  the role has no personal Conversion OJT checklist.
- The Store Manager role still lacks `conversion.assignment.read.self`, so
  My Conversion OJT, History, and Notifications remain unavailable. The
  backend role definition and permissions were not changed.

**Independent verification of Stage 1.6C behavior:**

| Check | Evidence | Result |
| --- | --- | --- |
| L1 approval advances to the correct L2 reviewer | After the Floor Manager approves, `currentReviewerEmployeeKey` becomes `TEST-STORE-MANAGER-NORTH-A`; the L2 queue contains the submission with the L1 decision | Pass |
| L2 cannot act before L1 | L2 queue is empty before L1; direct L2 approval returns `404`; the level remains `L1` | Pass |
| L1 and L2 returns require feedback | Blank return at L1 returns `400`; blank return at L2 returns `400`; commented returns succeed at both levels | Pass |
| Employee sees the final result after approval and re-login | Fresh sign-in shows `completed`, `Pass`, `100%`, and both review decisions | Pass |
| Cross-employee access rejected | Unassigned Floor Manager gets an empty queue and `404`; L2 queue excludes unassigned submissions | Pass |
| Self-approval rejected | Employee with an injected chain step and reviewer permission receives `403`; `self_approval_denied` is audited | Pass |
| Return and resubmission | L2 return records both decisions, notifies the employee, clears the reviewer, and allows a new L1 attempt | Pass |

**Validation commands and results:**

- Backend: `npm test` in `backend/` with
  `TEST_MONGODB_URI` pointed at the isolated database — **108/108 pass**
  (authentication/workflow suite **81/81**).
- Frontend: `npm test` in `frontend/` — **7/7 pass**, including the new
  Store Manager navigation contract.
- Frontend build: `npm run build` — pass.
- Backend check: `npm run check` — pass.
- Targeted ESLint on changed frontend files — pass. Full frontend ESLint
  still reports one pre-existing error in `ChecklistMaster.jsx`, which was
  not modified.
- `git diff --check` — no whitespace errors (Git CRLF conversion warnings
  only).

No browser acceptance was performed for this task. No main-database records,
real employee accounts, assignments, roles, reviewer mappings, templates, or
scoring flags were changed; only the isolated synthetic test database was
written to.

**Remaining real-store blockers:** real employees still have no
`homeStoreKey` mapping and no real store-scoped Floor Manager / Store Manager
role assignments, so reviewer resolution returns no chain and real
submissions stay blocked with `503`. The main-database Associate template
also still has `scoredObservationCountConfirmed=false`, which independently
blocks final approval. Neither was changed.

## Stage 1 Task 1.6B — Reviewer workspace (synthetic acceptance)

**Status:** Implemented and verified with automated HTTP integration tests
against the isolated `vmart_digital_ojt_auth_test` database. This is
synthetic acceptance only. The real-store reviewer workflow remains
blocked by missing real reviewer/store data (see Limitations).

**Workspace changes:**

- Floor Manager navigation exposes **Associate Observations** (the L1
  Associate queue). Store Manager / ASM originally received **Final
  Approvals** and **Floor Manager Reviews**; this was superseded by Stage
  1.6C Task 3, which merged both into one **OJT Approvals** entry with two
  tabs. The generic **Pending Approvals** tab and the read-only **Associate
  Observation** results tab were removed. One `ConversionApprovals`
  component serves all queues through a `queue` prop, so no duplicate
  reviewer component was added.
- `GET /api/conversion/checklists/reviews/mine?queue=...` filters by the
  authenticated reviewer recorded in the submission's review chain and the
  current review level. It no longer requires a store-scoped grant to list
  the queue.
- `POST /api/conversion/checklists/reviews/:assignmentId` authorizes against
  the review-chain snapshot recorded with the attempt: the acting employee
  must be the pending reviewer at the current level and hold
  `conversion.review.store`. Store scope alone is no longer sufficient, and
  self-review is rejected and audited.
- The L2 queue item now includes the chain progress (L1 reviewer, decision,
  comment, timestamp), so the final approver sees the L1 outcome before
  acting. Per-observation remarks remain visible.
- Reviewer resolution now reads `AppUser.homeStoreKey` plus active
  store-scoped `RoleAssignment` records and active `RoleDefinition`
  permissions. A store must resolve to exactly one active reviewer per
  level; missing or ambiguous mappings return no chain, and submission stays
  blocked with `503`. The development fixture fallback is used only when
  development mock authentication is enabled; standalone/production
  authentication never uses fixture reviewer mapping.
- Review decisions write `review_approved` / `review_returned` audit events;
  the existing employee notifications for submission, return, approval,
  result, and refresher eligibility are preserved.

**Required behavior verified (automated HTTP tests):**

| Scenario | Evidence | Result |
| --- | --- | --- |
| Associate submits a 17-observation checklist | All 17 items accepted; L1 queue exposes all 17 observations | Pass |
| Assigned Floor Manager sees the submission | L1 queue returns exactly the assigned employee's submission | Pass |
| Unassigned Floor Manager is isolated | Empty queue and `404` on review attempt | Pass |
| L1 approval routes to the correct Store Manager L2 queue | Chain advances to `L2`; L2 queue contains the submission | Pass |
| L2 cannot approve before L1 | L2 queue empty; direct L2 approval returns `404`; level remains `L1` | Pass |
| Assigned Store Manager approves | Status becomes `completed`; review history contains L1 then L2 | Pass |
| Employee result | Final status, `Pass`, percentage, and both decisions visible after re-login | Pass |
| L1 return feedback and notification | Blank return `400`; commented return succeeds; `submission_returned` notification created; L2 queue stays empty | Pass |
| Self-approval rejected | Employee given a review role and a self-named chain step still gets `403`; `self_approval_denied` audit written | Pass |
| Chain resolution from real records | DB-backed chain resolved from store-scoped roles; ambiguous mapping returns no chain | Pass |
| Refresh / re-login state | Reviewer queues and employee result unchanged after a fresh sign-in | Pass |

**Validation:** Backend tests passed **107/107** in total; the
authentication/workflow suite passed **80/80**, including five new
reviewer-workspace tests. Frontend tests passed **7/7**, the Vite production
build passed, targeted ESLint on all changed files passed, backend
`npm run check` passed, and `git diff --check` reported no whitespace errors
(only Git CRLF conversion warnings). Full frontend ESLint still reports one
pre-existing error in `ChecklistMaster.jsx`, which was not modified. Tests ran only against the isolated
acceptance database. No main-database records, real employee accounts,
templates, scoring flags, reviewer mappings, or assignments were changed.

**Limitations and real-store blockers:**

- Real employee accounts have no `homeStoreKey` mapping, and no real
  store-scoped Floor Manager / Store Manager role assignments exist in the
  main database. Reviewer resolution therefore returns no chain and real
  employee submissions stay blocked with `503`. An approved
  employee-to-store mapping and an explicit store-scoped reviewer directory
  are required before real-store rollout. ClickHouse `L1_CODE` / `L2_CODE`
  values were not assumed to be employee codes.
- The main-database Associate template still has
  `scoredObservationCountConfirmed=false`, so final approval remains blocked
  independently even after reviewer mapping exists. This was not changed.
- No browser acceptance of the reviewer workspace was performed in this
  task; the UI was verified by frontend build, navigation tests, and lint.

## Stage 1 Task 1.6A — Employee workflow acceptance (Associate and Floor Manager)

**Status:** Verified for the synthetic employee-facing workflow against the
isolated database `vmart_digital_ojt_auth_test`, using the isolated backend
on `http://127.0.0.1:3301` and the Vite frontend on `http://127.0.0.1:5180`.
Manager L1/L2 review, approvals, and reviewer-side behavior are Stage 1.6B
and were not tested.

**Submission bug fix — verified.** A rule-created assignment no longer
fails because its embedded checklist snapshot has no `_id`. Draft saving,
submission, scoring input, attempt history, and the checklist response use
the assignment template reference and snapshot configuration. Both
synthetic employees (17-observation Associate and 26-observation Floor
Manager) persisted one submitted attempt with the assignment template ID,
the matching snapshot version, and the correct response count. A second
submit or draft edit returned `409` and did not create a duplicate attempt.

**Browser acceptance (Microsoft Edge 159 headless, CDP):**

- A fresh Associate cycle (`TEST-ASSOCIATE-STORE-B`) passed 9/9 checks:
  sign-in, 17-observation checklist, partial draft, draft restoration after
  logout/sign-in, full submission, read-only submitted state, attempt
  history with 17 ratings, and both in-app notifications.
- The existing Associate submission (`TEST-ASSOCIATE-001`) passed the
  dashboard, restored 17 responses, read-only checklist, history, and
  notification checks.
- The Floor Manager workflow (`TEST-FLOOR-MANAGER-001`) passed all checks:
  the 26-observation checklist, draft save and restore, submission,
  read-only state, history with 26 ratings, scoped notifications, and
  mark-as-read. Initial history/notification assertions failed only because
  the test harness expanded the history card before data settled and
  expected the wrong synthetic notification title; both were corrected and
  re-run as passing checks, not product defects.
- The no-assignment employee (`TEST-ASSOCIATE-EMPTY-001`) passed 5/5
  checks: dashboard/checklist/history/notification empty states, zero
  counts, no Super Admin navigation, and clean logout.

**API acceptance: 9/9 checks passed.** These covered standalone login for
all synthetic accounts, template/reference integrity of persisted attempts,
rejection of edits after submission, notification privacy and read-state
idempotency, CSRF enforcement on notification mutations, cross-employee
notification access returning `404`, empty-employee data isolation, denial
of Super Admin/reviewer/template/report APIs (`403`), and rejection of
invalid and expired sessions (`401`).

**Defect fixed:** `frontend/src/components/EmployeeHistory.jsx` rendered the
pagination controls inside each attempt section and inside the collapsed
history card. Pagination now renders once, after the assignment list, so it
is visible even for an assignment without attempts and is not duplicated.
A static placement regression test (`frontend/test/employeeHistory.test.js`)
now guards that contract. Single-page history was re-verified in the
browser; a multi-page dataset was not created (the API pages at 25
assignments per page).

**Isolation and data handling:** All acceptance data changes were confined
to `vmart_digital_ojt_auth_test`. Synthetic passwords were reset only for
the three original synthetic accounts in that database and the login
throttle record was cleared; no password values were written to project
files or reports. Two catalog-backed Associate fixtures (store A and store
B) were added to exercise the store-scoped reviewer mapping, and one
non-catalog fixture created during an early attempt was removed. The main
database `vmart_digital_ojt`, real Super Admin/AYUSH accounts, and real
employee data were not connected to or modified.

The backend test entry point now honors `TEST_MONGODB_URI` and refuses
non-loopback or `vmart_digital_ojt` targets. The full suite ran against the
separate `vmart_digital_ojt_auth_test_run` database, so the acceptance
database was not dropped. No collections were dropped, migrations or seeds
were not run against the main database, and production configuration was
not changed.

**Remaining limitation:** Submission reviewer routing is still resolved
from the approved mock identity catalog. A synthetic employee outside that
catalog received the intended `503` "reviewer mapping is not configured"
response. Production reviewer/store mapping remains an uncompleted
dependency for real-employee rollout and Stage 1.6B review testing.

**Validation:** Backend `npm run check` passed. Backend tests passed
**102/102** against `vmart_digital_ojt_auth_test_run`. Frontend tests passed
**6/6** (including the new history pagination placement guard); the
production build passed; targeted ESLint passed on all changed
employee-workflow files. Full frontend ESLint still reports **2
pre-existing errors** in `ChecklistMaster.jsx` and
`ConversionApprovals.jsx`, which are outside this task and were not
modified. `git diff --check` passed. The approved observation counts
(17/26), Always=2/Sometimes=1/Never=0 scale, 80% pass threshold, seven-day
due date, immutable snapshots, and the seeded
`scoredObservationCountConfirmed` flag state were left unchanged. The
isolated seed currently stores that flag as `true` on both templates; no
template or rule field was updated during acceptance work. Notifications
remain in-app only.

**Next stage:** Stage 1.6B — manager L1/L2 review and approval workflow.

## Stage 1 Task 1.5 — Rule-driven OJT assignments and employee workspace

**Status:** Implemented and automated-test verified. The missing
Associate and Floor Manager rule templates were initialized in the
approved local development database `vmart_digital_ojt` on 15 Dec 2026.
The existing-assignment migration, recurring job deployment and
authenticated browser acceptance remain outstanding.

- Added versioned MongoDB rule templates for the existing Associate and
  Floor Manager checklists. Rule-selected assignments snapshot checklist
  and scoring configuration so existing cycles are stable.
- Added initial/refresher cycles, duplicate-cycle prevention, seven
  calendar-day due dates, approved-Pass refresher eligibility after
  three calendar months, and month-end-safe date arithmetic.
- Added Super Admin APIs and UI for rule visibility/status, manual
  assignment creation, and paginated assignment monitoring. Checklist
  and due date are derived by the backend from saved designation and the
  active rule. Super Admin is not granted reviewer permissions.
- Added a self-scoped employee dashboard, paginated history and
  paginated in-app notifications. Due-soon notifications use a
  24-hour window; due-soon and overdue processing is idempotent and
  notifications are private to the assigned employee.
- Added a protected manual processing action and an operator command for
  due refreshers and notifications. No recurring scheduler has been
  configured.
- The standalone-MongoDB path does not use transactions or modify
  `conversion_ojt_submissions`. New rules and notifications use separate
  collections; assignments/templates gain cycle and configuration
  snapshots. Existing assignment documents are preserved by the migration
  except for a generated legacy cycle ID.

**Initialization result:** The guarded initializer reported the
Associate checklist (`conversion-associate-v1`) and Floor Manager
checklist (`conversion-floor-manager-v1`) as already existing, created
the two missing version-1 rules (`conversion-associate` and
`conversion-floor-manager`), and skipped no entries. Both rules are
active, map to their matching published checklist, use a seven-calendar-
day duration and a three-calendar-month refresher interval, and contain
Always=2, Sometimes=1, Never=0 with an 80% pass percentage.

The existing checklists were not updated or deleted: the initializer
took its existing-record path for both. Post-run verification confirmed
2 checklist records with 17 and 26 observations respectively, the
approved evaluation scale and threshold, and
`scoredObservationCountConfirmed=false` on both. This operation did not
change that flag or infer business approval.

Before and after initialization, the assignment count remained 4; all
4 records still lack cycle IDs. Employee notifications remained at 0.
Assignment index names and definitions were unchanged. Mongoose
automatic index creation was disabled for the initializer invocation;
the explicit checklist/rule index calls did not change the indexes
already present. No source code, employee account, assignment, or
notification was changed.

**Assignment-cycle migration — completed locally (2026-12-15):** After
the fresh preflight confirmed the exact development database
`vmart_digital_ojt` on a loopback host and matched the four-assignment
baseline, the guarded migration ran with its explicit confirmation and
database-name arguments. It backfilled all 4 assignments with stable
`legacy:<assignment-id>` cycle IDs. Post-migration verification confirmed
4 records, no missing IDs or duplicate employee/cycle pairs, and the
expected cycle ID for every original assignment.

The original assignment IDs, employee keys, statuses, checklist
references, all non-cycle assignment fields, embedded submission/review
history, scores, remarks and timestamps were unchanged. Both rule
templates and both checklist templates remain; notifications remain 0.
Application collection counts were unchanged. The `employeeKey_1`
unique index was removed only after the unique partial
`employeeKey_1_cycleId_1` index was verified with ordered keys
`employeeKey: 1, cycleId: 1` and partial filter
`{ cycleId: { $type: "string" } }`. No assignment rule-template
references were populated. The pre/post data comparison was held in
memory; no snapshot file was saved.

**Remaining limitations:** Real reviewer/store hierarchy is not mapped;
assignment correction/reissue policy is not implemented; store-scoped
reports and recurring job deployment are outstanding. Submission still
requires an authorized reviewer mapping. The old synthetic account still
needs the self-scoped role repair documented in Stage 1.4B before browser
login acceptance.

**Validation:** Backend `npm run check` passed; backend tests passed
**101/101**. The existing authentication/workflow tests use isolated
`vmart_digital_ojt_auth_test`; migration safeguard tests use in-memory
collection fakes and do not connect to MongoDB. After migration, backend
checks passed again and focused migration safeguard tests passed **9/9**;
`git diff --check` passed. Frontend tests passed
**5/5**; changed JavaScript/JSX files passed targeted ESLint; and the
frontend production build passed. The sign-in page rendered at
`http://127.0.0.1:5178/`, but no account was used and no authenticated
browser flow was tested.

## Stage 1 Task 1.4 — Super Admin administration interface (partial)

**Status:** A verified first slice is implemented; the full administration
scope is not complete. The operator reports that standalone login works,
but no Super Admin browser login was performed in this task.

### Initial audit findings

- Already present: role catalog and protected account search; audited
  role grants/revocations and L&D permission controls; audit-history API;
  personal checklist/draft/submission and the reviewer workflow; and
  organisation/store results APIs.
- The Super Admin page previously exposed only a role catalog and
  read-only application-user search/history. The dashboard for learners
  was not an administrative dashboard; generic navigation entries led to
  placeholder content.
- Not present at the time of the initial audit: employee create/edit/
  activation and secure onboarding; these are now implemented under
  Stage 1 Task 1.4A. Stage 1 Task 1.5 has since implemented rule-driven
  assignments, due dates, paginated assignment monitoring, and employee
  history/notifications. Still missing: authoritative store and
  reporting-manager data, production reviewer mapping, assignment
  correction/reissue policy, and recurring scheduled-job deployment.
- `AppUser` has an employee key (also the standalone login name), display
  name, designation, account status and authorization version. It has no
  store/manager fields. The one-time password-setup flow is now recorded
  in Stage 1 Task 1.4A. `ConversionOjtAssignment` now stores cycle/date/
  configuration snapshots. Older installations may still have the
  employee-only unique index and require the separately confirmed
  cycle-index migration before multiple cycles can be stored.

### Implemented and verified

- Added `GET /api/admin/dashboard`, protected by
  `platform.role_assignment.manage`. It aggregates real active account
  counts, assignment states, submitted L1/L2 counts, and the latest
  approved Pass/Fail outcomes. Associate/Floor Manager designation
  filtering is validated server-side.
- The UI labels account counts separately from employees. Employee totals
  remain unavailable without an authoritative directory; Stage 1.5 now
  computes overdue status from stored assignment due dates.
- Added protected `GET /api/admin/users/:employeeKey/role-assignments`
  with a safe projection. Connected the UI to the existing CSRF-protected
  self-scope role grant/revoke and L&D permission APIs; Super Admin
  protections remain in force. Account search returns display name,
  designation and a linked-identity boolean, never identity links.
- Added a paginated Audit History page using existing audit records.
  Added organisation-report filters and CSV download for the existing
  completed/approved result records; CSV values are quoted and
  spreadsheet-formula prefixes are neutralized.
- Super Admin navigation contains working Dashboard, Reports, Employee
  Management, Audit History and OJT Configuration & Assignments pages.
  Generic placeholder entries were removed. The OJT page does not grant
  reviewer authority; real reviewer mapping remains incomplete.
- The original Stage 1.4 console slice added no permission, dependency or
  collection. Employee onboarding adds optional AppUser setup-token
  hash/expiry fields and a sparse unique index; existing records need no
  backfill. Stage 1.5's separate rule/notification collections and
  assignment snapshots are described above. Existing standalone
  MongoDB atomic role-write behavior is unchanged.

### Validation

- Backend `npm run check`: passed.
- Backend `npm test`: **78 passed, 0 failed** using the isolated
  `vmart_digital_ojt_auth_test` standalone test database.
- Frontend `npm test`: **4 passed, 0 failed**.
- ESLint for all changed frontend files: passed.
- Frontend production build: passed.
- Full frontend `npm run lint` still fails on existing effect-pattern
  errors in unchanged `ChecklistMaster.jsx`, `ConversionApprovals.jsx`,
  `ConversionDashboard.jsx`, and `MyConversionOjt.jsx`, plus two
  warnings in `MyConversionOjt.jsx`.
- No browser Super Admin login was performed for the original Stage 1.4
  console slice. Stage 1.4B later inspected the application database
  read-only to diagnose employee role access; no application records
  were modified. Automated tests use isolated fixtures.

### Remaining critical work and dependencies

- First operator action: repair the older incomplete synthetic account
  with its matching self-scoped role, then verify employee login,
  session restoration and role-filtered navigation in a browser.
- Next recommended implementation: after that verification, continue
  with authoritative reviewer mapping once V-Mart supplies the approved
  employee/store/manager source and mapping rules. Stage 1.5 has
  implemented manual assignments, due dates and assignment monitoring.
- Before enabling local OJT cycles, explicitly approve and run
  configuration initialization and (for existing assignments) the
  cycle-index migration against the exact backed-up database. Configure
  recurring processing only in the approved deployment environment.
- Implement correction/reissue history after a business policy is
  approved, then add store-scoped reporting after authoritative mappings
  exist. Super Admin visibility must not grant approval authority.
- V-Mart IT/security must approve the administrator identity and the
  private channel used to share one-time setup links; provide approved
  employee/store/manager data and assignment reissue policy; and approve
  production Super Admin provisioning, backup/recovery, hosting, HTTPS
  and deployment controls. The current rule templates use a seven-day
  initial due date and three-month refresher interval.
- PeopleStrong protocol, trusted identity claims/callback requirements,
  and production ClickHouse access remain external integration
  dependencies, but PeopleStrong is not a prerequisite for standalone
  employee account setup.

## Stage 1 Task 1.4A — Employee Management and secure onboarding

**Status:** Implemented and automated-test verified. Manual browser
acceptance and approved out-of-band link delivery remain operator tasks.

- Added searchable, paginated account listing with name/identifier search,
  designation and status filters, detail viewing, and account history.
- Added Super-Admin-protected account creation, display-name/designation
  editing, activation/deactivation and setup-link reissue.
- Added 32-byte random, one-use initial-password tokens; only SHA-256
  token hashes and 24-hour expiries are stored. Reissue replaces the old
  token. Successful setup atomically sets the existing scrypt password
  hash and removes token fields.
- Setup verification/password endpoints require the trusted frontend
  origin and use rate limits backed by the existing `login_attempts`
  collection. Password policy remains 12–1024 characters.
- Status changes increment the authorization version, attempt to revoke
  sessions, and are audited. Disabled accounts are rejected by login and
  session authentication. Self-deactivation and all active Super Admin
  accounts are protected.
- Account create, edit, setup-link issue, password setup and activation/
  deactivation events are audited without passwords or plaintext tokens.
- Stage 1.4B subsequently corrected the missing-role onboarding gap:
  supported Associate and Floor Manager accounts now receive their
  matching self-scoped workspace role during creation. No reviewer
  authority or organisational scope is added automatically.
- No separate username, authoritative employee directory, store,
  reporting manager, email/SMS delivery, PeopleStrong integration or
  password-reset workflow was invented.

**Data compatibility:** Two optional AppUser fields and a sparse unique
token-hash index were added. Existing documents require no backfill; no
new collection or dependency was added. No application-database records
were modified. Tests used only the isolated
`vmart_digital_ojt_auth_test` standalone database.

**Validation:** Backend `npm run check` passed; backend tests passed
**84/84**; frontend tests passed **4/4**; changed-file ESLint passed; and
the frontend production build passed. No browser account-creation or
employee password-setup flow was performed, so business-user acceptance
remains outstanding.

**Manual verification required:** Sign in as the local Super Admin,
create a synthetic Associate or Floor Manager account, confirm its
matching self-scoped role is present, copy the one-time setup link, open
it in a private browser window, set a password, then verify login and
session restoration. Share setup links only through a V-Mart-approved
private channel; do not use real employee details until V-Mart approves
the source and procedure.

## Stage 1 Task 1.4B — Employee login access-denied correction

**Status:** Root cause verified; role assignment and scoped-authorization
fixes implemented and automated-test verified. The older incomplete
synthetic account was inspected read-only and requires a one-time
Super-Admin role grant; browser acceptance remains outstanding.

- Database evidence: the latest synthetic account was active, had a
  password hash, and had consumed its one-time setup token. Audit records
  showed password setup and standalone login succeeded, followed by
  `permission_missing` denials for `profile.read.self` on `/me` and
  `roles.read.self` on `/access`. No role assignment existed. The login
  popup was caused by missing permissions after successful authentication,
  not by an incorrect password or failed session creation.
- New Associate accounts receive the `associate` role at self scope;
  Floor Manager accounts receive `floor-manager` at self scope. These
  are the existing designation mappings. Unsupported designations are
  rejected rather than being assigned guessed authority.
- Store-bound permissions are filtered by assignment scope. A
  self-scoped Floor Manager cannot see or invoke reviewer functions;
  reviewer access still requires a separately authorized store scope.
  Active accounts cannot lose their last valid employee workspace role.
- A legacy account with valid credentials but missing workspace access
  now receives a safe, actionable message. Existing accounts were not
  automatically changed or backfilled.
- Existing incomplete account repair: as Super Admin, open Employee
  Management, select the account, grant the matching self-scoped role
  (Associate → `associate`; Floor Manager → `floor-manager`) with an
  audit reason, then retry using the existing password. Do not grant
  store/reviewer scope as part of this repair.
- Verification: backend checks passed; backend tests passed **86/86**
  against the isolated test database; frontend tests passed **5/5**;
  targeted ESLint passed; production build passed. The application
  database inspection was read-only. No Super Admin, mock account, role,
  or employee record was modified.

**Next:** First perform the one-time role repair and browser login check
for the older account. After acceptance, proceed to authoritative
reviewer/store mapping using approved V-Mart data. Stage 1.5 has
implemented manual assignment and due-date support; its guarded
configuration initialization and cycle-index migration remain operator
actions, not yet performed.

## Completed — Stage 1 Task 1.3F: Frontend development server restore

**Status:** The frontend development server is running on the configured
port and serving the application successfully. Login was not attempted.

- The previous Vite process was PID 20328 in the frontend project,
  serving port 5173. It had started before the current `.env.local`.
  Only that verified frontend process was stopped; the backend and
  unrelated processes were left running.
- Started the existing frontend script as
  `npm run dev -- --port 5178` from `D:\vmart_ojt_tool\frontend`.
  Vite PID 25940 served `http://127.0.0.1:5178/` with HTTP 200.
- `frontend/.env.local` has `VITE_AUTH_MODE=standalone`;
  `VITE_API_BASE_URL` is unset, so the development API default remains
  `http://127.0.0.1:3000`.
- Backend PID 11372 remained listening on port 3000. The credential-free
  login preflight returned HTTP 204 with
  `Access-Control-Allow-Origin: http://127.0.0.1:5178`.
- No login credentials were submitted. No source files, environment
  settings or database records were changed; mock authentication remains
  enabled.

**Handoff note:** At this task's completion, standalone login had not
been attempted. The operator later reported that login works. It was not
independently re-tested during Task 1.4; keep mock authentication enabled
until the operator confirms the account/session behavior.

## Completed — Stage 1 Task 1.3E: Local standalone login CORS

**Status:** The backend CORS origin mismatch was traced to an old backend
process using its earlier startup configuration. After it exited, the
current backend accepted the configured frontend origin. The frontend
availability issue from that check was resolved in Task 1.3F above.

- `backend/.env` had `FRONTEND_ORIGIN=http://127.0.0.1:5178`,
  `STANDALONE_AUTH_ENABLED=true`, and `MOCK_AUTH_ENABLED=true`.
- The prior backend listener started before the `.env` update and
  returned HTTP 403 for the 5178 preflight; the current listener returns
  HTTP 204 with the matching `Access-Control-Allow-Origin`.
- No login credentials were submitted and mock authentication was not
  disabled. The operator reports that the separate local account was
  created; this task did not inspect the database or verify login.

## Completed — Stage 1 Task 1.3B: Local Super Admin transition mechanism

**Status:** Implemented and verified. This is a local-only transition
mechanism, not production provisioning.

### Implemented

- Added `backend/scripts/createLocalSuperAdmin.js` and the
  `npm run transition:local-super-admin` command. It requires the exact
  opt-in flag and refuses non-development, non-local, non-standalone,
  wrong-database, test-database, conflicting-bootstrap and unknown
  Super-Admin states.
- It recognizes only the existing active development-mock Super Admin,
  creates a separate username-backed standalone account and role grant,
  stores canonical role history/audit and a one-time transition marker,
  and preserves the mock account, assignment, old history/audit records
  and sessions.
- It prompts twice for a hidden password and uses the existing scrypt
  hasher. The password is not accepted as a command argument or printed.
  The new local username is not evidence of V-Mart employee identity.
- The transition is resumable after interruption but is not
  cross-document atomic on standalone MongoDB. Conflicting partial state
  is reported; do not manually delete marker/user/role records.

### Verification

- `backend/npm run check`: passed.
- `backend/npm test`: **76 passed, 0 failed**.
- MongoDB integration tests ran against the isolated standalone test
  database `vmart_digital_ojt_auth_test`; the suite drops that test
  database during cleanup. Tests cover local target/host and production
  checks, test DB rejection, existing mock recognition and preservation,
  duplicate and unknown-admin rejection, scrypt verification,
  grant/history/audit and marker creation, standalone login, and
  interrupted completion/retry.
- At the end of Task 1.3B, the operator command had **not yet been run**.
  No application-database records, `.env` files, source application
  behavior, mock-auth setting or existing sessions were changed during
  that task. No frontend build was needed because no frontend files
  changed.

### Manual steps pending at the Task 1.3B handoff (historical)

1. Before execution, create and verify a restorable backup of
   `vmart_digital_ojt` using the approved local/IT MongoDB procedure.
2. The operator must manually configure local `NODE_ENV=development`,
   `STANDALONE_AUTH_ENABLED=true`, and `MONGODB_URI` for the local
   `vmart_digital_ojt` database. For the development frontend login
   screen, use `VITE_AUTH_MODE=standalone`. Keep mock authentication
   enabled until the new account is verified. This task did not edit any
   `.env` file.
3. From PowerShell:

       Set-Location 'D:\vmart_ojt_tool\backend'
       npm run transition:local-super-admin -- --confirm-local-super-admin-transition

   Select the username and display name at the prompts (the username is
   normalized to uppercase); enter and confirm the password only at the
   hidden terminal prompts (12 or more characters). Never share it in
   chat or put it in a command/file.
4. Sign in through the standalone login page, confirm the new profile
   and Super Admin access, and only then separately decide whether to
   disable mock authentication. The transition script itself leaves mock
   authentication and mock sessions unchanged.

If interrupted, rerun with the same username, display name and password
only when the script says it can resume. A completed marker refuses
reruns. Do not remove partial records manually. There is no automatic
rollback; any restore must use the pre-run backup through the approved
restore procedure and account for writes made since the backup.

**Recommended next implementation task:** Stage 1 Task 1.4 — Super Admin
employee account management, after the operator has created and verified
the local account.

**Remaining critical work, in order:** complete the approval-gated local
transition and verify login; implement Task 1.4 employee account
management; Task 1.5 employee onboarding/password setup; Task 1.6 real
manager/reviewer mapping; Task 1.7 manual OJT assignment; then complete
production configuration and business acceptance.

**External dependencies:** This local account does not authenticate
through PeopleStrong or verify employment in ClickHouse. Production use
still requires V-Mart IT/security approval and identity verification,
official PeopleStrong integration details, authoritative employee and
manager/hierarchy data, production Super Admin provisioning policy, and
approved MongoDB backup/recovery, hosting, DNS/HTTPS, proxy/cookie and
deployment configuration. PeopleStrong endpoints and data schemas must
come from V-Mart IT; none are assumed here.

## Completed — Stage 1 Task 1.3: Standalone-compatible role administration

**Status:** Implemented and automated-test verified against the isolated
standalone MongoDB test database. This supersedes older progress entries
below that said role-management writes require MongoDB transactions.

### Completed

- Role grants now insert the assignment, initial history and canonical
  audit event in one MongoDB document write. The existing unique partial
  index prevents duplicate active assignments.
- Role revocations use a conditional atomic update to change the active
  status and append canonical history/audit together. Concurrent
  attempts cannot both revoke the same assignment.
- There is no in-place role/scope edit API; administrators must revoke
  and then create a replacement grant.
- L&D permission changes use a version compare-and-set update that
  commits permissions, revision history and canonical audit events
  together.
- Existing `role_assignment_events` and `audit_logs` collections remain
  queryable projections. If a projection write fails, the canonical
  event remains in the source document, read APIs include it, and
  responses report projection status. Revocation and permission updates
  also report whether affected sessions were invalidated.
- The app still cannot grant a Super Admin and refuses every Super Admin
  revocation (a conservative rule, not a dynamic last-admin count).
  Bootstrap/recovery remains controlled outside the role APIs.
- Tests explicitly require standalone MongoDB and exercise role writes
  without opening MongoDB sessions.

### Verification and limitations

- `backend/npm test`: **70 passed, 0 failed**.
- `backend/npm run check`: passed.
- Tests covered successful grant/revoke and L&D permission changes,
  duplicate and concurrent requests, Super Admin protection, denied and
  failed writes, version-conflict handling, session-invalidation
  failures, role/audit history, and recovery when event projections
  cannot be written.
- No frontend files or production records were changed. No browser
  administration workflow was manually tested; the current admin UI is
  read-only for user/role administration.
- MongoDB guarantees atomicity only for each affected document. Event
  projections and session invalidation are subsequent writes, not a
  cross-document transaction. If a projection fails, embedded canonical
  history is retained and surfaced; if session invalidation fails, the
  response says so and current permissions still come from live role
  records.
- L&D permission history is capped at 500 revisions; another change is
  rejected until an archival process is designed.
- Non-self organisation scopes remain unavailable until authoritative
  scope verification is configured.

**Next:** Stage 1 Task 1.4 — Super Admin employee/account management,
followed by secure onboarding and manual OJT assignment.
**Blocked/external:** V-Mart must verify the initial administrator and
provide an approved secure account handover, authoritative employee and
organisation data, and production HTTPS/proxy/deployment configuration.
PeopleStrong and ClickHouse integration remain deferred.

## Completed — Stage 1 Task 1.2: Secure standalone authentication foundation

**Status:** Implemented and automated checks pass; production rollout is
not approved or ready. Browser refresh/login/logout should still be
manually checked against an IT-approved HTTPS deployment.

### Implemented

- Username/employee-code plus password login using Node's built-in
  `crypto.scrypt` password hashing; no plaintext credential storage or
  additional package dependency.
- Generic failure messages for unknown, inactive and incorrect
  credentials; repeated failures are throttled per normalized username.
- Opaque MongoDB-backed sessions with expiry, logout revocation,
  authorization-version validation, CSRF and trusted-Origin checks.
- `Secure`, `HttpOnly`, host-only `__Host-` cookies in production mode;
  development mock sessions remain separately configured and are not
  available in production.
- Authenticated profile/access endpoints and frontend session restoration,
  standalone login form and logout.
- One-time `npm run bootstrap:super-admin` operator command. It accepts
  `INITIAL_SUPER_ADMIN_USERNAME`, `INITIAL_SUPER_ADMIN_PASSWORD` and
  `INITIAL_SUPER_ADMIN_DISPLAY_NAME` only from process environment,
  creates the Super Admin role grant, and records completion in MongoDB.
  It exposes no public bootstrap route and will not run a second time
  after completion.

### Verification

- `backend/npm test`: **65 passed, 0 failed** (includes password hash,
  login failures, inactive account, lockout, session restore/logout,
  production cookie/mock restrictions and one-time bootstrap).
- `backend/npm run check`: passed.
- `frontend/npm run build`: passed.
- `frontend/npm run lint`: not clean; it reports 8 errors and 2 warnings
  in existing components outside the authentication changes. The
  authentication-related `App.jsx` lint findings were corrected; no
  unrelated components were changed.
- Browser verification against an isolated local test database:
  successful login, dashboard access, refresh-preserved session and
  logout all worked. Production HTTPS/proxy verification remains pending.

### Remaining limitations and next work

- The bootstrap command provisions the operator-supplied account but does
  not verify that person's V-Mart employment or identity. V-Mart must
  approve and securely deliver the initial account details out of band;
  never put them in Git or chat.
- Employee create/edit/activation, individual onboarding/password setup
  and recovery, manual OJT assignment, and real reviewer mapping remain
  unimplemented.
- Production deployment, TLS/proxy configuration, backup, monitoring and
  business acceptance remain open. PeopleStrong and ClickHouse are
  deferred.

**Historical status at Task 1.2:** The standalone role-administration
limitation was resolved in Task 1.3. Task 1.3A and Task 1.3B subsequently
planned and implemented the separate local Super Admin transition
mechanism; actual account creation remains a manual, approval-gated step.
**Blocked/external:** IT-approved HTTPS/proxy and production MongoDB
configuration, and V-Mart identity verification for any production
administrator.

## 14 December 2026 — Stage 1 Task 1.1 standalone Super Admin audit

Status: audit complete; no application source or database files changed.

### Standalone release findings

**Fully implemented**

- Standalone-MongoDB draft, submit and atomic-submission storage.
- 59 passing backend tests and a passing backend syntax check.
- Published Associate and Floor Manager templates.
- Server-side 80% Pass/Fail scoring.
- Attempt history, return/resubmission, review chains and reports.
- Development role catalog, role assignments, session cookies and CSRF
  middleware.
- Read-only Super Admin role catalog and existing application-user search.

**Development-only / not production-ready**

- Super Admin login: only local development mock provisioning exists.
- Individual employee login: only predefined synthetic identities exist.
- Reviewer mapping: predefined synthetic store-manager/floor-manager
  hierarchy only.
- Local Super Admin bootstrap: email-based mock bootstrap and no
  production password/identity process.
- Production frontend: mock login is intentionally unavailable.

**Missing for standalone real-world use**

- Employee record model for code, name, designation and store.
- Employee account creation/edit/activation/deactivation APIs.
- Password hash, password setup, secure login, lockout and reset process.
- Super Admin create/import employee UI.
- Manual single/bulk OJT assignment API and UI.
- Assignment dates, audit actor records and controlled cancel/reissue.
- Duplicate-assignment prevention specifically for active OJT.
- Production reviewer/manager mapping.
- A visible employee history view and assignment-management dashboard.
- Role-write support on standalone MongoDB: current role-management writes
  require MongoDB transactions and are therefore unusable on standalone
  MongoDB.

### Existing reusable models

- `AppUser` for application identity/account status.
- `RoleDefinition`, `RoleAssignment` and `RoleAssignmentEvent`.
- `ConversionChecklistTemplate`.
- `ConversionOjtAssignment` for one checklist assignment and embedded
  submission history.
- `ConversionOjtSubmission` for legacy compatibility.
- `AuthSession` and `AuditLog`.

The existing `AppUser` model has no password credential fields or real
employee profile fields. `ConversionOjtAssignment` has a unique
`employeeKey` index, so it can support one active assignment per employee
but does not yet represent admin assignment dates or a real assignment API.

### External/deferred status

- PeopleStrong SSO is deferred until after the standalone release.
- ClickHouse synchronization is deferred.
- Hosting, HTTPS and backup remain external infrastructure work.
- No design or implementation of PeopleStrong or ClickHouse was added.

### Recommended next implementation task

Implement standalone credential authentication and employee account
management before assignment UI: secure password storage, account
activation/deactivation, login, logout and the minimum employee profile
fields required for designation and store.

## 14 December 2026 — Stage 0 Task 0.12 backend test repair

Completed: all three failing review/scoring tests have been investigated
and corrected.

Root cause:

- The test template helper created scored checklist templates but omitted
  `scoredObservationCountConfirmed: true`.
- The model correctly defaults that field to `false`.
- The review route correctly refuses to calculate or complete approval
  for an unconfirmed template.
- Therefore the 3 final-review requests returned HTTP 409 for a genuine
  validation safeguard, while the test fixtures represented approved,
  fully scored checklists.

Corrections:

- Updated `createConversionTemplate()` in
  `backend/test/auth.test.js` to set
  `scoredObservationCountConfirmed: true` for its synthetic scored
  templates.
- Added a regression test that creates an unconfirmed template and verifies
  the final L2 approval remains blocked with HTTP 409 and no final status
  or assessment result is persisted.
- No application source, scoring formula, pass threshold, submission
  logic, review workflow or standalone-MongoDB behavior was changed.

Verification:

- `backend/npm test`: 59 passed, 0 failed, 59 total.
- `backend/npm run check`: passed.
- Scoring remains Always=2, Sometimes=1, Never=0.
- Pass remains 80% or above; Fail remains below 80%.
- Unconfirmed scored-observation templates remain blocked.

### Project status

- **Completed:** project audit, roadmap reconciliation, checklist
  workflows, standalone-MongoDB submission, review/resubmission,
  scoring implementation and backend test repair.
- **Current:** no implementation stage selected after Task 0.12.
- **Next:** implement standalone credential authentication and employee
  account management, followed by manual OJT assignment.
- **Deferred:** PeopleStrong SSO and ClickHouse synchronization.
- **Blocked separately:** production hosting, HTTPS, MongoDB/backup setup
  and real manager/reviewer mapping.

## 14 December 2026 — Stage 0 Task 0.11 roadmap reconciliation

The project audit and this progress document were reconciled with
`DEVELOPMENT_ROADMAP.md`.

### Verified implementation status

- Associate and Floor Manager published checklists are implemented from
  the approved workbook wording.
- Employee drafts are stored in MongoDB and can be resumed.
- Standalone-MongoDB submission uses one conditional
  `findOneAndUpdate`; no transaction or replica-set requirement is imposed
  on this submission path.
- Server-side submission validation, attempt history, template version,
  legacy attempt numbering, L1/L2 review routing and mandatory return
  remarks are implemented.
- Backend 80% Pass/Fail scoring is implemented and the result is hidden
  until the required review chain completes.
- Store and organisation report APIs and report UI components exist.
- ClickHouse employee lookup and eligibility rules exist, but live
  production employee verification is not complete.
- Development mock authentication, role/permission middleware, synthetic
  store scopes, audit history and role management are implemented.
- The frontend production build passes.
- The backend syntax check passes.
- The latest verified backend suite result is 59 passing and 0 failing
  tests, out of 59 tests.

### Three failing tests

The 3 failures occur in the final review/scoring cases. They are caused
by the test template helper omitting
`scoredObservationCountConfirmed: true`, not by a missing application
scoring rule.

The model requires this field and defaults it to `false`; the production
seed sets it to `true` for both published templates; and the review route
refuses final scoring for an unconfirmed template. The application guard
is therefore fail-safe and should remain unchanged. The recommended later
test correction is to set the field in the test helper and add a separate
test that verifies unconfirmed templates cannot be scored.

No test or source file was changed during this reconciliation.

### Production status

Development/mock implementation must not be represented as production
completion:

- PeopleStrong SSO is not implemented.
- Production ClickHouse employee/status/organisation authority is
  incomplete.
- Real reviewer hierarchy mapping is incomplete.
- Initial production Super Admin provisioning is incomplete.
- Production cookies, CORS, HTTPS, hosting, backup and monitoring remain
  incomplete.
- Real end-to-end browser and business acceptance testing has not been
  performed.

### Remaining critical tasks

1. Obtain approved PeopleStrong SSO details and trusted identity claims.
2. Obtain and validate the ClickHouse employee schema and status values.
3. Map real employee designation, store, manager and reviewer hierarchy.
4. Implement production identity and fail-closed employee verification.
5. Provision the initial Super Admin through an IT-controlled process.
6. Configure production MongoDB, hosting, HTTPS, CORS and secrets.
7. Correct the test fixture configuration and run a full passing suite.
8. Complete browser/E2E and business acceptance testing.
9. Confirm backups, monitoring and deployment rollback.

### External V-Mart IT / PeopleStrong dependencies

- PeopleStrong protocol, endpoints, issuer, audience, claims, callback
  URLs and test environment.
- Stable employee-code claim mapping from the verified identity.
- ClickHouse schema, read-only service account and network access.
- Authoritative status values and transfer/status semantics.
- Store, region, zone and reporting-manager mappings.
- Production hosting/domain/TLS and MongoDB access.
- Initial Super Admin identity and approval process.

### Recommended next implementation task

Obtain and document the official approved PeopleStrong SSO configuration
and employee identity claim mapping, together with ClickHouse schema/status
confirmation. Do not invent endpoints or infrastructure details.

## Backend foundation — 10 Dec 2026

- Added a minimal Express API under `backend/` using Node.js, Mongoose, and dotenv. No frontend files, integrations, workflows, or database schemas were changed or added.
- The API binds to `127.0.0.1` and starts listening only after MongoDB connects. `GET /api/health` reports API status and MongoDB connection status without exposing connection details.
- Added environment-based `MONGODB_URI` and `PORT` configuration, a local `.env.example`, and backend `.gitignore` rules for `.env`, dependencies, build output, and logs. A local ignored `backend/.env` was created for the requested test; its contents are not recorded here.
- Added startup failure handling and SIGINT/SIGTERM graceful shutdown handlers.
- Validation: `npm run check` passed. Local server started after MongoDB connected. `GET http://127.0.0.1:3000/api/health` returned HTTP 200 with `api: running` and `mongodb.connected: true`. `npm install` completed; npm reported zero vulnerabilities.
- Direct dependencies installed: Express 5.3.0, Mongoose 9.13.4, dotenv 18.0.10. Runtime/tool versions at setup: Node.js 26.13.1 and npm 11.20.0.

### Next

Authentication, ClickHouse, permissions, OJT workflows, and database schemas remained out of scope at this checkpoint.

## Authentication and authorisation design — 10 Dec 2026

- Inspected the existing backend foundation, React role shell, approved Conversion OJT requirements, and prior checkpoint before planning this stage.
- Created `docs/AUTHENTICATION_AUTHORIZATION_DESIGN.md` as a review-only design for PeopleStrong identity verification, fail-closed ClickHouse checks and daily sync, MongoDB-owned application access records, a development-only mock adapter, backend permission/scope enforcement, role matrix, and Super Admin safeguards.
- No application code, packages, database contents, workbook, or integrations were changed. No tests were run because this stage is design-only.

### Next

Obtain the listed PeopleStrong, ClickHouse, session/security, role-mapping, and governance details from V-Mart IT/business owners. Review and approve the design before implementation begins.

## Development authentication and backend authorisation — 10 Dec 2026

- Added Mongoose models for `app_users`, `role_definitions`, `role_assignments`, `role_assignment_events`, `auth_sessions`, and `audit_logs`. No OJT workflow collections were created.
- Added explicitly enabled, loopback-only synthetic mock authentication. It requires `NODE_ENV=development` and `MOCK_AUTH_ENABLED=true`; mock auth fails startup in production. Fixed test identities only are accepted. No Super Admin account is assigned.
- Added random opaque HttpOnly session cookies, session-token hashing, MongoDB-backed idle/absolute expiry, CSRF cookie/header and same-origin checks, logout, and a session invalidation helper. Protected endpoints resolve current role permissions and exact scope on the backend. Self-approval is denied by a development-only authorization simulation that does not create an OJT record.
- Added development-only endpoints for synthetic profile, role/permission view, scope authorization, and review authorization checks. Role grants, login/logout, expiry, and denials are auditable. The existing health endpoint remains active.
- Tests: `npm run check` passed. `npm test` passed: 10 tests, 0 failures. Coverage includes mock disabled by default, production refusal, unauthenticated/unknown identity denial, permitted roles, store/region/zone scope boundaries, CSRF, self-approval denial, logout, expiry, invalidation, and health. The test suite used and dropped the isolated `vmart_digital_ojt_auth_test` database; the configured development database was not used for synthetic logins.
- Live smoke check: the server started with explicit development mock mode and the configured MongoDB connection; `GET /api/health` returned HTTP 200 with MongoDB connected. No mock login was performed against the configured development database.
- No packages were added. The frontend, Conversion OJT requirements, and workbook were not changed.

### Remaining dependencies and next

Production sign-in remains unavailable. V-Mart IT must provide the approved PeopleStrong protocol/claims/configuration and ClickHouse schema, connectivity, employee status semantics, and sync policy listed in the design document. Mock mode remains disabled unless explicitly enabled locally. Do not proceed to frontend integration or production identity/directory integration in this stage.

## Frontend development authentication integration � 10 Dec 2026

- Replaced the client-side role switcher and fabricated frontend user records with a development-only login selector containing only the nine predefined synthetic identity keys and labels implemented by the backend. The shell displays the backend profile and assigned role labels; visible placeholder navigation is filtered by permissions returned from `/api/dev/protected/access`.
- Added a central cookie-based API client for `POST /api/auth/mock`, `GET /api/dev/protected/me`, `GET /api/dev/protected/access`, and `POST /api/auth/logout`. Session restoration uses the protected profile/access routes; session IDs are never read or stored by frontend code. Logout supplies the CSRF cookie value as `X-CSRF-Token`.
- Added exact-origin credentialed CORS for `http://127.0.0.1:5173` only when development mock auth is enabled, retaining loopback and CSRF checks. Vite is pinned to that host and port. Production builds do not render or call mock login and show that production identity is unavailable.
- No package, database model, OJT workflow, PeopleStrong integration, or ClickHouse integration was added. The responsive V-Mart shell remains in use.
- Validation: frontend production build passed; backend tests passed with 12 tests and 0 failures. Coverage includes all nine synthetic identity role mappings, exact Vite-origin CORS, untrusted-origin rejection, CSRF, scope boundaries, expiry, and logout. No browser UI automation was run.
- Final Stage 7 validation after expiry handling: `frontend/npm run build` passed; `backend/npm test` passed with 12 tests and 0 failures. Coverage includes all nine supported identity-to-role mappings, exact Vite-origin credentialed CORS, untrusted-origin rejection, CSRF, scope boundaries, expiry and logout. No browser UI automation was run.

## Stage 8 Task 1: Read-only Audit History API

- Added `GET /api/admin/audit-history`, using the existing `audit_logs` collection and requiring authenticated access plus the existing `platform.audit.read` permission. Authorization is checked by the backend permission middleware.
- Pagination defaults to page 1 and 25 records, caps page size at 100, rejects invalid values, and limits page numbers to 1,000. Results sort newest first.
- The response is built from an explicit allowlist of audit identifiers, actor/subject keys, event/outcome/reason, route, permission/role/scope metadata, and timestamp. Token, cookie, credential, and secret-like fields are excluded.
- Tests cover unauthenticated denial, authenticated denial without permission, authorized retrieval, pagination defaults/caps/validation, and sensitive-field exclusion. The test-only grant is applied to a synthetic actor in the isolated test database; no development or production data was seeded.
- Validation: `backend/npm run check` passed. `backend/npm test` passed: 15 tests, 0 failures. Updated a brittle configuration assertion to verify the mock-auth default independently of the local `.env` setting.

## Stage 8 Task 2: Super Admin and role-management backend

- Added protected admin APIs for the role catalog, existing application-user search, role-assignment history, role grant/revocation, and Super Admin control of the L&D Admin training-permission subset. Routes use the existing `platform.role_assignment.manage`, `platform.scope.manage`, and backend permission checks; no frontend changes were made.
- Role grants require an existing active application user and role, a nonempty reason, and a scope allowed by that role. Duplicate active grants return conflict. Revocation preserves assignment/event history and invalidates the target's sessions. Non-self organisational scopes fail closed until ClickHouse scope verification is configured.
- Enforced the approved one-Super-Admin policy: the application cannot grant a Super Admin role and refuses to revoke one. Initial production bootstrap and recovery remain an IT-controlled process. The catalog gives Super Admin the existing training-content/report permissions; Super Admin can change only L&D Admin's existing training permissions. L&D receives no platform permissions through this API.
- Added the permission-change audit event and a versioned development role-catalog migration. No new MongoDB collections or models were added. Existing application-user records contain no authoritative HR profile, so user search is limited to employee key, app status, and current app roles. ClickHouse hierarchy/verification, PeopleStrong authentication, settings and integration monitoring remain unavailable.
- Tests cover role catalog/search access, assignment/revocation and history/audit, duplicate/invalid/inactive targets, session invalidation, sole-admin protection, L&D permission boundaries, and scope fail-closed behavior. `backend/npm run check` passed. `backend/npm test` passed: 19 tests, 0 failures, against the isolated authentication test database. Frontend build was not run because no frontend files changed.
- Deployment note: production admin routes remain unavailable while production authentication is unconfigured. The current local MongoDB is standalone; before enabling real production role-management writes, V-Mart IT must provide a transaction-capable MongoDB topology or approve an equivalent atomic audit-and-access update design.
- Final validation after denial-audit coverage: `backend/npm run check` passed and `backend/npm test` passed (19/19). The suite uses the isolated authentication test database; no Super Admin identity or assignment was added to the development or production database.

## Stage 8 Task 2 security hardening — 10 Dec 2026

- Normalized requested role codes before security-sensitive checks and writes. All capitalization and whitespace variants of `super-admin` are rejected for grants; revocation checks normalize the stored role code as well. Tests cover `super-admin`, `Super-Admin`, `SUPER-ADMIN`, mixed-case and whitespace variants, and verify the existing sole-Super-Admin protection.
- Role grant, revoke, L&D permission changes, their history/audit writes, and affected-session invalidation now run only inside MongoDB transactions. A topology/transaction probe runs before mutation; unsupported transactions return a service-unavailable response with no partial role-management writes. Added a failure-path test for standalone MongoDB.
- L&D permission updates remove any persisted `platform.*` permissions; authorization also filters platform permissions from every non-Super-Admin role. Training-permission updates remain restricted to the existing approved training permission catalog.
- Administrator reasons reject common credential/token/connection-string formats; legacy role-history responses redact matching sensitive material. Added tests for sensitive reasons, history redaction, unauthenticated mutation requests, and insufficient-permission mutation requests.
- Production role management remains unavailable until real authentication and authoritative employee identity/status/scope verification are implemented. No PeopleStrong or ClickHouse schemas, endpoints, or claims were added. No Super Admin identity or production credentials were created.
- Validation: `npm run check` passed. `npm test` passed: 22 tests, 0 failures. The test suite used the isolated authentication test database. The local standalone MongoDB path exercised the fail-closed/no-mutation behavior; transaction-capable production topology has not been verified.
- Changed backend files: `src/routes/adminRoutes.js`, `src/security/adminTransactions.js`, `src/security/audit.js`, `src/security/sessionInvalidation.js`, `src/security/authorization.js`, `src/dev/roleCatalog.js`, `package.json`, and `test/auth.test.js`. No frontend files changed.

### Remaining production requirements

V-Mart IT must provide a transaction-capable MongoDB deployment or approve an equivalent atomicity design; configure the approved PeopleStrong identity and ClickHouse employee/status/organisation verification integrations; and define the controlled initial Super Admin provisioning, recovery, and approval process. Do not enable production role-management writes before these requirements are met and validated.

## Stage 8 Task 3, Task 1: Admin API CSRF protection — 10 Dec 2026

- Applied the existing `requireCsrf` middleware to role grant, role revocation, and L&D training-permission update routes. Middleware order remains authentication, CSRF validation, then backend permission authorization and route logic.
- Removed one of two identical `GET /users/:employeeKey/role-history` registrations; the surviving route and response contract are unchanged.
- Added tests proving missing and invalid CSRF tokens are rejected for all three write routes, valid tokens reach existing permission checks, unauthenticated writes remain denied, and authorized GET admin routes work without CSRF headers.
- Validation: `npm run check` passed. `npm test` passed: 24 tests, 0 failures. Tests used the isolated authentication test database; no Super Admin mock identity or production credentials were created.
- No frontend files changed. Admin writes remain unavailable without transaction-capable MongoDB, and production administration still requires approved PeopleStrong authentication plus authoritative employee/status/scope verification from V-Mart IT.

## Stage 8 Task 3, Task 2: Super Admin navigation and read-only role catalog — 10 Dec 2026

- Added a Super Admin sidebar entry gated by the authenticated backend-provided `platform.role_assignment.manage` permission. No Super Admin login or identity was added; the existing development identity selector and authentication flow are unchanged.
- Added a read-only Role Catalog screen using the existing credentialed API request service and `GET /api/admin/role-catalog`. It displays role name/code, permissions, supported scope types, and a sensitive-role badge, with loading, error/retry, and empty states. Existing shell, responsive styling, and navigation remain in place.
- No backend APIs or authorization rules changed. No role assignment, revocation, L&D permission edits, or other writes were added.
- Validation: `frontend/npm run build` passed with Vite 7.3.8. The first sandboxed attempt hit Windows spawn `EPERM`; the same production build succeeded outside the sandbox.
- Access remains unavailable through the current synthetic identities because none is a Super Admin. Production administration remains blocked pending approved identity integration, authoritative employee/scope verification, and transaction-capable MongoDB as recorded above.

## Stage 8 Task 3, Task 3: Read-only application user search and role history — 10 Dec 2026

- Added User Management inside the existing Super Admin area. It calls `GET /api/admin/users?search=...&page=...&limit=...` through the existing credentialed API service and displays only response fields: employee key, account status, effective role labels/codes, and account creation time. The screen states that search covers existing application accounts only, not all V-Mart employees.
- Selecting a result loads `GET /api/admin/users/:employeeKey/role-history?page=...&limit=...`; the view displays role, assigned/revoked action, relevant scope, actor, backend-redacted reason, and timestamp.
- Search validates the backend's 2–64 character employee-key range. Search and history pagination use 25 items per page with previous/next controls based on the API's `totalPages` response. Added loading, error/retry, and empty states for both lists.
- No backend, authentication, authorization, role-write controls, or mock identities changed. Existing Role Catalog remains available.
- Validation: `frontend/npm run build` passed with Vite 7.3.8. The initial sandboxed attempt hit Windows spawn `EPERM`; the production build succeeded outside the sandbox.

## Stage 1 ClickHouse connection foundation — 10 Dec 2026

- Installed the official `@clickhouse/client` package at 1.24.1 and updated the backend package manifest/lockfile. The installed Node 26 runtime is supported by the client; the confirmed ClickHouse 26.5.2.39 server is above the documented 24.8 compatibility baseline for client 1.12+.
- Added backend environment parsing for `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE`, and `CLICKHOUSE_REQUEST_TIMEOUT_MS`. Empty connection settings resolve to not configured; partial configuration and invalid timeouts/URLs fail validation with non-sensitive messages. `.env.example` contains blank connection placeholders, the confirmed database name, and a 2-second timeout example. No `.env` values were read or printed.
- Added a dedicated ClickHouse service that uses only `SELECT 1`, a short configured client request timeout, and disabled client logging. Connection failures return a generic `disconnected` status. Graceful shutdown closes the ClickHouse client; ClickHouse is not contacted or required during MongoDB/API startup.
- `GET /api/health` now includes only `clickhouse.status` with `connected`, `disconnected`, or `not_configured`. MongoDB health behavior and HTTP status semantics remain unchanged; ClickHouse errors and connection details are not returned.
- Added mocked-client tests for configuration validation, not-configured/success/failure states, timeout/query options, and sanitized health responses. No live ClickHouse connection or employee query was made; no employee data, MongoDB model, sync, or frontend integration was added.
- Validation: `npm run check` passed. `npm test` passed: 29 tests, 0 failures (24 existing backend tests plus 5 ClickHouse foundation tests). Package audit after install reported zero vulnerabilities.

### Manual verification remaining

Set the five ClickHouse variables in the ignored local `backend/.env` using the connection details delivered securely by V-Mart IT; provision a least-privilege read-only account and allow the backend host to reach the ClickHouse endpoint. Restart the backend and call `GET http://127.0.0.1:3000/api/health`; verify `clickhouse.status` is `connected`. No credentials need to be shared in chat. Stage 1 does not yet verify employee-table permissions or perform employee lookup.
- Configuration note: ClickHouse timeout validation applies only when ClickHouse connection settings are supplied; empty connection settings (including a timeout-only value) resolve to `not_configured` and do not block backend startup.

### Local ClickHouse environment correction — 10 Dec 2026

- Corrected the existing `CLICKHOUSE_URL` format to HTTP on the standard self-managed ClickHouse HTTP port 8123, preserving the host/path. Set `CLICKHOUSE_REQUEST_TIMEOUT_MS` to 2000 ms. No connection credentials were printed or changed.
- The local `CLICKHOUSE_PASSWORD` setting is blank, so ClickHouse resolves to `not_configured`; this keeps backend startup unaffected and prevents attempted credential-less access. Set the password locally from V-Mart IT's approved secret delivery process to enable the connection check. No live ClickHouse request was made.
- Updated ClickHouse configuration validation so incomplete connection settings resolve to `not_configured`; fully supplied settings still validate URL and timeout. `npm run check` passed; `npm test` passed: 29 tests, 0 failures.

## Stage 2 Task 1: ClickHouse employee source diagnostic — 10 Dec 2026

- Added `npm run check:clickhouse-employee-source`, a one-time backend diagnostic that uses the existing configured ClickHouse client and issues a read-only `SELECT` of the 16 approved employee source columns from `vmart_employee.employee_master` with `LIMIT 1`.
- The service returns only query success and row count; the script prints only those two summary values, hides connection/query details, and closes the client. No employee rows, credentials, connection URLs, or raw errors are printed.
- Added mocked success and failure tests for query shape, approved columns, result sanitization, and client closure. No live ClickHouse request was made and `.env` was not read.
- Validation: `npm run check` passed; `npm test` passed (31 tests, 0 failures).

## Conversion checklist templates seeded for frontend preview — 10 Dec 2026

- Added `conversion_checklist_templates` with strict Mongoose validation and version/designation indexes. Seeded two published template records from the approved workbook: Associate Conversion Champ (17 observations) and Floor Manager Conversion Coach (26 observations, including the blank-serial item). Original wording, order, serials, section names/DILO slots, workbook fields, remarks indicators, and the approved Always/Sometimes/Never scale are represented.
- Added idempotent `npm run seed:conversion-checklists`, restricted to development mode and loopback MongoDB. It created/updated exactly 2 checklist templates in the local database; no employee, assignment, submission, or review records were inserted.
- Added authenticated read-only `GET /api/conversion/checklists`, gated by existing `training.content.manage`; no new permissions or mock identities were added. The existing L&D Admin synthetic identity can access the read-only Checklist Master page. It displays both templates, source fields, scoring scale, original checklist content, and notes that scored-item count remains unconfirmed.
- Validation: `backend/npm run check` passed; `backend/npm test` passed (32 tests, 0 failures); `frontend/npm run build` passed; local seed command reported 2 templates.
- Manual preview: start backend and frontend in development, sign in using the existing `Synthetic L&D Admin 001` identity, then select **Checklist Master**. No employee assessment or submission workflow is implemented by this checkpoint.

### Conversion OJT collection initialization follow-up — 10 Dec 2026

- The local seed command also created indexes/collections for `conversion_ojt_assignments` and `conversion_ojt_submissions`, based on the reviewed draft/resume and append-only attempt/review-history structure. They are intentionally empty: no employee assignments or invented assessment responses were inserted.
- Returned review events require a non-empty reviewer comment in the submission schema. The public API remains read-only; assignment, submission, scoring, and review workflows have not been implemented.
- Repeated the seed successfully; it is idempotent and restricted to a development process using loopback MongoDB.

### Local preview verification — 10 Dec 2026

- Restarted the existing backend on port 3000 to load the newly mounted checklist route. The already-running Vite frontend on port 5173 serves the new Checklist Master component.
- Verified the real local flow: existing `ld-admin-org` synthetic login returned HTTP 200; `GET /api/conversion/checklists` returned HTTP 200 with two templates and 17 Associate / 26 Floor Manager observations. The temporary verification session was logged out immediately. No employee data was created or returned.

## Associate and Floor Manager My Conversion OJT checklist — 10 Dec 2026

- Connected the existing My Conversion OJT tab to a protected self-checklist API. The backend derives designation from the authenticated user's effective role and returns only that employee's assigned Associate or Floor Manager checklist. Store Manager and other roles are denied this self-assessment route.
- Added per-question Always/Sometimes/Never radio choices and remarks, plus persistent Save draft/resume against the employee's own `conversion_ojt_assignments` record. Draft updates require authentication, `conversion.assignment.submit.self`, valid CSRF, known checklist item keys, and one of the three approved rating labels.
- Updated the MongoDB templates to persist the rating-to-marks mapping and `marksVisibleToLearner: false`. API projections and both front-end checklist screens expose only the text options; no marks, percentage, or Pass/Fail is sent or shown. No final score is calculated.
- Updated the local seed idempotently: two templates plus blank assignments for the four predefined synthetic Associate/Floor Manager identities. No real employee records or response selections were inserted. The seed remains restricted to development with loopback MongoDB.
- Live local verification: existing Associate and Floor Manager test logins each received only their matching checklist, HTTP 200, and the text-only three-option scale; numeric marks were absent. Both test sessions were logged out.
- Validation: `backend/npm run check` passed; `backend/npm test` passed (35 tests, 0 failures); `frontend/npm run build` passed. Automated tests cover designation isolation, insufficient permission, CSRF, draft persistence, invalid ratings/item keys, and hidden score fields.
- Remaining workflow: submission, Store Manager/ASM review, return-for-correction handling, and final result calculation are not implemented by this UI task.

## Checklist table, reviewer remarks, role tabs, and preview dashboard — 10 Dec 2026

- Updated My Conversion OJT to a tabular checklist with a question column, Always/Sometimes/Never radio columns, and a read-only Remarks column attributed to the L1/approver. Employees can no longer enter remarks through the self-draft API; draft saves preserve existing reviewer remarks and attribution.
- Associate navigation now contains Dashboard, My Conversion OJT, and My Assessment History only. Floor Manager gets the same self-checklist tabs plus the existing Associate Observation placeholder; duplicate My Self-Assessment navigation was removed.
- Added a demo dashboard and personal progress-report preview for Associate and Floor Manager. It reports checklist status, questions rated, and reviewer-remark state for the signed-in synthetic account; it does not show scoring.
- Database templates retain Always=2, Sometimes=1, Never=0 and `marksVisibleToLearner: false`. Learner responses and all template API projections expose only the three labels, never numeric marks, percentage, or Pass/Fail.
- Verification: backend check passed; backend tests passed (35 tests, 0 failures); frontend production build passed. Live API checks returned the correct checklist for both synthetic designations (17 Associate and 26 Floor Manager observations) and exposed no numeric marks.
- Approver-side remark entry, submission, review, rework, and final result workflows remain future implementation work. Current learner remark cells are read-only until that review interface is added.

## Stage 2 Task 2: ClickHouse employee lookup service — 10 Dec 2026

- Added a dedicated `lookupByEmployeeCode(employeeCode)` service using the existing configured ClickHouse client. It performs a parameterized lookup by `EMP_CODE`, selects only the 18 approved employee fields, and uses `LIMIT 2` to detect duplicate keys without choosing an arbitrary row.
- Results are structured as `found`, `not_found`, `duplicate_records`, `invalid_employee_code`, `query_failed`, or `not_configured`, with a separate eligibility decision. Only Active and On Notice Period are eligible; Exited, Inactive, blank, None, null, and unknown statuses are ineligible after trim/case/whitespace normalization.
- Employee projection includes only approved fields. Query/response errors are converted to a generic failure result; the service does not log employee data, credentials, connection URLs, or raw errors. Input is trimmed, requires a non-empty string, rejects control characters, and is bounded to 128 characters.
- Integrated the dedicated lookup service into the existing ClickHouse service instance so backend code can call it without creating a second client. No route, frontend, MongoDB employee model, sync, cache, or live employee query was added.
- Added mocked tests for all specified eligibility categories, success projection, parameter binding/injection-shaped input, missing and duplicate records, invalid input, unconfigured service, and query failures.
- Validation: `npm run check` passed; `npm test` passed (41 tests, 0 failures). `.env` was not read or printed.

## Stage 2 Task 3: Safe live ClickHouse employee lookup diagnostic — 11 Dec 2026

- Added `npm run check:clickhouse-employee-lookup`, which accepts exactly one EMP_CODE and invokes the existing `clickHouseService.employeeLookup.lookupByEmployeeCode()` implementation. It does not duplicate SQL or employment eligibility logic.
- Diagnostic output contains only lookup outcome, eligibility label (`eligible`, `ineligible`, or `not applicable`), and SUCCESS/FAILURE. It never prints the supplied code, employee fields, error messages, or credentials. The client is closed after lookup; missing/extra args fail without loading configuration.
- A `found` result is a successful lookup even when ineligible; all other outcomes are failures. Automated mocked tests cover found eligible/ineligible, every non-found result, argument errors, thrown lookup errors, client close, and sensitive-output exclusion.
- Validation: `npm run check` passed; `npm test` passed (46 tests, 0 failures). No live employee lookup was run and `.env` was not read or printed.

## Stage 9 Task 2: Employee Conversion OJT checklist submission - 11 Dec 2026

- Added authenticated `POST /api/conversion/checklists/mine/submit`. The employee key comes only from the authenticated session; the request contains checklist responses only. CSRF and `conversion.assignment.submit.self` permission are required.
- Submission validates every observation in the assigned template, exact rating values, duplicate/unknown item keys, and incomplete items. Incomplete responses return HTTP 400 with the item key, workbook serial and wording for each unanswered observation. Only assignments in `assigned` or `in_progress` can be submitted, and only one submission is allowed for the assignment.
- Existing submission records now retain employee key and template version alongside the assignment/template references, attempt number, response snapshot and submission timestamp. Successful submission snapshots all answers plus existing approver remarks and transactionally marks the assignment submitted while retaining the same answers for reload. No marks, score, Pass/Fail, reviewer decision, or resubmission behavior was added.
- The learner checklist now offers Submit Checklist with confirmation, blocks submission until every observation is rated, lists unanswered observations, reports awaiting-review status, and disables editing/saving after submission. Submission errors leave the current draft view intact.
- The route uses the existing MongoDB transaction safeguard. It fails closed with HTTP 503 when transaction-capable topology is unavailable; no partial write is attempted. Transaction unavailability must be resolved through an approved MongoDB topology before production use.
- Validation: backend `npm run check` passed; backend `npm test` passed (49 tests, 0 failures); frontend `npm run build` passed (Vite 7.3.8). Initial sandboxed test/build attempts returned Windows `spawn EPERM`; both succeeded on retry outside the sandbox. Tests used the isolated local authentication test database; no ClickHouse queries or production data access.
- Next recommended task: implement assessment score calculation and the approved 80% Pass/Fail rule, keeping numeric marks hidden from learners unless business approves otherwise.

## Stage 9 Task 2A: Standalone-MongoDB atomic Conversion OJT submission - 11 Dec 2026

- Replaced the transaction-dependent checklist submission path. `POST /api/conversion/checklists/mine/submit` still requires the authenticated session identity, CSRF token, and `conversion.assignment.submit.self`; it does not accept employeeKey from the client.
- `conversion_ojt_assignments` is authoritative for current status and now stores embedded `submissionHistory` attempts. Submission response snapshot, template reference/version, attempt number, timestamp, assignment draft snapshot, and `submitted` status are committed together using one conditional `findOneAndUpdate`. The filter checks authenticated ownership, designation, template, allowed status, and the expected history length, so only one concurrent request can win. The path makes no transaction or session calls and performs no second write.
- Existing `conversion_ojt_submissions` model/collection and records are preserved. The endpoint reads legacy attempt numbers to continue numbering, but it does not write, delete, migrate, or reset those records. Historical review records remain available for a future history view that combines legacy records with embedded attempts. New embedded attempts include review-status/history fields for the planned return/review workflow.
- Draft responses and reviewer remarks/attribution are retained in the assignment snapshot; full response snapshots remain in each embedded attempt. Failed atomic writes return an error and do not report success.
- Automated coverage includes standalone submission with `mongoose.startSession` forced to throw, incomplete checklist, invalid rating, unknown item, CSRF/auth/permission and ownership checks, duplicate submit, two concurrent submits, injected database write failure, preservation of draft remarks, and compatibility with existing legacy submissions/attempt numbering.
- Validation: backend `npm run check` passed; backend `npm test` passed (51 tests, 0 failures); frontend `npm run build` passed (Vite 7.3.8). Tests used the isolated local authentication test database. No records were deleted or reset outside the test database; `.env` was not read or printed.
- Current stage: Stage 9 Conversion OJT Workflow. Next recommended task: assessment scoring and the approved 80% Pass/Fail calculation. Reviewer decisions, return/resubmit UI, PeopleStrong identity mapping, and production deployment remain future work.

## Stage 9 — workflow decisions and development Super Admin test bootstrap - 11 Dec 2026

- Captured the latest confirmed rules: all checklist observations are required before submission; save/resume is available throughout OJT duration; Associates require L1 Floor Manager then L2 Store Manager/ASM; Floor Managers require only L1 Store Manager/ASM.
- Added a local-only `npm run make:dev-super-admin -- --makeadmin -- <email>` bootstrap. It requires explicit development mock authentication and loopback MongoDB, provisions only a `development-mock` Super Admin identity, and can be used through the email field on the Development Login screen. The server accepts only email identities already provisioned by this command. It does not verify or establish production identity.
- Existing synthetic Associate, Floor Manager and Store Manager accounts remain available to exercise workflow actors; no demo/test accounts were removed and no real identity was created.
- Validation: backend `npm run check` passed; `npm test` passed (52 tests, 0 failures); `frontend/npm run build` passed (Vite 7.3.8). Tests used the isolated local authentication test database. The bootstrap script was not run against the development application database.
- Next: implement role-definition authoring using a server-controlled permission catalog; then define typed/versioned checklist question schema and admin editor before implementing rule-based assignment and L1/L2 review queues. Free-text scoring semantics and the supported field-type list still need a precise product specification. Production login and identity-bound Super Admin access remain unavailable until a trusted identity provider is configured.

## Stage 9: Development review routing and approval queue - 11 Dec 2026

- Added a reviewer chain to each new submission using the predefined local synthetic store hierarchy: Associate -> same-store Floor Manager (L1) -> Store Manager/ASM (L2); Floor Manager -> same-store Store Manager/ASM (L1). Submissions fail closed if the synthetic reviewer chain is not configured.
- Added protected `GET /api/conversion/checklists/reviews/mine` and CSRF-protected `POST /api/conversion/checklists/reviews/:assignmentId`. The backend checks the assigned reviewer identity, `conversion.review.store` permission, matching store scope, and self-review prohibition. Approvals advance to the next level or mark the assignment completed; returns require a comment and retain attempt/review history for employee correction and resubmission.
- Added the Pending Approvals page and frontend API calls. It displays assigned submitted observations, supports approve/return actions, refreshes the queue, and shows the employee's awaiting-review, returned-comment, or completed state. No score is exposed or calculated.
- Added a second synthetic Floor Manager and store scopes to allow Store B demos. New synthetic identities must be provisioned by logging into them in explicit development mock mode; checklist assignment data for new fixtures must also exist before they can submit.
- Validation: backend `npm run check` passed; backend `npm test` passed (55 tests, 0 failures); frontend `npm run build` passed (Vite 7.3.8). Tests cover Associate L1->L2, Floor Manager single L1, return/resubmit history, CSRF/permission gates, self-review and store scope. No live employee data or production database was queried.
- Manual demo: submit as Synthetic Associate 001, approve as Synthetic Floor Manager 001, then approve as Synthetic Store Manager North A. For the Floor Manager path, submit as Synthetic Floor Manager 001 and approve as Synthetic Store Manager North A.
- Scope: reviewer routing currently uses development fixture hierarchy only. Production reviewer resolution still requires authoritative employee-manager and organisational mapping; no PeopleStrong/ClickHouse identity or approval integration is implemented. Historical submissions made before reviewer routing may need an explicit migration/reroute before they appear in the new queue.

- Follow-up compatibility correction: when an authorized reviewer opens their queue, previously submitted synthetic demo attempts that predate reviewer routing are attached to the existing assignment and routed once with a conditional atomic update. Existing `conversion_ojt_submissions` records remain unchanged. This bridge only handles known development fixtures; it does not migrate real employee assignments.
- Final verification after the compatibility correction: backend `npm run check` passed; `npm test` passed (56 tests, 0 failures). The frontend build passed in this task (Vite 7.3.8).

## Stage 9 workflow follow-up: live L1 queue defect fix - 11 Dec 2026

- Root cause: the legacy-assignment routing compatibility path used `structuredClone()` on MongoDB submission attempts. This converted BSON ObjectIds into plain objects, causing Mongoose to reject the atomic migration update; the reviewer queue returned HTTP 503 and the L1 could not see the submission.
- Replaced that clone with a field-preserving shallow copy that retains BSON ObjectIds, while copying nested response, review and review-chain arrays safely. Added regression coverage for an embedded pre-review-chain attempt and legacy submission records.
- Live local verification: development Floor Manager login succeeded; access API confirmed `conversion.review.store` and a store scope; pending review API returned HTTP 200 with 2 pending synthetic demo submissions. No review decision was applied and no assessment was modified during verification.
- Validation: backend `npm run check` passed; `npm test` passed (57 tests, 0 failures); frontend `npm run build` passed (Vite 7.3.8).

> Reconciliation note — 14 December 2026: these earlier `npm test`
> counts describe the suite at those historical checkpoints. The latest
> full suite run reported 59 passing and 0 failing tests, total 59. The
> standalone-MongoDB atomic submission design superseded the earlier
> transaction-oriented report text. The earlier 3 failures were test-fixture
> configuration failures corrected in Stage 0 Task 0.12.
