# Project Progress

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
- The latest verified backend suite result is 55 passing and 3 failing
  tests, out of 58 tests.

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
> full suite run reported 55 passing and 3 failing tests, total 58. The
> standalone-MongoDB atomic submission design superseded the earlier
> transaction-oriented report text. The 3 failures are test-fixture
> configuration failures described at the top of this reconciliation.
