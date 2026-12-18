# V-Mart Digital Conversion OJT

## Master Development & Deployment Roadmap

**Project:** V-Mart Digital Conversion OJT\
**Working approach:** One small, verifiable task at a time\
**Primary goal:** Deliver a secure, usable first production release as
soon as realistically possible, without unnecessary complexity.\
**Last roadmap update:** Stage 1.7B.13 — Automatic Employee Access, Role Recognition, Reviewer Routing & Organizational Dashboards

**Standalone release revision:** The first deployment will use
Super-Admin-managed employee records and manual OJT assignments in
MongoDB. A standalone password-authentication foundation is implemented;
role administration now uses standalone-compatible atomic document
updates. The Super Admin console provides real assignment status
aggregates, role controls, audit history, and filtered result exports.
Employee account creation, editing, activation/deactivation and
one-time initial-password setup are implemented and automated-test
verified; browser acceptance remains. Rule-driven manual assignments,
cycle snapshots, due dates, employee history and notifications are
implemented and automated-test verified. The two OJT rules are now
initialized in the approved local development database; the existing-
assignment migration, recurring job configuration, real reviewer
mapping and production deployment remain outstanding.
PeopleStrong SSO and ClickHouse synchronization are deferred until
after the standalone release. The application must not use development
mock identities in production.

------------------------------------------------------------------------

## How to use this file

This is the project's master checklist. Keep this file in the project
root as:

`D:\vmart_ojt_tool\DEVELOPMENT_ROADMAP.md`

Use it alongside the actual source code and `docs/PROGRESS.md`.

### Status legend

-   [ ] Not started
-   [x] Completed and verified
-   \[\~\] Partially complete
-   \[?\] Needs inspection / not yet verified
-   \[!\] Blocked by an external dependency or decision
-   \[-\] Deferred until after the first production release

**Important:** A task is only `[x]` when its acceptance criteria have
been checked. A code change or a successful build alone does not prove
that a complete business workflow works.

### Working rules

1.  Work on **one task or small subtask at a time**. Do not start the
    next task until the current task is tested and its result is
    recorded.
2.  Before coding, inspect the relevant existing files and explain what
    is already implemented. Do not recreate working features.
3.  Keep changes small. Preserve existing functionality and approved
    checklist wording.
4.  Use the simplest reliable design. Avoid introducing new frameworks,
    services, queues, microservices or database complexity unless a real
    requirement demands them.
5.  **MongoDB remains standalone. Do not introduce transactions or
    require a replica set.** For submission, use the established
    single-document atomic-update design where appropriate.
6.  Never expose, print, commit or paste real credentials, tokens,
    connection strings or employee personal data into prompts or
    reports.
7.  Do not invent PeopleStrong endpoints, SSO details, production
    servers, network access or IT approvals.
8.  The browser must not be trusted to decide employee identity,
    designation, permissions, score, result or approval status. The
    backend must validate these.
9.  Do not use real employee data for development tests unless
    specifically approved. Use synthetic test accounts and data.
10. Update this roadmap and `docs/PROGRESS.md` after each completed
    task. Record evidence: files changed, tests run, results and
    remaining issues.
11. Keep a backup or Git commit before significant changes. Do not
    commit `.env` or secrets.
12. If a task is blocked, record the exact question, owner/team needed
    and the next action. Continue with independent tasks where safe.

### Required update format after each task

At the start of each Copilot task, provide:

-   **Stage / Task**
-   **Completed**
-   **Currently working on**
-   **Next**
-   **Blocked / external dependencies**

At the end, report:

-   What changed and why
-   Exact files changed
-   Tests actually executed and their results
-   Manual verification steps for me
-   Whether the task acceptance criteria passed
-   Which checkboxes in this file and `docs/PROGRESS.md` should change

Copilot must not mark tasks complete without evidence. It should update
this file only for work actually completed and verified.

------------------------------------------------------------------------

# Part A --- Product scope and business rules

## A1. Initial release scope

The first release is the **Conversion OJT workflow**, not every possible
future Digital OJT feature.

It must support:

1.  Associates completing the **Conversion Champ OJT** checklist.
2.  Floor Managers completing the **FM Conversion Coach OJT** checklist.
3.  Saving and continuing a draft.
4.  Submitting a complete assessment.
5.  Backend-calculated score and Pass/Fail.
6.  Assessment attempt history.
7.  Store Manager / ASM review.
8.  Returning an assessment with mandatory remarks.
9.  Employee resubmission after return.
10. Review/approval history.
11. Employee eligibility and identity validation through approved
    company systems.
12. Role-based access and a usable admin/operational process.
13. Production deployment, monitoring and backup arrangements.

Anything not required for these workflows should be considered for a
later release, not automatically added to the initial scope.

## A2. Checklist and scoring rules

-   [x] Confirm the approved source workbook and final wording for both
    checklists.
-   [x] Conversion Champ OJT is for Associates.
-   [x] FM Conversion Coach OJT is for Floor Managers.
-   [x] Preserve the approved questions, sections and order.
-   [ ] Rating options are:
    -   Always = 2 marks
    -   Sometimes = 1 mark
    -   Never = 0 marks
-   [x] Every required question must have a valid response before
    submission.
-   [ ] Maximum marks = number of scored questions × 2, unless the
    approved template explicitly defines a different rule.
-   [x] Percentage = marks obtained ÷ maximum possible marks × 100.
-   [x] Pass = 80% or above.
-   [x] Fail = below 80%.
-   [x] Score and result are calculated by the backend, not accepted
    from the browser.
-   [x] The submitted snapshot stores the template version and the
    scoring result used for that attempt.
-   [x] Changing a future template version must not silently change the
    score of an older submission.

**Business decision to confirm:** whether every checklist item is
scored, or whether any informational / non-scored items exist. Do not
assume all items are scored until the approved workbook is checked.

## A3. Employee eligibility and access rules

-   [~] ClickHouse is the authoritative employee data source, subject to
    the approved integration design.
-   [x] Eligible employment statuses: `Active` and `On Notice Period`.
    Implemented in the lookup service and mocked tests.
-   [x] `Exited`, `Inactive`, blank, `None` and unknown statuses must
    not be treated as eligible.
-   [~] Employee identity must come from a verified authenticated
    session / trusted identity mapping.
-   [x] Do not trust an employee code, designation, manager, role or
    location sent only by the browser.
-   [x] Employee can access only their own assignment and submissions.
-   [x] Associate and Floor Manager checklist access must match the
    verified designation mapping.
-   [~] Store Manager / ASM review access must be limited to the
    employees and stores they are authorized to review.
-   [~] Super Admin access must be securely provisioned against a
    company-approved identity, not through a hard-coded production
    username/password. A one-time local bootstrap mechanism now exists,
    but V-Mart identity verification and production provisioning controls
    remain external/manual.

## A4. Workflow rules to confirm with the business

These must be checked against the approved BRD / stakeholder decisions
before implementation:

-   [~] Is an assessment assigned automatically or manually? Development
    fixtures seed assignments; production assignment administration is not implemented.
-   [~] Who assigns the checklist and when does the employee become
    eligible to start?
-   [ ] Is there a due date? Who can extend or reissue it?
-   [ ] Does a failed assessment go directly to review, or can the
    employee retry before review?
-   [ ] Can a reviewer approve a failed score, or must the employee
    resubmit?
-   [ ] Can a reviewer return an assessment more than once?
-   [ ] Is reviewer approval final, or is another approval level
    required?
-   [ ] What should happen when an employee changes store, designation
    or employment status during an active assignment?
-   [ ] What is the expected process for employees with no mapped Store
    Manager / ASM?
-   [ ] Are notifications required for the first release, and which
    channel is approved?

Do not invent answers. Record the business owner and decision date.

------------------------------------------------------------------------

# Part B --- Known project baseline (must be re-verified)

The following reflects previous development reports as of 14 December
2026. It is not a substitute for inspecting the current repository and
running the tests again.

## B1. Reported completed work

-   \[\~\] React + Vite frontend exists; verify current screens and
    actual API integration.
-   \[\~\] Node.js + Express backend exists; verify current routes and
    middleware.
-   \[\~\] MongoDB / Mongoose models exist for templates, assignments
    and legacy submissions.
-   [x] Standalone MongoDB was selected; no replica set or transaction
    requirement for the chosen submission design.
-   [x] Latest reported submission implementation uses one conditional
    atomic update to append a submission snapshot and change assignment
    status.
-   [x] Submission history is embedded in the assignment document for
    new submissions.
-   [x] Legacy `conversion_ojt_submissions` collection and records were
    left untouched by the change.
