# Authentication and Authorisation Design

**Status:** Standalone password authentication, standalone-compatible
role administration, local Super Admin transition mechanism, and
Super-Admin-managed employee account creation with one-time initial
password setup are implemented and automated-test verified. Rule-driven
OJT assignment administration and the self-scoped employee workspace are
also implemented and automated-test verified. Employee onboarding and
the OJT workflow have not yet been accepted through an authenticated
browser business test. OJT configuration initialization and the
assignment-cycle index migration have not been run against the local
application database; production provisioning is not implemented or
approved.
PeopleStrong/ClickHouse identity verification, production deployment and
the remaining controls in this design are not implemented or approved.
**Scope:** Authentication and access foundations for the modular V-Mart
Digital OJT application. Conversion OJT is the current release. The
design leaves room for Induction, SOC, other OJT programmes, and future
reporting without introducing microservices.

## 1. Current project baseline

- `backend/` contains Express/Mongoose authentication and authorization foundations, standalone-password sessions, development-only mock authentication, ClickHouse lookup foundation, and Conversion OJT workflows.
- `frontend/` is a React + Vite application. Development mock identities and standalone login are interface choices only; neither grants identity or access. The backend remains authoritative for sessions, permissions and scopes.
- `docs/CONVERSION_OJT_REQUIREMENTS.md` defines Conversion OJT review, correction, historical retention, and regional monitoring decisions.
- No PeopleStrong protocol/configuration, ClickHouse schema/connection details, approved designation mapping, or SSO identity claims are in the project.

## 2. Architecture boundary

Use the existing Node.js/Express/Mongoose backend as a **modular monolith**. Keep identity-provider and employee-directory adapters behind small service interfaces:

- `PeopleStrongAuthProvider`: starts and completes the IT-approved SSO flow, validates the provider response, and returns a trusted provider identity.
- `EmployeeDirectory`: performs employee verification/lookups and daily synchronisation against ClickHouse.
- `AccessPolicy`: resolves application roles, permissions, and scope from verified identity plus MongoDB-owned grants.
- Express middleware and domain services enforce authorization for every protected API and object query. The React shell may display the roles returned by the backend, but cannot grant roles, permissions, identity, or scope.

The provider protocol, endpoints, claims, callback/logout URLs, ClickHouse SQL/schema, and credentials remain unspecified until V-Mart IT supplies them. No values are assumed here.

## 3. Interim standalone password authentication

The initial standalone release uses a separate username/employee-code and
password path while PeopleStrong is deferred:

- `AppUser` stores only a Node `crypto.scrypt` password hash; login
  responses never return the hash or a password. Pending employee
  onboarding stores a SHA-256 hash of a random one-time setup token and
  its expiry, never the plaintext token.
- The one-time `backend/npm run bootstrap:super-admin` operator command
  creates the initial account and platform grant from `INITIAL_SUPER_ADMIN_USERNAME`,
  `INITIAL_SUPER_ADMIN_PASSWORD` and `INITIAL_SUPER_ADMIN_DISPLAY_NAME`
  process environment variables. No public registration or bootstrap
  endpoint exists. A MongoDB bootstrap marker prevents reuse after
  completion; interrupted execution can only be resumed for the same
  account and matching password.
- The command itself does not verify V-Mart employment or the person’s
  identity. V-Mart must approve and securely hand over initial credentials
  out of band. Do not commit credentials or send them in chat.
- The login API returns generic failures for unknown, inactive and
  incorrect accounts, throttles repeated failures, audits outcomes, and
  issues a random opaque session cookie backed by a hashed MongoDB token.
- Production mode requires an HTTPS `FRONTEND_ORIGIN` and uses
  `Secure`, `HttpOnly`, host-only `__Host-` cookies. State-changing
  cookie-authenticated requests require CSRF token and trusted-Origin
  checks. The production reverse-proxy/TLS deployment has not been
  manually verified.
