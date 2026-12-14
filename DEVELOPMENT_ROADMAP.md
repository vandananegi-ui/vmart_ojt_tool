# V-Mart Digital Conversion OJT

## Master Development & Deployment Roadmap

**Project:** V-Mart Digital Conversion OJT\
**Working approach:** One small, verifiable task at a time\
**Primary goal:** Deliver a secure, usable first production release as
soon as realistically possible, without unnecessary complexity.\
**Last roadmap update:** Stage 1 Task 1.3B local Super Admin transition mechanism

**Standalone release revision:** The first deployment will use
Super-Admin-managed employee records and manual OJT assignments in
MongoDB. A standalone password-authentication foundation is implemented;
role administration now uses standalone-compatible atomic document
updates. Employee management, manual assignment, real reviewer mapping
and production deployment remain incomplete. PeopleStrong SSO and
ClickHouse synchronization are deferred until after the standalone
release. The application must not use development mock identities in
production.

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

**Priority:** High for initial release; exact scope to confirm

-   [~] 7.1 Confirm who creates and manages assignments.
    Super Admin is the intended owner; the standalone employee/assignment
    administration implementation is not yet present.
-   [ ] 7.2 Verify or implement an authorized assignment list for
    operational admins.
-   [ ] 7.3 Support assignment to the correct employee and checklist
    template.
-   [ ] 7.4 Prevent duplicate active assignments where the business rule
    requires it.
-   [ ] 7.5 Display assignment status: not started, in progress,
    submitted, returned, approved, or other approved states.
-   [ ] 7.6 Support due dates / reissue only if confirmed as required.
-   [ ] 7.7 Record who assigned, changed or reissued an assignment and
    when.
-   [ ] 7.8 Provide a simple operational view of pending, overdue and
    completed work if required.
-   [ ] 7.9 Verify admin actions are permission-protected and auditable.

**Acceptance criteria:** Authorized operations users can manage the
agreed first-release assignments without direct database editing.
Unneeded bulk-management features are deferred.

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
-   [ ] Execute the transition against the local application database
    only after the user approves, confirms a restorable backup, and
    completes the local configuration steps below.

**Status:** The transition mechanism is implemented and verified; the
real local account has **not** been created. The command does not prove a
V-Mart employment identity and is not production provisioning.

**Local steps, to be done later by the operator:**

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
                                                  verified; 76 backend tests
                                                  pass

  Standalone role         \[x\]                   Atomic single-document
  administration                                  grant/revoke/permission
                                                  writes; standalone tests
                                                  pass; projections and
                                                  session invalidation are
                                                  separate follow-up writes

  Assessment history      \[~\]                   Embedded and legacy
                                                  storage verified; unified
                                                  UI/history access incomplete

  Reviewer workflow       \[~\]                   Development L1/L2
                                                  implemented; real hierarchy
                                                  not mapped

  Return/resubmission     \[x\]                   Development API/UI
                                                  and attempt history
                                                  implemented

  Assignment              \[~\]                   Development fixture
  administration                                  assignments exist; no
                                                  production administration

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
                                                  real local account is not
                                                  yet created; employee
                                                  management/manual assignment
                                                  remain

  Production              \[!\]                   Hosting, MongoDB,
  infrastructure                                  DNS/HTTPS and sign-off
                                                  decisions required

  Production deployment   \[~\]                   Standalone authentication
                                                  implemented; employee
                                                  accounts/assignment and
                                                  hosting setup remain
  -----------------------------------------------------------------------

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

**Before Stage 1 Task 1.4:** after explicit approval, complete the local
backup/configuration and transition steps in Stage 7C, then verify the
new standalone account. Do not run that command as part of this coding
task.

**Recommended next implementation task:** Stage 1 Task 1.4 — implement
Super Admin employee account management, after the operator has created
and verified the separate local administrator account.

**Remaining critical work, in order:**
1. Complete the approval-gated local transition and standalone-login
   verification in Stage 7C.
2. Task 1.4: implement Super Admin employee account management.
3. Task 1.5: implement employee onboarding and secure password setup.
4. Task 1.6: implement authoritative manager/reviewer mapping.
5. Task 1.7: implement manual OJT assignment.
6. Complete production identity, infrastructure, backup/recovery and
   business acceptance gates before any production rollout.

**External dependencies:** V-Mart IT/security must approve the real
administrator identity and secure credential handover; provide the
official PeopleStrong integration protocol, trusted identity claims and
callback/security requirements; provide authoritative employee,
organisation and manager data through approved sources; and approve
production Super Admin provisioning, MongoDB backup/recovery, hosting,
DNS/HTTPS, proxy/cookie and deployment configuration. Do not invent
PeopleStrong endpoints or schemas.