-   [x] Submission checks were reported for authentication, employee
    ownership, designation, template, allowed assignment state, CSRF and
    complete observations.
-   [x] Latest verified backend test result: 59 passed, 0 failed.
-   [x] Latest reported backend check passed.
-   [x] Latest reported frontend production build passed.
-   \[\~\] ClickHouse connection and employee lookup foundation were
    implemented; verify current code and live connectivity.
-   \[!\] Verified PeopleStrong identity mapping / SSO was not confirmed
    as implemented.
-   \[!\] Production hosting, production MongoDB, network access and
    company IT approvals were not confirmed.

## B2. Known collection names

-   `conversion_checklist_templates`
-   `conversion_ojt_assignments`
-   `conversion_ojt_submissions` (legacy collection; do not delete or
    casually repurpose)

The current design uses `conversion_ojt_assignments` as the
authoritative document for new submission history. Verify the actual
schema, indexes and compatibility before extending it.

------------------------------------------------------------------------

# Part C --- Development and deployment stages

## Stage 0 --- Repository audit and project baseline

**Priority:** Critical\
**Purpose:** Establish what actually exists before changing code.

-   [x] 0.1 Inspect repository structure and identify frontend, backend,
    tests, scripts and documentation.
-   [x] 0.2 Inspect the existing BRD, checklist workbooks and any
    approved requirement notes available in the project.
-   [x] 0.3 Trace frontend screens to backend APIs and database models.
-   [x] 0.4 Inspect authentication, authorization, CSRF and session
    handling.
-   [x] 0.5 Inspect MongoDB schemas, indexes and legacy data
    compatibility.
-   [x] 0.6 Inspect ClickHouse configuration and employee lookup service
    without exposing credentials or employee data.
-   [x] 0.7 Run the existing backend checks and tests.
-   [x] 0.8 Run the frontend production build.
-   [x] 0.9 Produce a requirements-vs-implementation matrix with
    Complete / Partial / Missing / Unverified.
-   [x] 0.10 Record a clean baseline in `docs/PROGRESS.md` and this
    roadmap.
-   [x] 0.11 Reconcile this roadmap and `docs/PROGRESS.md` with
    `docs/PROJECT_AUDIT_2026-12-14.md`.
-   [x] 0.12 Investigate and fix the failing backend tests.
    The test template helper now explicitly creates verified, scored
    templates; a separate regression test verifies unconfirmed templates
    remain fail-closed.

**Acceptance criteria:** We have a file-backed audit, actual test
results, known blockers and one agreed next task. No source files or
database data were changed during the audit.

## Stage 1 --- Confirm the minimum viable business workflow

**Priority:** Critical\
**Purpose:** Avoid building the wrong workflow.

-   [x] 1.1 Verify both approved checklist workbooks and their exact
    question wording.
-   [~] 1.2 Confirm scored vs non-scored items.
    All source items are currently configured as scored; formal business confirmation remains open.
-   [~] 1.3 Confirm assignment owner and assignment trigger.
    Development assignments are fixture-seeded; production assignment creation is not implemented.
-   [x] 1.4 Confirm who reviews Associate and Floor Manager submissions.
-   [~] 1.5 Confirm whether a failed score can be approved or must be
    returned.
-   [ ] 1.6 Confirm due dates, retry limits and reissue rules, if
    applicable.
-   [ ] 1.7 Confirm how manager/store mapping is sourced.
-   [ ] 1.8 Confirm the first-release notification requirement.
-   [ ] 1.9 Write down unresolved business questions and send them to
    the appropriate V-Mart owner.

**Acceptance criteria:** The first-release workflow has no unresolved
business rule that would change the implementation of submission,
scoring, review or employee access. Any non-critical question is
explicitly deferred and approved.

## Stage 2 --- Stabilize the existing application foundation

**Priority:** Critical\
**Purpose:** Make sure the current application starts reliably before
adding features.

-   [x] 2.1 Verify frontend and backend startup commands.
-   [x] 2.2 Verify environment-variable validation and safe startup
    failure messages.
-   [x] 2.3 Verify MongoDB connection and health check against the
    intended standalone database.
-   [~] 2.4 Verify API error responses and frontend error handling.
-   [~] 2.5 Verify that no production secrets or credentials are
    hard-coded or committed.
-   [~] 2.6 Verify CORS, cookie, session and CSRF configuration for
    local development and production modes.
-   [~] 2.7 Verify logs do not expose passwords, tokens or unnecessary
    employee information.
-   [~] 2.8 Add or correct only the minimum missing automated tests.
-   [ ] 2.9 Create a known-good Git commit / backup before further
    feature work.

**Acceptance criteria:** The application starts from documented
commands, connects to the intended standalone MongoDB, passes
checks/tests/build and has a recoverable code checkpoint.

## Stage 3 --- Checklist templates and employee checklist experience

**Priority:** Critical

-   [x] 3.1 Verify the two checklist templates in MongoDB against the
    approved workbook.
-   [x] 3.2 Verify designation-to-template mapping on the backend.
-   [x] 3.3 Verify the employee sees only their assigned checklist.
-   [x] 3.4 Verify sections, question order, instructions and rating
    choices.
-   [~] 3.5 Verify required responses and any non-scored items.
    Every source item is currently configured as scored; business confirmation remains required.
-   [x] 3.6 Verify the draft is saved to the correct employee
    assignment.
-   [x] 3.7 Verify an employee can leave and resume a draft.
-   [x] 3.8 Verify one employee cannot read or edit another employee's
    assignment.
-   [~] 3.9 Verify template version handling for an assignment already
    in progress.

**Acceptance criteria:** Test Associate and Floor Manager accounts see
the correct approved checklist, can save and resume drafts, and cannot
access another employee's records.

## Stage 4 --- Submission, scoring and Pass/Fail

**Priority:** Critical

### 4A. Submission foundation

-   [x] 4A.1 Use a single-document atomic update for the new submission
    path; no MongoDB transaction or replica set.
-   [x] 4A.2 Embed the new submission snapshot in the authoritative
    assignment document.
-   [x] 4A.3 Preserve the legacy `conversion_ojt_submissions`
    collection.
-   [x] 4A.4 Retain server-side authentication, ownership, permission,
    CSRF and response validation checks (reported and tested; re-verify
    in Stage 0).
-   [x] 4A.5 Test duplicate and concurrent submission protection
    (reported in latest test suite; re-run in Stage 0).
-   [x] 4A.6 Perform a real local MongoDB end-to-end submission using a
    synthetic test account.
-   [x] 4A.7 Verify failure handling and that a failed write does not
    show a false success to the employee.

### 4B. Scoring and result

-   [x] 4B.1 Inspect the current template schema to identify the
    authoritative scored items and maximum marks.
-   [x] 4B.2 Implement backend scoring using Always = 2, Sometimes = 1,
    Never = 0.
-   [x] 4B.3 Calculate the percentage using the approved maximum marks.
-   [x] 4B.4 Set Pass for scores \>= 80%; otherwise set Fail.
-   [x] 4B.5 Reject invalid ratings and incomplete required
    observations.
-   [x] 4B.6 Ignore or reject any score/result sent by the frontend;
    calculate it on the server.
-   [x] 4B.7 Store score, maximum marks, percentage, result, scoring
    rule/version and template version in the immutable submission
    snapshot.
-   [~] 4B.8 Add boundary tests: exactly 80%, just below 80%, zero,
    maximum and incomplete submission.
-   [~] 4B.9 Verify score and result in the UI after submission.

**Acceptance criteria:** An actual submission is stored once, has a
backend-calculated and reproducible score/result, and cannot be changed
by manipulating browser values. Boundary tests pass.

### Three failing test investigation — corrected in Task 0.12

The 3 current backend-test failures are **test-fixture configuration
failures**, not evidence that the review route or final scoring
implementation is defective.

Evidence:

- `scoredObservationCountConfirmed` is a required Boolean field in
  [backend/src/models/ConversionChecklistTemplate.js](backend/src/models/ConversionChecklistTemplate.js)
  and defaults to `false`.
- The production checklist seed sets
  `scoredObservationCountConfirmed: true` for both Associate and Floor
  Manager templates in
  [backend/src/data/conversionChecklistTemplates.js](backend/src/data/conversionChecklistTemplates.js).
- The test helper in
  [backend/test/auth.test.js](backend/test/auth.test.js) does not set this
  field when creating templates.
- The review route deliberately refuses scoring when the template field
  is not confirmed, so it returns HTTP 409 and does not complete approval.

Correction completed: the test template helper now sets
`scoredObservationCountConfirmed: true` because synthetic templates in
these review/scoring tests represent verified scored checklists.
An explicit regression test keeps templates with the flag set to `false`
blocked from final approval.