- Development mock authentication remains a separate explicit
  development-only mode and is not exposed by production builds.

Manual employee account creation and one-time initial-password setup are
implemented as described below. Password reset, verified employee
status and hierarchy, and manager/reviewer mapping are not implemented.
Role administration has since been redesigned for standalone MongoDB as
described below.

### Super Admin employee account onboarding

- The existing `platform.role_assignment.manage` permission protects
  account search, creation, permitted profile edits, account status
  changes, setup-link issuance and account history. Mutations use the
  existing session, CSRF and trusted-Origin controls.
- The unique `employeeKey` is the account identifier and standalone
  login name; there is no separate username field. The supported profile
  fields are display name and designation. Store, region, manager and
  employee-directory verification fields are not present and are not
  inferred.
- New accounts receive an individual standalone identity link and start
  active without a password. Account creation also assigns the existing
  designation-mapped employee workspace role: Associate → `associate`,
  Floor Manager → `floor-manager`, both at self scope. Other designations
  are rejected until an approved basic-access mapping exists. The role
  assignment is recorded in canonical role history and audit projections.
- A self-scoped Floor Manager assignment does not carry store-scoped
  review permissions into effective grants or frontend navigation.
  Store/reviewer permissions require an independently authorized store
  scope; no reviewer or evaluator authority is granted during onboarding.
- The last valid employee workspace role cannot be revoked while the
  account is active. A designation edit that conflicts with an existing
  Associate/Floor Manager workspace role is rejected rather than leaving
  the role and employee interface inconsistent.
- A 32-byte cryptographically random token is returned once to the
  authenticated Super Admin. The frontend shows it as a fragment-based
  setup link for manual sharing through an approved private channel;
  no email/SMS service is assumed. The database stores only the SHA-256
  token hash and a 24-hour expiry. The token is cleared atomically after
  initial password configuration, and a password-configured account
  cannot receive another setup link through this workflow.
- Anonymous token verification and password setup require the trusted
  frontend origin and are rate-limited by source address and token using
  the existing `login_attempts` collection. Passwords use the existing
  scrypt implementation and its 12–1024 character policy. Setup errors
  do not identify an account; token values are not written to audit
  records or API paths.
- Account status changes increment `authorizationVersion` and attempt
  to revoke active sessions. Disabled accounts are rejected by both
  login and session authentication. Self-deactivation and deactivation
  of any account with an active Super Admin grant are blocked.
- Account creation, profile updates, setup-link issuance, successful
  initial password setup and activation/deactivation are audited using
  event metadata only. Password reset, automated link delivery and
  browser-based business acceptance remain outstanding.
- During Stage 1.4B diagnosis, read-only inspection of the latest
  synthetic account found it active, with a password hash and consumed
  setup token but no role assignment. Audit records proved password setup
  and standalone login succeeded, then `/api/auth/me` and
  `/api/auth/access` were denied for missing `profile.read.self` and
  `roles.read.self`. The session was valid; role authorization was the
  cause. Existing incomplete accounts are not backfilled automatically
  and require a Super Admin to assign their matching self-scoped role.
- The additive `app_users` fields are optional for existing records.
  A sparse unique index on `setupTokenHash` supports token lookup and
  prevents hash collisions. Verify the index is present as part of
  production database deployment checks; no backfill or transaction is
  required.

### Local-only transition from the development-mock Super Admin

The initial `bootstrap:super-admin` command remains unchanged. It is an
initial bootstrap and refuses to create another Super Admin when an
active assignment already exists. The separate
`transition:local-super-admin` command is narrowly scoped to the known
local development state: one active Super Admin linked to
`urn:vmart:development-mock`.

- It requires `--confirm-local-super-admin-transition`,
  `NODE_ENV=development`, standalone authentication enabled, one
  approved loopback MongoDB host, database `vmart_digital_ojt`, and a
  standalone MongoDB topology. It refuses the authentication test DB,
  production mode, unknown active Super Admins, an initial bootstrap
  marker, conflicting usernames, and completed/conflicting transition
  markers.
- The operator chooses a username and display name. Password entry and
  confirmation happen in hidden terminal prompts; passwords must be at
  least 12 characters and are hashed by the existing scrypt helper.
  Nothing is accepted as a password command argument or written to an
  environment file.
- It creates a separate account, role assignment with canonical
  embedded history/audit, attempts searchable event projections, and
  records a distinct one-time marker. Projection failures are reported;
  canonical history remains in the role assignment. It does not convert
  or alter the mock account, its assignment/history/audit, or its
  sessions; mock authentication is not disabled.
- MongoDB standalone writes are atomic per document, not across the
  account, grant, projections and marker. An in-progress transition can
  be retried only with the same username, display name and password;
  retries validate existing records instead of overwriting them. A
  completed marker prevents a second run. Do not delete partial records
  manually. There is no automatic rollback.
- The account is a local application administrator only, not a verified
  V-Mart employee. Back up `vmart_digital_ojt` through the approved
  local/IT procedure before any operator execution. The script was not
  run against that database as part of implementation.

Before the later operator-approved execution, configure the local
backend environment with `NODE_ENV=development`,
`STANDALONE_AUTH_ENABLED=true`, and a loopback `MONGODB_URI` for exactly
`vmart_digital_ojt`; set `VITE_AUTH_MODE=standalone` for the development
frontend login screen. Leave the existing mock-auth setting enabled
until the standalone account is verified. From PowerShell, run:

    Set-Location 'D:\vmart_ojt_tool\backend'
    npm run transition:local-super-admin -- --confirm-local-super-admin-transition

Then sign in using the hidden-prompt username/password and verify the
local profile and Super Admin access before separately deciding whether
to disable mock authentication. Automated verification: backend
`npm run check` passed; `npm test` passed with **76 passed, 0 failed**
against the isolated standalone authentication test database.

## 3. Standalone role administration

- Role grants insert a single `RoleAssignment` document containing the
  active grant, initial role-history entry and canonical audit event.
  The existing unique partial index on active employee/role/scope
  combinations rejects duplicate grants.
- Role revocations use one conditional update on that assignment. The
  update changes its status and appends the revocation history and
  canonical audit event together. A concurrent request cannot apply a
  second revocation after the active-state condition no longer matches.
- There is no in-place role or scope edit route. To change an assignment,
  an administrator must revoke it and create a replacement grant.
- L&D training-permission changes use a version compare-and-set on one
  `RoleDefinition`. Permissions, the next version, revision history and
  canonical audit events are written together.
- The affected document is the atomic boundary; this does not provide
  multi-document transaction semantics. `RoleAssignmentEvent` and
  `AuditLog` remain secondary projections written after the canonical
  mutation. Projection failures are reported in responses. Role-history
  and audit-history reads merge canonical embedded events with their
  projections, so a failed projection does not erase the event.
- Session invalidation is also a follow-up write and its result is
  reported. Authorization is recalculated from current assignments and
  role definitions on protected requests, rather than relying on stale
  permissions stored in the browser session.
- L&D permission history is capped at 500 revisions; the update API
  fails closed at the limit until an archival process is approved.
- The application has no endpoint to grant Super Admin and refuses all
  Super Admin revocations. This conservatively protects the initial
  administrator rather than dynamically determining whether it is the
  last one. Initial provisioning/recovery remains an IT-controlled
  process.
- Standalone compatibility was tested against a standalone MongoDB
  instance. The tests verify that role writes do not open MongoDB
  sessions and cover duplicate/concurrent writes, history, audit,
  failure handling and the Super Admin restriction.

## A. Future PeopleStrong authentication flow