## Stage 5 --- Assessment history and legacy compatibility

**Priority:** Critical

-   [x] 5.1 Inspect the embedded `submissionHistory` schema and legacy
    submission schema.
-   [~] 5.2 Define one consistent history view model without deleting or
    rewriting legacy records.
-   [~] 5.3 Read new embedded attempts and legacy attempts safely.
-   [~] 5.4 Avoid duplicate attempts when displaying combined history.
-   [ ] 5.5 Display attempt number, date, template version, score/result
    and current status.
-   [ ] 5.6 Display reviewer remarks and review history when available.
-   [ ] 5.7 Restrict history access to the employee and authorized
    reviewers/admins.
-   [ ] 5.8 Test employees with no history, one attempt, multiple
    attempts and legacy-only history.

**Acceptance criteria:** Authorized users can see complete and correctly
ordered history, including legacy records, without changing or deleting
historical data.

## Stage 6 --- Store Manager / ASM review and return/resubmission

**Priority:** Critical

### 6A. Reviewer access and queue

-   [~] 6A.1 Confirm the approved reviewer role and employee-to-reviewer
    mapping.
-   [x] 6A.2 Implement or verify a reviewer queue for pending
    assessments.
-   [x] 6A.3 Restrict the queue to the reviewer's authorized store /
    employees.
-   [~] 6A.4 Show employee, designation, attempt, submission date, score
    and result.
-   [x] 6A.5 Allow the reviewer to open the submitted response snapshot.

### 6B. Review decisions

-   [x] 6B.1 Confirm permitted decisions: approve or return (and any
    additional approved decision).
-   [x] 6B.2 Implement approval with reviewer identity and timestamp.
-   [x] 6B.3 Implement return with mandatory reviewer remarks.
-   [x] 6B.4 Prevent unauthorized users from reviewing or approving.
-   [x] 6B.5 Prevent a review from being applied twice or to an outdated
    submission.
-   [x] 6B.6 Store review action, reviewer, timestamp and remarks in the
    authoritative history.
-   [x] 6B.7 Keep the original submitted response snapshot immutable.

### 6C. Employee resubmission

-   [x] 6C.1 Show returned status and reviewer remarks to the employee.
-   [x] 6C.2 Allow editing only after a valid return, according to the
    approved workflow.
-   [x] 6C.3 Preserve the earlier submitted attempt.
-   [x] 6C.4 Save a new draft/resubmission attempt without overwriting
    the old snapshot.
-   [x] 6C.5 Validate and submit the new attempt through the same secure
    submission path.
-   [~] 6C.6 Verify attempt numbering and history across multiple
    return/resubmit cycles.

**Acceptance criteria:** A reviewer can securely approve or return an
assessment. Returned assessments can be corrected and resubmitted. Every
attempt and review remains auditable.

## Stage 7 --- Assignment and operational administration

**Priority:** High for initial release

-   [x] 7.1 Confirm assignment ownership: Super Admin creates and
    monitors assignments; this does not grant reviewer authority.
-   [x] 7.2 Provide a Super-Admin-protected, paginated assignment list
    with employee search, designation/status filters and assigned/due
    dates in the results.
-   [x] 7.3 Assign an active employee to the checklist selected by the
    active rule and the employee's saved designation.
-   [x] 7.4 Prevent duplicate initial assignments and duplicate refresher
    cycles; preserve earlier completed cycles.
-   [x] 7.5 Display assignment status, result, cycle and refresher
    eligibility in the employee and admin workspaces.
-   [x] 7.6 Apply the seven-calendar-day due date and the configured
    three-calendar-month refresher interval.
-   [~] 7.7 Record assignment actor and audit assignment creation.
    Change/reissue actions and their history are not implemented because
    no approved reissue policy exists.
-   [x] 7.8 Display pending, overdue and completed assignment states;
    create employee due-soon and overdue notifications through scheduled
    processing.
-   [x] 7.9 Protect administrative endpoints with Super Admin
    authorization, CSRF on mutations, and audit assignment/rule changes.

**Acceptance criteria:** Authorized Super Admins can create and monitor
the agreed first-release assignments without direct database editing.
Configuration initialization, the existing-assignment cycle-index
migration and recurring job deployment still require explicit operator
action. Unneeded bulk-management and reissue features are deferred.

### Stage 7A --- Standalone authentication foundation (Stage 1 Task 1.2)

-   [x] Implement username/employee-code and password login using
    server-side scrypt password hashes; no plaintext password is stored.
-   [x] Create and validate opaque MongoDB-backed sessions; support
    logout, expiry, authorization-version checks and session cookies.
-   [x] Add generic credential failures, per-account repeated-failure
    throttling, audit events, CSRF and trusted-Origin checks.
-   [x] Add a one-time operator bootstrap command for the initial Super
    Admin; it has no public registration/bootstrap endpoint and refuses
    reuse after completion.
-   [x] Add standalone login, session restore and logout UI wiring; keep
    development mock authentication separate and unavailable in
    production.
-   [x] Verify automated login/session/bootstrap tests, backend checks
    and frontend production build.
-   [x] Browser-verify login, refresh persistence and logout against an
    isolated local test database.
-   [~] Verify production HTTPS/proxy configuration and repeat the
    browser flow against the V-Mart-approved deployment before real-user
    rollout.

**Status:** Implementation and automated test acceptance pass. This is
an authentication foundation, not a production-readiness claim: initial
account identity is not verified by PeopleStrong/ClickHouse, employee
account creation is not implemented, and deployment settings require IT
approval.

### Stage 7B --- Standalone-compatible role administration (Stage 1 Task 1.3)

-   [x] Grant roles by inserting one assignment document with its initial
    canonical history and audit event embedded in that same document.
-   [x] Revoke roles through a conditional single-document update that
    changes assignment status and appends canonical history/audit
    together; concurrent duplicate revocations cannot both succeed.
-   [x] Confirmed there is no in-place role/scope edit API; an
    administrator must revoke and then issue a new grant.
-   [x] Change L&D training permissions through a version-checked atomic
    `RoleDefinition` update that stores the new permissions, revision
    history and canonical audit events together.
-   [x] Retain the existing role-history and audit collections as
    projections; provide canonical embedded events when a projection
    write fails and expose projection/session-invalidation outcomes.
-   [x] Keep duplicate active assignments blocked by the existing unique
    partial index; keep Super Admin grants unavailable to application
    routes and deny all application revocations of Super Admin.
-   [x] Verify grant, revoke, permission changes, concurrent requests,
    failed writes and projection failures using standalone MongoDB;
    verify these role routes do not open MongoDB sessions.

**Status:** Implemented and verified on a standalone MongoDB test
instance. Each authorization mutation and its canonical event are atomic
within one MongoDB document. The event-collection projections and
session invalidation are separate follow-up writes, not a multi-document
atomic transaction. Projection failures are reported and canonical
history remains readable; a session-invalidation failure is reported,
while authorization continues to be derived from current role records.
L&D permission history is capped at 500 revisions and safely blocks
further changes until an archival process exists. The app does not
provide a Super Admin grant or revoke workflow; bootstrap/recovery
remains IT-controlled. Non-self organisational scopes still fail closed
until authoritative scope verification is configured.

### Stage 7C --- One-time local Super Admin transition (Stage 1 Task 1.3B)

-   [x] Add a separate, explicit-opt-in operator command; leave the
    initial `bootstrap:super-admin` safeguards unchanged.
-   [x] Restrict the command to development mode, standalone MongoDB,
    approved loopback hosts, and the exact local application database;
    reject the isolated test database and non-local/replica-set targets.
-   [x] Require standalone authentication to be enabled; require exactly
    one recognized development-mock Super Admin and reject unknown
    active Super Admin assignments or conflicting bootstrap state.
-   [x] Prompt for a new username/display name and a twice-entered hidden
    password; hash it using the existing scrypt implementation.
-   [x] Create a separate account and Super Admin assignment with
    canonical embedded history/audit and a resumable one-time marker.
-   [x] Preserve the mock account, its role assignment, old audit/history
    records and sessions. Do not disable mock authentication.
-   [x] Test target validation, separate login/account creation,
    duplicate/unknown-admin rejection, history preservation and retry
    after interruption using only the isolated authentication test DB.
-   [~] Execute the transition against the local application database
    only after approval and a restorable backup; the operator now reports
    successful account creation, but this follow-up did not inspect the
    database or verify login.

**Status:** The transition mechanism is implemented and verified; the
operator subsequently reported creating the separate local account. Its
database state and login were not verified in this follow-up. The command
does not prove a V-Mart employment identity and is not production
provisioning.