1. An employee starts sign-in through the approved PeopleStrong entry point. The backend creates the provider-specific state/nonce and redirect or request using the eventual IT-confirmed protocol. It must validate callback state and provider response cryptographically (signature/issuer/audience/expiry and nonce where applicable) before trusting identity data.
2. The verified provider identity must include a stable, immutable subject and a trusted employee identifier, or a confirmed server-side mapping from provider subject to employee identifier. Do not trust employee IDs, role selections, or scopes posted by the browser.
3. The backend verifies the employee against ClickHouse. Missing, inactive, or unverifiable employees are denied. A denial creates no authenticated session.
4. For an active verified employee, the backend resolves current automatic operational role mappings and active explicit role grants from MongoDB, then derives scope. Employees can hold multiple roles. A role selected in the UI is only a requested context; every request must validate it against current grants and enforce its permission and scope server-side.
5. On success, create a server-side session and issue only an opaque session cookie. Do not put provider tokens, secrets, roles, permissions, or employee master data in browser local/session storage.

### Identity link

Link a MongoDB application user to a stable internal employee key verified by ClickHouse and a PeopleStrong provider issuer + immutable subject. Enforce uniqueness for the internal employee key and for each `(issuer, subject)` pair. If IT cannot provide a trusted employee key in SSO, IT must confirm a secure subject-to-employee mapping source and lifecycle. Names and organisational descriptions are not identifiers.

### Session, cookie, logout, and expiry

- Preferred design: a cryptographically random opaque session identifier in a host-only cookie; persist only a hash of the identifier in `auth_sessions`. Store the employee key, issue/last-activity times, idle and absolute expiry, revocation state, and an authorization version/reference. Re-evaluate current roles and source verification on protected requests rather than treating browser/session role claims as authority.
- Production cookie: `Secure`, `HttpOnly`, `Path=/`, no `Domain`, and a `__Host-` name. The current standalone password flow uses `SameSite=None; Secure` so a separately hosted frontend can send credentialed API requests; every state-changing request also requires a CSRF token and exact configured Origin. Confirm whether the approved deployment can use a stricter SameSite setting. HTTPS is required in production.
- Protect state-changing cookie-authenticated requests against CSRF (anti-CSRF token plus Origin/Referer validation as appropriate). Rotate session identifiers after sign-in and privilege changes. Do not use a JWT in localStorage as the browser session.
- Logout is a backend state-changing request: revoke/delete the server session, clear the cookie using matching attributes, and invoke provider logout only if the confirmed integration supports/needs it.
- Enforce both idle and absolute session expiry and invalidate sessions on account deactivation, role revocation, or authorization-version change. Exact expiry durations and re-authentication policy require IT/security approval.
- A development cookie may omit `Secure` only on loopback in explicit development mode; production must refuse that setting. The separate mock mode below is never enabled in production.

## B. ClickHouse employee verification

### Lookup and minimum reference fields

Resolve the actual schema with IT. The approved employee information to verify is:

- Stable employee code/key and employee name.
- Employment status (with authoritative values that mean active/inactive).
- Designation.
- Stable Zone, Region, and Store identifiers (and display names only when needed).
- Reporting Manager identifier/link.

The exact source object/query, stable keys for organisation nodes, status values, transfer/deactivation semantics, and update timestamp/watermark are unknown. Use parameterized, read-only queries through the directory adapter and a least-privilege ClickHouse service identity. Do not build a competing employee master in MongoDB.

### Access decisions and failure handling

| Directory outcome | Access decision |
|---|---|
| Active employee found and identity key matches | Continue to current application-role and permission checks. |
| Employee missing or inactive | Deny access; revoke active sessions/grants as policy requires and record a redacted audit event. |
| ClickHouse lookup unavailable, stale, or ambiguous | Fail closed. Do not issue/continue access based on unverified or stale authority; return a generic temporary verification failure and record a safe internal reason code. |
| Daily sync fails or only partially completes | Do not publish a partial sync. Mark directory state unhealthy; deny protected access that depends on the failed/stale verification until a successful verification/sync restores trusted state. Never treat the last partial run as current. |

The fail-closed behavior is the confirmed business decision. The precise operational recovery policy (whether every protected request is blocked after any sync failure, or a successful direct lookup may restore an individual employee) should be confirmed by IT/security; until then, the safe default is no access when the required verification cannot be established.

### Daily sync and fresh checks

- Run a scheduled daily sync inside the modular monolith (a worker/CLI job, not a separate microservice). It refreshes only the minimum access projection needed for role mapping and scope resolution, plus sync metadata; it does not copy the complete HR employee master.
- Use an IT-approved full or incremental strategy, stable employee/org keys, idempotent upserts, and a source watermark. Stage a run and make it current atomically only after all pages/checks succeed. A failed run records failure metadata but leaves no partially updated projection to authorize against.
- Record last attempted and last successful run, source watermark, completion time, counts, and a non-sensitive error category in `directory_sync_state` / `directory_sync_runs`.
- Perform a direct fresh lookup at sign-in. Re-check before sensitive operations such as role/scope administration, review decisions, exports, and Super Admin actions, and when a transfer/status change is signalled. The exact freshness window for ordinary requests and sensitive actions requires confirmation.
- Reconcile automatic standard role grants against the current approved designation/hierarchy mapping. End-date or revoke superseded scope grants on transfers; never delete historical submissions or review records. Historical OJT records remain linked to the stable employee key; retain only assignment-time organisation identifiers/snapshot necessary for audit/reporting.

### Audit and privacy

Audit sign-in success/denial, employee verification outcome, sync success/failure, session revocation, and security-relevant access denial with timestamp, correlation ID, actor/subject employee key where available, action, outcome, and safe reason code. Do not log raw SSO assertions/tokens, session identifiers, credentials, full employee records, or sensitive provider errors. Define retention and access controls with V-Mart IT/security.

## C. MongoDB application access model

MongoDB holds application-owned identity links, roles/grants, sessions, configuration, sync metadata, and audit records. ClickHouse remains authoritative for employee status and organisational hierarchy. Any MongoDB directory projection is minimal, clearly marked as a cache, stamped with source verification time, and never an independent source of truth.

| Collection | Purpose and key fields | Relationship / controls |
|---|---|---|
| `app_users` | Application profile keyed by `employeeKey`; provider links `{issuer, subject}`; interim standalone `passwordHash`; optional hashed setup token/expiry; minimal display name/designation; account status and `authorizationVersion`. | Password hashes and setup-token hashes are excluded from ordinary queries and responses. Unique employee key and provider issuer+subject; the interim bootstrap identity is not verified against ClickHouse. |
| `role_definitions` | Stable role code, display label, permission keys, scope type, sensitivity, active/version metadata. | Permission catalog is centrally controlled and audited. Users cannot self-edit roles/permissions. |
| `role_assignments` | Employee key, role code, scope reference/type, grant source (`mapping` or explicit admin grant), effective dates, active/revoked state, granting actor and reason. | Many-to-one from employee to grants; one employee may have multiple roles/scopes. Enforce non-overlapping duplicate active grants. Sensitive grants require explicit authorised assignment. |
| `role_assignment_events` | Append-only grant/revoke/scope-change events with actor, subject, before/after references, time, reason, correlation ID. | Preserves role history; do not overwrite event history when current grants change. |
| `employee_access_cache` | Minimal verified projection: employee key, active status, designation code, stable Zone/Region/Store/manager keys, source watermark, sync run ID, verified/synced time. | Optional operational projection only; not an HR master and not usable when stale or sync state is unhealthy. Avoid names and unrelated HR fields. |
| `directory_sync_runs` | Daily sync run ID, start/end, status, watermark, counts, safe error category. | Append-only run records; latest successful fully committed run is referenced by directory state. |
| `directory_sync_state` | One current state document per source, including last attempt/success and health. | Atomic update only after successful complete sync. Failure makes dependent authorization fail closed. |
| `auth_sessions` | Hash of opaque session ID, employee key, issued/last-used/idle/absolute expiry, revoked state, authorization version. | TTL index on expiry for cleanup, but middleware must enforce expiry/revocation itself. Never store raw cookie token or provider credentials. |
| `audit_logs` | Append-only security and administration events: actor, subject, action, scope reference, outcome, reason, time, correlation ID, minimal change summary. | Restricted write/read access; no raw identity assertions, credentials, or unnecessary employee data. |