**Local steps pending at the Task 1.3B handoff; see Task 1.3E for the
later status:**

1. Make and verify a restorable backup of `vmart_digital_ojt` using the
   approved local/IT MongoDB backup procedure. Do not continue without a
   backup; no backup command or credential is invented here.
2. In the local backend environment, set `NODE_ENV=development`,
   `STANDALONE_AUTH_ENABLED=true`, and ensure `MONGODB_URI` targets only
   `localhost`, `127.0.0.1` or `::1` and database `vmart_digital_ojt`.
   Keep the existing mock-auth setting unchanged until standalone login
   is verified. For the development frontend login screen, set
   `VITE_AUTH_MODE=standalone`. These settings were not changed by this
   task.
3. From PowerShell, run:

       Set-Location 'D:\vmart_ojt_tool\backend'
       npm run transition:local-super-admin -- --confirm-local-super-admin-transition

   Choose a username and display name at the prompts; the username is
   normalized to uppercase. Enter and confirm the password only in the
   hidden terminal prompts. Use at least 12 characters. Never put the
   password in a command, file, chat, or log.
4. Sign in through the standalone login screen and verify the profile
   shows the new local account and Super Admin access. Do not disable
   mock authentication or revoke its sessions until this succeeds.

**Interruption and rollback:** The script does not use a MongoDB
transaction; each document write is atomic, not the whole process. If
interrupted, rerun only with the same username, display name and
password; it verifies existing partial records before resuming. A
completed marker refuses reruns. Never delete the marker, user, role
assignment or history by hand. If the command reports a conflict or the
credentials are unavailable, stop and get developer/DBA help. There is
no automatic rollback; use the pre-run backup only through the approved
restore procedure and account for any writes made after that backup.

### Task 1.3E --- Local standalone login CORS process verification

-   [x] Confirm the local configuration has
    `FRONTEND_ORIGIN=http://127.0.0.1:5178`,
    `STANDALONE_AUTH_ENABLED=true`, and `MOCK_AUTH_ENABLED=true`.
-   [x] Identify the previous listener as the backend launched from this
    project's `backend` directory. It started before `.env` was updated;
    its CORS behavior matched the old development fallback origin
    `http://127.0.0.1:5173`.
-   [x] Verify a credential-free `OPTIONS` preflight to
    `http://127.0.0.1:3000/api/auth/login` from origin
    `http://127.0.0.1:5178` returns HTTP 204 and the matching
    `Access-Control-Allow-Origin` header from the current backend.
-   [x] Keep mock authentication enabled; do not submit credentials or
    change application records.
-   [x] Restore the frontend listener on port 5178 and verify its HTTP
    response and standalone-auth configuration.

**Status:** The CORS issue is verified fixed on the current backend. The
previous listener exited during diagnosis; a new Node backend started
from this project's `backend` directory and the preflight succeeded. No
process was stopped or started by the CORS diagnostic. The frontend
server was subsequently restored in Task 1.3F; standalone login remains
unverified.

### Task 1.3F --- Restore and verify the frontend development server

-   [x] Inspect ports 5173, 5178 and 3000; identify the existing Vite
    process as belonging to this project's `frontend` directory.
-   [x] Replace only the stale Vite process on port 5173, which had
    started before the current `frontend/.env.local`; leave the backend
    and unrelated processes running.
-   [x] Start the existing `npm run dev` script from `frontend` with
    `--port 5178`; verify the page returns HTTP 200.
-   [x] Confirm `VITE_AUTH_MODE=standalone` and that the backend still
    returns HTTP 204 with the matching CORS origin.
-   [x] Do not attempt login or change authentication settings.

**Status:** Frontend Vite is responding on port 5178 (PID 25940 during
verification). The backend remains active on port 3000 (PID 11372 during
verification). No source files, environment settings or database records
were changed. Standalone login has not been attempted.

## Stage 8 --- PeopleStrong identity and ClickHouse verification

**Priority:** Deferred until after the first standalone release

### 8A. ClickHouse verification

-   [~] 8A.1 Re-verify the ClickHouse connection using environment
    configuration.
-   [x] 8A.2 Verify the employee lookup uses parameterized queries and a
    limited, approved field list.
-   [x] 8A.3 Verify duplicate, missing and invalid employee-code cases
    fail safely.
-   [x] 8A.4 Verify only Active and On Notice Period statuses are
    eligible.
-   [x] 8A.5 Verify Exited, Inactive, blank, None and unknown statuses
    are blocked.
-   [~] 8A.6 Verify designation and organizational attributes used for
    authorization are current and mapped correctly.
-   [~] 8A.7 Verify ClickHouse outages fail closed for access decisions
    where employee eligibility cannot be established.
-   [x] 8A.8 Avoid logging employee records or sensitive query
    parameters.

### 8B. Trusted identity mapping / SSO

-   [!] 8B.1 Obtain the official PeopleStrong SSO/API integration
    documentation from the authorized PeopleStrong/V-Mart IT team.
-   [!] 8B.2 Confirm the identity claim that reliably maps a signed-in
    person to `EMP_CODE`.
-   [!] 8B.3 Confirm issuer, audience, signature/key validation, expiry
    and allowed redirect/callback URLs.
-   [ ] 8B.4 Implement only the approved SSO flow; do not invent
    endpoints or accept unsigned browser identity.
-   [ ] 8B.5 Map the verified identity to the ClickHouse employee record
    on the backend.
-   [ ] 8B.6 Derive employee code, designation, status and organization
    scope from trusted server-side sources.
-   [~] 8B.7 Provision the initial Super Admin against a verified
    identity and explicit authorization.
-   [ ] 8B.8 Test valid, expired, invalid, unmapped and ineligible
    identities.
-   [~] 8B.9 Confirm logout, session expiry and account changes behave
    correctly.

**Acceptance criteria:** A real approved identity flow maps the
signed-in user to the correct eligible employee record. No production
access depends on a browser-supplied employee code or mock identity.

**Deferred external dependency:** PeopleStrong and V-Mart IT must provide
the approved integration details, test environment and required access.
They are not blockers for the standalone Super-Admin/manual-assignment
release.

## Stage 9 --- Security, privacy and production hardening

**Priority:** Critical before production

-   [~] 9.1 Review authentication, session cookies, session expiry and
    logout.
-   [~] 9.2 Review authorization for every employee, reviewer and admin
    API.
-   [x] 9.3 Review CSRF protection for state-changing browser requests.
-   [~] 9.4 Review CORS allowlist and production frontend origin.
-   [ ] 9.5 Enforce HTTPS at the production hosting layer.
-   [x] 9.6 Validate all API inputs and limit request sizes.
-   [~] 9.7 Ensure secrets are supplied through protected
    environment/secret configuration.
-   [ ] 9.8 Ensure `.env` is excluded from Git and provide a safe
    `.env.example` with placeholder values only.
-   [ ] 9.9 Review dependency vulnerabilities and remove unused
    dependencies where safe.
-   [ ] 9.10 Ensure logs avoid credentials, tokens and unnecessary
    employee personal data.
-   [ ] 9.11 Review error messages so internal stack traces are not
    exposed to users.
-   [ ] 9.12 Verify database account permissions follow least privilege.
-   [ ] 9.13 Confirm backup schedule, retention and restore procedure
    with the database owner.
-   [ ] 9.14 Confirm audit records for submission, review, assignment
    and admin actions.
-   [ ] 9.15 Run a role-based access and basic security test checklist.

**Acceptance criteria:** No known critical security issue remains;
production configuration is reviewed; backup and recovery
responsibilities are documented.

## Stage 10 --- End-to-end business acceptance testing

**Priority:** Critical

Test with synthetic accounts and approved test environments.

-   [~] 10.1 Associate: sign in, view correct checklist, save draft,
    resume and submit.
-   [~] 10.2 Floor Manager: sign in, view correct checklist, save draft,
    resume and submit.
-   [x] 10.3 Verify wrong designation cannot access the other checklist.
-   [x] 10.4 Verify incomplete and invalid submissions are rejected.
-   [~] 10.5 Verify scoring and the 80% boundary.
    Implementation exists and the test fixture now represents confirmed
    scored observations; boundary and fail-safe behavior are covered.
-   [x] 10.6 Verify duplicate and concurrent submissions.
-   [~] 10.7 Verify history and legacy compatibility.
-   [~] 10.8 Reviewer: see only authorized employees and review a
    submission.