Do not create OJT submission/checklist collections as part of this authentication design; those belong to the OJT workflow stage. When added later, protect each document query by employee key and current scope, while keeping historical records anchored to the original employee key and assignment context.

### Scope model

Represent scope grants by stable source identifiers, not display names: `self` (employee key), `store` (store key), `region` (region key), `zone` (zone key), `organisation` (organisation boundary), and `platform`. Do not accept a scope identifier from the browser as proof of access. Derive effective scope from ClickHouse-verified organisational information plus an authorized MongoDB grant. L&D's organisation-wide training administration is not a grant to edit ClickHouse HR records.

## D. Development-only mock authentication

Mock authentication is a local development adapter only. It must exercise the same `app_users`/role resolution, permission middleware, scope checks, and self-approval prohibition as production; it must not inject a trusted permission bypass.

- Disabled unless an explicit local development setting is enabled. Startup must fail if mock mode is enabled when `NODE_ENV=production` or in any deployed environment.
- Use a fixed allowlist of conspicuously synthetic identities (for example `TEST-ASSOCIATE-001`), clearly labelled in the interface and logs as mock. Never use real employee data or credentials and never claim PeopleStrong authentication occurred.
- Provide a local-only mechanism to select among the allowlisted synthetic identities and their test role/scope fixtures. Backend resolves those fixtures and still enforces permissions and object scope for every API call.
- Mock sessions are separate from production sessions, bound to loopback, short-lived, and cannot be exchanged for PeopleStrong identity. Do not seed production Super Admins or real employee records from mock fixtures.
- No production endpoints, browser switcher, or request header may activate mock mode. Environment and deployment safeguards must be verified before implementation.

## E. Role and permission matrix

Permissions below are capability boundaries, not a promise that the workflow UI/API exists yet. Deny by default. Store scope and record-level checks apply in backend services for every action.

| Role | Scope | Conversion OJT release permissions | Future/inactive capabilities and limits |
|---|---|---|---|
| Associate | Own employee key and assigned work | Read own assigned Conversion Champ checklist/status/history/feedback; save/resume/submit own work; correct/resubmit only when returned. No review/approval or access to another employee. | No Induction/SOC access until enabled and assigned. |
| Floor Manager | Own employee key and assigned work | Read own assigned FM Conversion Coach checklist/status/history/feedback; save/resume/submit own work; correct/resubmit when returned. No approval of own submission. | Any observation/assignment of other employees requires an explicit approved permission; not inferred from designation. |
| Store Manager / ASM | Authorised store key(s) | Monitor/assign in scope as configured; review submissions for employees in authorised store; approve or return with required comments; view store progress/reporting. Cannot approve own submission. | No region/zone/global access by default. |
| RM | Assigned region key(s) | Read regional progress, statuses, and reports for assigned region. No routine second-level approval. | No mutation of submissions or review decisions unless later explicitly approved. |
| Zonal Trainer | Assigned zone key(s) | Read-only monitoring/reporting for Conversion OJT in assigned zone if enabled for this release. | Programme editing and approvals are not implied by trainer role; other training workflows remain inactive until approved. |
| L&D Admin | Organisation-wide training administration | Manage Conversion programme/checklist content and versions and view authorized training reports, per the approved Conversion requirements. | Future Induction/SOC programmes can be added to the same content administration boundary. Cannot edit ClickHouse employee master or manage platform Super Admins. |
| HR Ops (future restricted role) | Explicitly assigned HR-related scope, if later approved | **Inactive in current release; no permissions by default.** | Define exact read/update workflow and separation from ClickHouse master data before activation. |
| Super Admin | Platform | Manage app users/role grants and access scope, platform settings/monitoring, and audit/access records. No ordinary Conversion review or content ownership. | Cannot edit HR master records or L&D-owned checklist content. Changes must be audited; protect the last active Super Admin. |