-   [~] 10.9 Reviewer: approve an assessment.
-   [x] 10.10 Reviewer: return an assessment with mandatory remarks.
-   [x] 10.11 Employee: see remarks, edit and resubmit.
-   [~] 10.12 Verify all attempts and review actions remain in history.
-   [~] 10.13 Verify ineligible and unmapped employees are blocked.
-   [x] 10.14 Verify expired or invalid sessions cannot access protected
    APIs.
-   [ ] 10.15 Verify the UI handles backend/network/database failures
    clearly.
-   [ ] 10.16 Complete business-owner acceptance and record sign-off.

**Acceptance criteria:** All critical end-to-end scenarios pass, defects
are triaged, and the business owner accepts the first-release workflow.

## Stage 11 --- Production environment and deployment

**Priority:** Critical; requires V-Mart IT coordination

### 11A. Hosting and infrastructure decisions

-   [ ] 11.1 Confirm the approved hosting environment and owner.
-   [ ] 11.2 Confirm whether frontend and backend will be hosted
    together or separately.
-   [ ] 11.3 Confirm production domain, DNS and HTTPS certificate
    ownership.
-   [ ] 11.4 Confirm production MongoDB host, database name,
    authentication and network allowlists.
-   [ ] 11.5 Confirm production ClickHouse network access and read-only
    account.
-   [ ] 11.6 Confirm PeopleStrong production SSO registration and
    callback URLs.
-   [ ] 11.7 Confirm environment-variable/secret management process.
-   [ ] 11.8 Confirm backup, monitoring and support ownership.

### 11B. Deployment preparation

-   [~] 11.9 Create production environment configuration using
    placeholders only in documentation.
-   [~] 11.10 Verify production build and backend start commands.
-   [ ] 11.11 Configure frontend API base URL and backend CORS/session
    settings.
-   [ ] 11.12 Verify database indexes and any required safe
    initialization steps.
-   [ ] 11.13 Confirm there is no destructive seed/reset script in the
    production start path.
-   [ ] 11.14 Prepare a deployment and rollback checklist.
-   [ ] 11.15 Deploy to an approved staging environment first, if
    available.
-   [ ] 11.16 Run smoke tests against staging.
-   [ ] 11.17 Obtain required IT/security/business approval.
-   [ ] 11.18 Deploy production release.
-   [ ] 11.19 Run production smoke tests using approved test accounts.
-   [ ] 11.20 Confirm monitoring, backups and incident contact.

**Acceptance criteria:** The app is accessible through the approved
company URL, uses production services and verified SSO, passes smoke
tests, and has a documented rollback/support process.

## Stage 12 --- Post-deployment stabilization and improvements

**Priority:** Later / after first release unless business-critical

-   [-] 12.1 Monitor errors, response times and user feedback.
-   [-] 12.2 Fix production defects based on priority.
-   [-] 12.3 Improve dashboards and operational reports.
-   [-] 12.4 Add notifications if not included in the first release.
-   [-] 12.5 Add bulk assignment or reissue features if required.
-   [-] 12.6 Improve analytics and completion reporting.
-   [-] 12.7 Add additional OJT designations/checklists after the
    Conversion OJT workflow is stable.
-   [-] 12.8 Review backup restore test and operational runbook.
-   [-] 12.9 Plan future modules only after confirming business value.

**Acceptance criteria:** The first release is stable, support ownership
is clear and improvements are prioritized using real usage and business
feedback.

------------------------------------------------------------------------

# Part D --- Deployment release gate

Do not call the application production-ready until every applicable
Critical item below is checked.

## Minimum production release checklist

-   [~] Approved first-release workflow and checklist content confirmed.
-   [~] Associate checklist flow tested end to end.
-   [~] Floor Manager checklist flow tested end to end.
-   [x] Draft save/resume tested in development.
-   [x] Submission tested against isolated local standalone MongoDB.
-   [x] Backend scoring and Pass/Fail tested, including exactly 80%.
-   [~] Assessment history verified, including legacy compatibility
    where required.
-   [~] Reviewer approval and return/resubmission tested, if these are
    in first-release scope.
-   [-] PeopleStrong identity/SSO integration is deferred until after
    the standalone release.
-   [-] ClickHouse synchronization and employee-authority integration is
    deferred until after the standalone release.
-   [x] Role-based access tested with multiple development synthetic roles.
-   [ ] No known critical security issue remains.
-   [ ] Production secrets and configuration are secured.
-   [ ] Production MongoDB, ClickHouse and hosting are approved and
    reachable.
-   [ ] HTTPS and production domain are configured.
-   [ ] Backup and recovery owner/process confirmed.
-   [ ] Staging or equivalent pre-production smoke test passed.
-   [ ] Business and IT sign-off obtained.
-   [ ] Rollback and support contact documented.

**Release rule:** If a Critical item is blocked by an external team,
show it as `[!]` and name the owner. Do not disguise it as completed.
The project may use a formally approved limited pilot if the business
and IT owners explicitly accept the reduced scope and risks.

------------------------------------------------------------------------

# Part E --- Progress dashboard

Update this section after each verified task.

  -----------------------------------------------------------------------
  Area                    Status                  Evidence / notes
  ----------------------- ----------------------- -----------------------
  Repository audit        \[x\]                   PROJECT_AUDIT
                                                  2026-12-14 reconciled

  Business workflow       \[?\]                   Confirm against
  confirmation                                    approved BRD /
                                                  stakeholders

  Application foundation  \[~\]                   Development startup,
                                                  health and standalone
                                                  MongoDB verified

  Checklist templates and \[x\]                   Both templates and
  UI                                              development checklist UI
                                                  implemented

  Draft save/resume       \[x\]                   Server persistence
                                                  implemented; production
                                                  identity/E2E remains unverified

  Submission path         \[x\]                   Standalone atomic
                                                  conditional update;
                                                  automated local DB tests

  Scoring and Pass/Fail   \[x\]                   Server logic and
                                                  fail-safe fixture guard
                                                  verified; current backend
                                                  suite passes 101/101

  Standalone role         \[x\]                   Atomic single-document
  administration                                  grant/revoke/permission
                                                  writes; standalone tests
                                                  pass; projections and
                                                  session invalidation are
                                                  separate follow-up writes

  Assessment history      \[~\]                   Embedded and legacy
                                                  storage verified; employee
                                                  history UI is paginated;
                                                  consolidated reporting
                                                  remains incomplete

  Reviewer workflow       \[~\]                   Development L1/L2
                                                  implemented; real hierarchy
                                                  not mapped

  Return/resubmission     \[x\]                   Development API/UI
                                                  and attempt history
                                                  implemented

  Assignment              \[~\]                   Rule-driven assignment
  administration                                  and monitoring implemented;
                                                  local configuration,
                                                  cycle-index migration,
                                                  scheduled processing and
                                                  production hierarchy remain

  ClickHouse employee     \[\~\]                  Lookup foundation and
  verification                                    mocked tests; live
                                                  production verification incomplete

  PeopleStrong            \[-\]                   Deferred until after
  identity/SSO                                    standalone release

  Security hardening      \[~\]                   Standalone password login,
                                                  secure cookie flags,
                                                  CSRF/Origin and auth tests
                                                  verified; deployment review
                                                  remains

  End-to-end acceptance   \[~\]                   Auth login/refresh/logout
                                                  browser-tested locally;
                                                  business workflow/UAT still
                                                  remains

  Standalone Super Admin  \[~\]                   Transition script and
  and account management                          isolated tests pass; the
                                                  operator reports the
                                                  local account created and
                                                  login works; this task did
                                                  not re-test it. Dashboard,
                                                  role controls, audit,
                                                  reports, employee
                                                  onboarding, assignment
                                                  management and monitoring
                                                  are implemented; browser
                                                  acceptance remains

  Production              \[!\]                   Hosting, MongoDB,
  infrastructure                                  DNS/HTTPS and sign-off
                                                  decisions required

  Production deployment   \[~\]                   Standalone authentication
                                                  and employee onboarding
                                                  implemented; local OJT
                                                  initialization, production
                                                  scheduling and hosting
                                                  setup remain
  -----------------------------------------------------------------------

## Stage 1 Task 1.4 — Super Admin administration interface (partial)

**Status:** Partially implemented. This does not complete the full
Super Admin administration scope.

- [x] Inspect existing routes, role controls, OJT flows, models, reports,
  authentication design and navigation before changing code.
- [x] Add permission-protected, real dashboard aggregates for active
  application accounts, assignment states, review levels and latest
  approved Pass/Fail outcomes; support the existing Associate/Floor
  Manager designation filter.
- [x] Keep "active application accounts" distinct from an authoritative
  employee count. Show the employee count as unavailable because no
  authoritative employee directory is configured.