Use permission keys such as `conversion.assignment.read_self`, `conversion.assignment.submit_self`, `conversion.review.store`, `conversion.progress.read_region`, `conversion.progress.read_zone`, `training.content.manage`, `training.reports.read_org`, `platform.role_assignment.manage`, `platform.scope.manage`, `platform.audit.read`, and `platform.settings.manage`. The final catalog and route mapping should be reviewed with business/security before implementation. A role name or designation alone never grants sensitive permissions.

### Backend enforcement rules

- Middleware/service sequence: authenticate session → verify current employee status/source health → load current grants → require named permission → constrain repository query to derived scope → perform object-level checks → audit sensitive outcome.
- Build scope filters on the server. Reject or ignore client-supplied employee/store/region/zone scope values unless they are merely filters intersected with the caller's authorized scope.
- Enforce self-approval in the review service by comparing authenticated reviewer employee key with submission owner key; reject and audit a match even if a review permission is otherwise present.
- Keep RM read/report-only for Conversion review. Frontend menu visibility is usability only; every API enforces the same controls.
- On transfer, use current ClickHouse scope for new access and queries, end-date previous scoped grants, increment authorization version/revoke sessions as needed, and preserve previous OJT history.

## F. Super Admin provisioning and protection

1. Do not hard-code an employee code, provider subject, password, token, or production account. No public unauthenticated bootstrap endpoint is permitted.
2. **Standalone interim:** the one-time `bootstrap:super-admin` command requires an operator-supplied initial username, password and display name through process environment variables. It creates a password hash, app user, Super Admin grant, audit record and durable completion marker. It has no public bootstrap route and does not verify company identity. V-Mart must approve the person and control the bootstrap environment/credential handover out of band. Run it once against the intended database, then remove bootstrap values from the operator environment.
3. **Known local development transition only:** `transition:local-super-admin` is a distinct, explicit-opt-in operator command for creating a separate local password account when the one active Super Admin is the recognized development-mock identity. It does not weaken or repurpose the initial bootstrap and does not establish a V-Mart identity. Its checks, backup prerequisite, command and recovery behavior are documented in the local-only transition section above. The transition remains incomplete until an operator-approved execution and standalone login verification.
4. Before any PeopleStrong-backed Super Admin exists, V-Mart IT/security and the application owner must verify the initial administrator's PeopleStrong identity through the approved SSO flow and employee lookup. The standalone bootstrap or local development transition is not a substitute for that verification.
5. The application currently exposes no additional Super Admin grant API and rejects every Super Admin revocation. Any additional-admin or recovery workflow requires a separately approved IT/security design with fresh identity verification, re-authentication where supported, explicit reasons, and audit events.
6. Preserve the current conservative restriction until an approved last-admin recovery process exists. Do not claim that the application dynamically counts active Super Admins; it currently prevents all app-driven revocations instead.
7. Re-check identity status and explicit grant on sensitive administration requests. Revoke sessions and access promptly when the identity is inactive, the grant is revoked, or the employee is transferred outside an authorized scope.

## OJT workspace and assignment authorization

- Employee dashboard, history, notification-list and notification
  read-state operations require authentication and the existing
  `conversion.assignment.read.self` or
  `conversion.assignment.submit.self` permission. Employee identity is
  derived from the authenticated session; queries and notification
  updates are constrained to that employee key.