- [x] At the original dashboard slice, keep overdue counts unavailable
  rather than showing a guessed zero. Stage 1.5 now stores due dates and
  exposes computed overdue assignment status in the OJT monitor.
- [x] Expose current role assignments through a safe, permission-protected
  projection; connect the existing audited self-scope grant/revoke and
  L&D permission APIs to the interface. Preserve Super Admin grant and
  revoke protections and CSRF checks.
- [x] Add paginated audit-history viewing, and add filters plus CSV
  download for existing organisation Pass/Fail report records.
- [x] Hide existing navigation entries that led only to generic
  placeholders. Stage 1.5 subsequently added the implemented OJT
  Configuration & Assignments page.
- [x] Implement employee application-account creation, permitted profile
  editing, activation/deactivation and secure initial-password setup
  (Stage 1 Task 1.4A).
- [x] Implement rule-driven manual OJT assignment creation, stored due
  dates, cycle snapshots, and Super Admin assignment monitoring without
  granting reviewer authority (Stage 1 Task 1.5).
- [~] Implement assignment correction/reissue history and read-only
  reviewer decision details. Reissue policy and authoritative reviewer
  mapping are not approved or implemented.
- [~] Provide employee-wise assignment/status and overdue visibility.
  Store-wise reporting and production-hierarchy filters remain blocked
  on authoritative store and reviewer mapping.

**Audit evidence and limitations:** `AppUser` contains application
identity, display name, designation and active/disabled status; it has no
store or reporting-manager fields, and the employee key is also the
standalone login name. Employee onboarding uses only those existing
identity fields. The model stores optional setup-token hash and expiry
fields; existing accounts without them remain valid. Stage 1.5 adds
MongoDB rule and employee-notification collections and extends assignment
records with due dates, cycle IDs, immutable rule/checklist snapshots and
refresher metadata. Existing installations may retain the prior unique
employee-key index and require the separately confirmed cycle-index
migration before multiple cycles can be stored. No transaction or
replica-set requirement was introduced. The current review-routing
foundation uses synthetic development hierarchy, not verified production
manager mapping; store-wise reporting and reviewer selection remain
unavailable.

**Verification:** See Stage 1 Task 1.4A below for the employee
management and onboarding test results. The earlier Stage 1.4 console
slice passed backend checks/tests and frontend tests/build. Full
frontend lint has pre-existing effect-pattern errors in unchanged
`ChecklistMaster.jsx`, `ConversionApprovals.jsx`,
`ConversionDashboard.jsx`, and `MyConversionOjt.jsx`, plus two warnings
in `MyConversionOjt.jsx`. No browser Super Admin login or
application-database inspection was performed for the earlier console
slice.

## Stage 1 Task 1.4A — Employee Management and secure onboarding

**Status:** Implemented and automated-test verified. Manual browser
acceptance and approved out-of-band link delivery remain operator tasks.

- [x] Add a searchable, paginated account table with employee identifier
  (also the login name), employee name, designation, status and creation
  date; support designation and status filters.
- [x] Add Super-Admin-protected employee account creation, detail viewing,
  permitted profile editing, activation/deactivation, and paginated
  account history.
- [x] Issue 256-bit random, one-use setup tokens; store only their
  SHA-256 hash and 24-hour expiry; allow replacement links only before a
  password is configured.
- [x] Add trusted-origin, rate-limited token verification and password
  setup using the existing scrypt password policy; atomically consume
  tokens and prevent reuse or expired-token setup.
- [x] Invalidate active sessions and increment authorization versions on
  status changes. Prevent self-deactivation and protect every active
  Super Admin account from this interface.
- [x] Audit account creation, profile changes, link issuance, password
  setup and status changes without recording password or token values.
- [x] Assign the verified self-scoped workspace role for Associate and
  Floor Manager accounts during onboarding. No reviewer authority or
  organisational scope is added; unsupported designations are rejected.
- [x] Keep PeopleStrong, email/SMS delivery, employee code validation,
  store/location and manager relationships out of scope until approved
  sources and rules are supplied.

**Compatibility:** The `app_users` collection receives two optional
fields (`setupTokenHash`, `setupTokenExpiresAt`) and a sparse unique
index on the token hash. Existing records remain readable without a
backfill. No account data was changed in the application database; tests
used the isolated `vmart_digital_ojt_auth_test` standalone database.
Deployment must confirm the new index is present before onboarding is
opened to users.

**Verification:** Backend `npm run check` passed. Backend tests passed
**84/84**. Frontend tests passed **4/4**. ESLint passed on changed
frontend JavaScript/JSX files. Frontend production build passed. No
browser-based account creation or employee password setup was performed;
do not yet represent the workflow as business-user accepted.

## Stage 1 Task 1.4B — Employee login access-denied correction

**Status:** Root cause verified; onboarding role correction implemented
and automated-test verified. The existing incomplete synthetic account
was inspected read-only and still needs a one-time self-role assignment
by a Super Admin. Browser login was not repeated.

- [x] Inspect the latest synthetic account without exposing credentials:
  the account was active, had a password hash, and its setup token was
  consumed. Audit history confirmed successful initial password setup
  and successful standalone login.
- [x] Confirm the denial point from audit history: `/api/auth/me` lacked
  `profile.read.self` and `/api/auth/access` lacked `roles.read.self`.
  The account had no role assignments. Session creation was successful;
  role authorization, not password verification or session restoration,
  prevented the workspace from loading.
- [x] Automatically assign `associate` at self scope to Associate
  accounts and `floor-manager` at self scope to Floor Manager accounts.
  Other designations are rejected until a verified basic-role mapping
  exists. The assignment is recorded in canonical role history and audit
  projections.
- [x] Filter scope-bound permissions by the assignment scope. A
  self-scoped Floor Manager receives employee workspace permissions but
  not store-review permissions or reviewer navigation. Store-review
  permissions remain dependent on a separately authorized store scope.
- [x] Prevent revocation of an active employee's last valid workspace
  role and reject edits that would make a mapped designation conflict
  with its workspace role. Missing-role errors after a valid login now
  direct the user to an administrator without exposing backend details.
- [x] Preserve Super Admin and ordinary API authorization; no role,
  schema, dependency, or application account data was changed in the
  live database during diagnosis.

**Existing-account repair:** Accounts created before this correction
remain unchanged. In Employee Management, select the incomplete active
account, assign its matching self-scoped role (`Associate` → `associate`,
or `Floor Manager` → `floor-manager`), and provide an audit reason. Do
not grant store/reviewer scope as part of this repair.

**Verification:** Backend checks passed. Backend tests passed **86/86**
against the isolated standalone test database. Frontend tests passed
**5/5**, targeted ESLint passed, and the production build passed. The
live account's state and audit records were read only; browser login and
session restoration remain operator acceptance steps.

## Stage 1 Task 1.5 — Rule-driven OJT assignments and employee workspace

**Status:** Implemented and automated-test verified. Associate and Floor
Manager rule templates were initialized in local development database
`vmart_digital_ojt` on 15 Dec 2026. The assignment-cycle index migration,
recurring job deployment and authenticated business browser acceptance
have not been performed.

- [x] Add versioned MongoDB OJT rule templates for the existing Associate
  and Floor Manager checklists. Rule templates hold effective dates,
  scoring, seven-calendar-day assignment duration and a
  three-calendar-month refresher interval. Admins can inspect and
  activate/deactivate rules; checklist content remains read-only.
- [x] Create Super-Admin-protected initial/refresher assignments. The
  backend derives designation and checklist from the employee account
  and active rule, rejects duplicate cycles, and snapshots the checklist
  and rule so later edits do not change existing assignments.
- [x] Store assignment dates, cycle identity, completion and refresher
  eligibility. Refresher cycles require a prior approved Pass and the
  eligibility date; calendar-month arithmetic clamps to the last valid
  day of the month.
- [x] Add a self-scoped employee dashboard, paginated assignment history
  and paginated in-app notifications. Assignment, review, due-soon and
  overdue events remain scoped to the owning employee.
- [x] Add paginated Super Admin assignment monitoring with search and
  designation/status filters. The interface does not assign reviewers
  or grant Super Admin approval authority.
- [x] Add idempotent scheduled-work processing for eligible refreshers
  and due notifications. Due-soon notifications use a 24-hour window;
  recurring execution is not configured by this code change.
- [x] Preserve standalone MongoDB operation. The assignment workflow
  uses conditional/single-document updates; no transaction, replica-set
  requirement, new dependency or legacy
  `conversion_ojt_submissions` change was introduced.

**Database initialization — completed locally:** The guarded command
below was run against the approved local development database
`vmart_digital_ojt`. It reported the two existing checklists as
`alreadyExisting` and created exactly `conversion-associate` and
`conversion-floor-manager` version 1. Both rules are active and reference
their matching published checklist. The initializer's insert-only path
does not update or delete existing checklist documents. The checklist
confirmation flag remains `false` for both records; this operation did
not assert business confirmation.

At initializer verification (before the later cycle migration), pre/post
checks found 2 checklist documents, 4 assignment documents, all 4
assignments still without cycle IDs, and 0 employee notifications.
Assignment indexes were unchanged; the old unique employee-only index
and the new partial employee/cycle index both remained.
Mongoose automatic index creation was disabled for this invocation; the
initializer's explicit checklist/rule index calls found the existing
indexes, and before/after index names matched. No employee assignment,
assignment migration, notification or refresher processing was run.

The guarded command remains restricted to a non-test, loopback MongoDB
database in development mode:

```powershell
npm run seed:conversion-checklists -- --confirm-ojt-config-initialization --database-name=<exact-target-database>
```

**Existing-assignment migration — completed locally (2026-12-15):** The
exact command below was run after the live preflight matched the audited
development target and four-record baseline. It backfilled all 4
assignments with stable `legacy:<assignment-id>` cycle IDs. Post-run
read-only verification confirmed 4 assignments, no missing IDs or
duplicate employee/cycle pairs, and the expected cycle ID for every
original assignment. Assignment IDs, employee keys, statuses, checklist
references, all other assignment fields (including embedded submission
and review history, scores, remarks and timestamps) remained unchanged.
Rule and checklist counts remained 2 each; notifications remained 0 and
application collection counts were unchanged.

Before migration, indexes included the unique `employeeKey_1` index and
the unique partial `employeeKey_1_cycleId_1` index. After verification of
the backfill and compound index, the script removed `employeeKey_1`.
Post-run verification confirmed the compound index has ordered keys
`employeeKey: 1, cycleId: 1`, is unique, and has partial filter
`{ cycleId: { $type: "string" } }`. The migration changed no rule-template
references on assignments. The pre/post data comparison was held in
memory; no snapshot file was saved.

The migration requires
`NODE_ENV=development`, a loopback MongoDB host, the exact configured
database `vmart_digital_ojt`, and the explicit confirmation flag. It
preflights duplicate employee/cycle values, assigns each missing cycle a
stable `legacy:<assignment-id>` value using conditional updates, checks
that each update matched exactly one record, and re-reads assignments to
verify cycle IDs plus unchanged assignment IDs and employee keys. It then
creates or recognizes the expected employee/cycle unique index and
verifies its ordered keys, uniqueness and partial filter before dropping
the old unique employee-only index. A failure before that point retains
the old index. The migration changes only the cycle ID field; it does not
recreate assignments or rewrite submission/review history. It can resume
after a partial backfill and recognizes an already-correct index.

```powershell
npm run migrate:ojt-assignment-cycles -- --confirm-cycle-index-migration --database-name=vmart_digital_ojt
```

**Scheduled processing:** The protected Super Admin button can manually
run the same due-work processing. The operator command below can create
refresher assignment and notification records. No recurring server
scheduler or production job has been configured.

```powershell
npm run process:ojt-scheduled-work -- --confirm-ojt-scheduled-processing --database-name=<exact-target-database>
```

**Limitations:** Production reviewer/store mapping remains unavailable;
submissions still depend on the existing verified reviewer mapping.
Store-wise reporting, assignment correction/reissue policy, recurring
job deployment, production configuration and real-employee acceptance
remain incomplete. The older synthetic account still needs its
self-scoped role repair before its browser login acceptance.

**Verification:** Backend `npm run check` passed. Backend tests passed
**101/101**; the authentication/workflow suite uses the isolated
`vmart_digital_ojt_auth_test` standalone database, and migration safeguard
tests use in-memory collection fakes without connecting to MongoDB.
After the migration, `npm run check` passed again and the focused
migration safeguard tests passed **9/9**; `git diff --check` passed.
Frontend tests passed **5/5**. Targeted ESLint passed on changed
JavaScript/JSX files. The frontend production build passed. The
unauthenticated sign-in page rendered at `http://127.0.0.1:5178/`; no
account was used and no authenticated browser workflow was tested.

## Stage 1 Task 1.6A — Employee workflow acceptance

**Status:** Verified against the isolated `vmart_digital_ojt_auth_test`
database with synthetic Associate, Floor Manager, and no-assignment
accounts. Stage 1.6B (manager L1/L2 review) is not started.

**Submission bug fix:** Rule-created assignments now submit with the real
assignment template reference and embedded checklist snapshot. Associate
(17 observations) and Floor Manager (26 observations) submissions each
persisted one attempt with the matching template ID, snapshot version,
correct response count, and review level `L1`. Editing or resubmitting a
submitted checklist returned `409` with no duplicate attempt.

**Acceptance results:**

| Scenario | Evidence | Result |
| --- | --- | --- |
| A — Associate workflow | Fresh cycle: draft, logout/sign-in restore, submit, read-only, 17-item history, notifications (browser 9/9); existing submission dashboard/history checks | Pass |
| B — Floor Manager workflow | 26-item checklist, draft save/restore, submit, read-only, history, scoped notifications, mark-as-read (browser all checks) | Pass |
| C — No-assignment employee | Dashboard/checklist/history/notification empty states, zero counts, no admin navigation (browser 5/5) | Pass |
| D — Isolation and authorization | Cross-employee notification `404`, empty-employee isolation, admin/reviewer/template/report APIs `403`, invalid/expired sessions `401`, CSRF missing `403` (API 9/9) | Pass |
| E — Notifications | Private to the assigned employee, two events per workflow, unread counts, idempotent mark-as-read | Pass |

**Defect fixed:** History pagination was rendered inside every attempt
section and inside collapsed assignment cards. It now renders once after
the history list, including for assignments without attempts. A static
placement regression test (`frontend/test/employeeHistory.test.js`) guards
the contract. Single-page history was re-verified in the browser; a 25+
assignment multi-page dataset was not created.

**Limitation:** Submission reviewer routing still comes from the approved
mock identity catalog. A synthetic account outside that catalog received
the intended `503` reviewer-mapping error. Authoritative store/reviewer
mapping remains required for real-employee rollout and Stage 1.6B.

**Validation:** Backend tests passed **102/102** using the separate
`vmart_digital_ojt_auth_test_run` database via the new `TEST_MONGODB_URI`
guard; `npm run check` and `git diff --check` passed. Frontend tests passed
**6/6**, the production build passed, and targeted ESLint passed. Full
frontend ESLint still reports two pre-existing errors in
`ChecklistMaster.jsx` and `ConversionApprovals.jsx`, which were not
modified. Synthetic credentials were reset only in the isolated database;
no main-database, real-account, or production changes were made.
Notifications remain in-app only.

**Next:** Stage 1.6B — manager L1/L2 review and approval acceptance.

## Stage 1 Task 1.6B — Reviewer workspace (synthetic acceptance)

**Status:** Implemented and automated-test verified against the isolated
`vmart_digital_ojt_auth_test` database. Real-store reviewer rollout is
blocked by missing real reviewer/store data (see Limitations); this section
must not be read as real-store readiness.

**Workspace:** Floor Manager navigation exposes **Associate Observations**
(L1 Associate queue). Store Manager / ASM originally received **Final
Approvals** and **Floor Manager Reviews**; Stage 1.6C Task 3 superseded this
with one **OJT Approvals** entry containing two tabs. The generic `Pending
Approvals` and read-only `Associate Observation` tabs were replaced. A
single `ConversionApprovals` component serves every queue through a `queue`
prop.

**Backend:**

- Reviewer queues are listed by the authenticated employee's
  `currentReviewerEmployeeKey` and optional queue level/designation. Queue
  listing no longer depends on a store-scoped grant.
- Review decisions are authorized by the review-chain snapshot recorded with
  the submitted attempt, the current level, the
  `conversion.review.store` permission, and the self-review prohibition.
  Store scope alone cannot authorize a decision, and L2 cannot act before L1
  because the chain has not advanced.
- L2 queue items include the L1 reviewer, decision, comment, and timestamp.
- Reviewer resolution reads `AppUser.homeStoreKey` and active store-scoped
  role assignments plus active role-definition permissions. Exactly one
  active reviewer is required per level; missing or ambiguous mappings
  return no chain and block submission with `503`. Fixture reviewer mapping
  is used only when development mock authentication is enabled and is never
  reached under standalone/production authentication.
- Review approvals/returns are audited (`review_approved`,
  `review_returned`); denied self-review writes `self_approval_denied`.
  Existing employee notifications are preserved.