- OJT rule, checklist and assignment administration APIs require the
  authenticated `platform.role_assignment.manage` permission. State
  changes also require the existing CSRF protection. Assignment creation
  validates an active employee and derives designation/checklist from
  the account and active rule; client-supplied checklist, reviewer,
  scope or due-date values do not override the server decision.
- Super Admin administers assignments but is not automatically an
  evaluator or reviewer. Reviewer hierarchy remains dependent on the
  separately authorized mapping; the development fixtures are not a
  production authority.
- Assignment records retain cycle IDs, due/completion dates and frozen
  rule/checklist snapshots. Refresher cycles require a prior completed,
  approved Pass and the stored eligibility timestamp. The legacy
  employee-only unique index must be replaced with the employee/cycle
  index before multiple cycles can be supported in an existing database.
- Due-soon (24-hour window) and overdue notifications and eligible
  refreshers are processed by a protected manual admin action or the
  operator processing command. The code does not install a recurring
  scheduler; production job ownership, cadence and deployment must be
  approved and configured separately.
- The explicit local initializer created the two missing OJT rules in
  `vmart_digital_ojt`; it did not alter existing checklist records or
  create assignments. The assignment-cycle migration has not been run.
  It is restricted to development mode, a loopback host and the exact
  database name; it verifies assignment backfill and the compound unique
  index before removing the legacy employee-only index. It updates only
  cycle IDs and supports safe reruns after partial backfill. Do not run
  it without separate explicit approval.

## IT dependencies and unresolved questions

Obtain and approve the following before implementation; do not request secrets in chat or commit them:

### PeopleStrong / security

- Supported integration protocol and exact version (for example, SAML or OIDC only if IT confirms), provider metadata/discovery details, validation keys/certificates, authorization/token endpoints as applicable, scopes, logout behavior, and environment-specific configuration.
- Trusted immutable subject and employee identifier fields/claims, issuer and audience expectations, identity-linking rules, claim signing/validation requirements, clock skew policy, and handling when employee ID is absent or changed.
- Approved callback/redirect/logout URLs, application origins, HTTPS/TLS and cookie domain policy, proxy/header trust configuration, production secret delivery/rotation, and allowed dev/test environments.
- MFA/step-up and re-authentication requirements for reviews, role changes, and Super Admin operations; session idle/absolute lifetimes and logout/session revocation expectations.
- Initial Super Admin identity verification, approval/operator procedure, additional-admin approval model, audit retention, and incident response owner.

### ClickHouse / employee data

- Approved host/database/schema/table/view and stable employee, Zone, Region, Store, and Reporting Manager keys; parameterized lookup query or approved API; read-only account provisioning, network/TLS, secret rotation, availability target, and rate limits.
- Exact employment status codes, employee key lifecycle/rehires, transfers, manager mapping, org hierarchy semantics, source update timestamp/watermark, and treatment of deleted/missing records.
- Full vs incremental daily sync method, allowed sync window, expected row volume, timeout/retry rules, reconciliation checks, failure notification/owner, and recovery criteria.
- Required freshness for login, ordinary requests, reviews, exports, role/scope changes, and Super Admin actions, including whether a direct verified lookup restores access after a failed scheduled sync.

### Business / governance

- Approved designation/hierarchy-to-standard-role mapping, Store Manager/ASM reviewer assignment and authorized store-scope mapping, and who approves mapping changes.
- Which roles are active in this release (including whether Zonal Trainer receives current Conversion read/report access), detailed permission keys, and which sensitive/additional roles require explicit assignment.
- HR Ops's future purpose/scope; exact policy for organization-wide access boundaries; whether Super Admin additions require a second approver.
- Data retention for identity links, minimal employee access projections, sessions, role history, sync logs, and audit events.

## Review gate and next stage

The standalone password/session foundation is implemented and tested, but
has not been approved as a complete production system. The
PeopleStrong/ClickHouse design remains a proposal. Review the IT
dependencies and unresolved policy choices before implementing those
integrations or treating standalone authentication as production-ready.