**Acceptance results (automated HTTP):**

| Scenario | Result |
| --- | --- |
| 17-observation Associate submission and full L1 observation view | Pass |
| Assigned Floor Manager sees submission; unassigned Floor Manager gets empty queue and `404` | Pass |
| L1 approval routes to the correct L2 Store Manager queue | Pass |
| L2 queue empty and `404` before L1 approval | Pass |
| Assigned Store Manager final approval completes the assignment | Pass |
| Employee sees status, feedback, final `Pass`, percentage, and both decisions after re-login | Pass |
| L1/L2 return requires a comment, creates employee notification, and does not advance | Pass |
| Self-approval rejected even with reviewer permission and an injected chain step | Pass |
| Reviewer chain resolves from DB role assignments; ambiguity blocks routing | Pass |
| Queue and result state survive a fresh sign-in | Pass |

**Defect fixed:** The earlier reviewer queue and review action depended on
store-scope membership rather than the assigned reviewer identity. The new
authorization requires the review-chain employee, and the queue filter no
longer hides chain-assigned reviews behind a store grant.

**Limitations (real-store blockers):**

- Real employees have no `homeStoreKey` account mapping and no real
  store-scoped Floor Manager / Store Manager role assignments. Real
  submissions therefore remain blocked with the `503` reviewer-mapping
  error until an approved store mapping and reviewer directory exist.
  ClickHouse `L1_CODE` / `L2_CODE` values were not assumed to be employee
  codes.
- The main-database Associate template still has
  `scoredObservationCountConfirmed=false`; final approval remains blocked
  independently. It was not changed.
- No browser acceptance of the reviewer workspace was run; UI coverage is
  limited to the frontend build, navigation tests, and lint.

**Validation:** Backend tests passed **107/107**; the
authentication/workflow suite passed **80/80** with five new reviewer tests.
Frontend tests passed **7/7**, the production build passed, targeted ESLint
passed, `npm run check` passed, and `git diff --check` reported no whitespace
errors. Full frontend ESLint still reports one pre-existing error in
`ChecklistMaster.jsx`, which was not modified. Only the isolated acceptance
database was used; no main-database or real-account changes were made.

**Next:** Stage 1.6C — approve the real employee-to-store and reviewer
directory mapping, confirm the scored observation count, then run real-store
acceptance.

## Stage 1.6C Task 3 — Store Manager navigation alignment (synthetic acceptance)

**Status:** Implemented and independently re-verified with automated HTTP
tests against the isolated `vmart_digital_ojt_auth_test` database. This is
synthetic acceptance only; real-store rollout remains blocked by missing
real reviewer/store data.

**Final navigation:**

| Role | Navigation |
| --- | --- |
| Associate | Dashboard, My Conversion OJT, History, Notifications |
| Floor Manager | Dashboard, My Conversion OJT, History, Notifications, Associate Observations (separate L1 Associate queue) |
| Store Manager / ASM | Dashboard, OJT Approvals, Reports. No personal Conversion OJT checklist. |

**Store Manager corrections:**

- Replaced the separate **Final Approvals** and **Floor Manager Reviews**
  entries with one **OJT Approvals** entry, and renamed **Store OJT Results**
  to **Reports**.
- **OJT Approvals** contains two tabs: **Associate OJT — L2 approval** and
  **Floor Manager OJT — L1 approval**. Both reuse the existing
  `ConversionApprovals` queue API; review authorization and chain checks were
  not changed.
- Added a Store Manager dashboard that shows the pending count for both
  queues and states that the role has no personal checklist.
- The Store Manager role still lacks `conversion.assignment.read.self`, so
  My Conversion OJT, History, and Notifications remain unavailable. No role
  definition or permission was changed.

**Independent verification:**

| Check | Result |
| --- | --- |
| L1 approval advances to the correct L2 reviewer and queue | Pass |
| L2 cannot act before L1 (`404`, level remains `L1`) | Pass |
| L1 return without feedback rejected (`400`); commented return succeeds | Pass |
| L2 return without feedback rejected (`400`); commented return succeeds and notifies the employee | Pass |
| Employee sees `completed`, `Pass`, percentage, and both decisions after re-login | Pass |
| Unassigned reviewer gets an empty queue and `404` | Pass |
| Self-approval rejected (`403`) and audited | Pass |
| L2 return allows employee correction and a new L1 attempt | Pass |

**Validation:** Backend `npm test` — **108/108 pass** (authentication/workflow
suite **81/81**). Frontend `npm test` — **7/7 pass**. Frontend
`npm run build` passed. Backend `npm run check` passed. Targeted ESLint on
changed frontend files passed; full ESLint still reports one pre-existing
error in unmodified `ChecklistMaster.jsx`. `git diff --check` reported no
whitespace errors. Only the isolated synthetic test database was used; no
main-database or real-account changes were made. No browser acceptance was
performed.

**Next:** Stage 1.7 role dashboards (Regional Manager, Zonal Trainer, Admin
Office) remain out of scope. Real-store acceptance still requires an
approved employee-to-store mapping, a store-scoped reviewer directory, and
confirmation of `scoredObservationCountConfirmed`.

## Completion percentage policy

Do not use a guessed overall percentage. After Stage 0, calculate
progress from a defined task list:

-   **Completed:** acceptance criteria passed with evidence.
-   **Partially complete:** some acceptance criteria passed, others
    remain.
-   **Not started:** no implementation.
-   **Blocked:** cannot proceed until an external dependency is
    resolved.
-   **Unverified:** evidence is insufficient.

Report two views: 1. **Product completion:** completed / total
applicable development tasks. 2. **Deployment readiness:** completed
release-gate items / total applicable release-gate items.

Do not count deferred post-release features against the first-release
completion percentage. Do not count blocked external approvals as
developer-completed work.

------------------------------------------------------------------------

# Part F --- Copilot instructions for every development session

Copy this short instruction into Copilot Chat at the start of a new
development task:

> Read `DEVELOPMENT_ROADMAP.md` and `docs/PROGRESS.md` first. Follow the
> next unchecked task in sequence unless I explicitly select another
> task. Begin by showing the Stage/Task, Completed, Current, Next and
> Blocked items. Inspect the relevant existing implementation before
> changing anything. Work only on the selected task; do not start future
> tasks or refactor unrelated code. Use the simplest reliable approach
> compatible with standalone MongoDB. Do not introduce transactions or
> require a replica set. Do not invent PeopleStrong integration details.
> Protect secrets and employee data. After implementation, run the
> relevant tests, report exact results and manual verification steps,
> then update the roadmap and `docs/PROGRESS.md` only for work actually
> completed and verified. If blocked, explain why and identify the
> person/team or decision needed. Do not mark a task complete without
> evidence.

## Immediate next action

The existing synthetic account predates automatic role assignment. Use
Employee Management to grant its matching self-scoped role, then verify
login, session restoration and role-filtered navigation in a browser.
The account and Super Admin records were not modified during this task.

Before using OJT assignment cycles in an existing local database, review
the effects of the guarded configuration initializer and assignment
cycle-index migration in Stage 1 Task 1.5. Run neither against the
application database until the exact target and backup are approved.

**Recommended next implementation task:** After browser acceptance,
Stage 1 Task 1.6 — implement authoritative reviewer/store mapping using
V-Mart-approved employee and hierarchy data. PeopleStrong is not a
prerequisite if V-Mart approves another authoritative source for the
standalone release.

**Remaining critical work, in order:**
1. Repair the older synthetic account's self-scoped role and complete
   employee login/session browser acceptance.
2. Obtain approved V-Mart employee/store/manager data and implement
   authoritative reviewer mapping.
3. After explicit database/backup approval, initialize local OJT
   configuration and migrate existing assignment indexes; configure
   recurring processing only in the approved deployment environment.
4. Approve assignment correction/reissue policy and complete
   store-scoped reporting, production identity, infrastructure,
   backup/recovery and business acceptance gates.

**External dependencies:** V-Mart IT/security must approve the real
administrator identity and secure credential handover; provide the
official PeopleStrong integration protocol, trusted identity claims and
callback/security requirements; provide authoritative employee,
organisation, store and manager data through approved sources; confirm
assignment correction/reissue policy; and approve production Super Admin
provisioning, MongoDB backup/recovery, hosting, DNS/HTTPS, proxy/cookie
and deployment configuration. The current rule templates use a
seven-calendar-day due date and three-calendar-month refresher interval.
PeopleStrong integration is not a prerequisite for standalone employee
onboarding or OJT assignments if another approved identity/data source
is provided. Do not invent PeopleStrong endpoints or schemas.
