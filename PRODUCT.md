# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Non-technical retail and training staff across V-Mart stores and headquarters, operating on both store-floor mobile devices and office desktops:

- **Associates (learners):** Complete their assigned Conversion Champ OJT checklist on the store floor, save drafts, review returned remarks, and track results.
- **Floor Managers (learners & L1 reviewers for Associates):** Complete FM Conversion Coach OJT checklists and review/return/approve Associate checklists when store-scoped.
- **Store Managers / ASMs (L1/L2 reviewers):** Review submitted Floor Manager checklists (L1) and Associate checklists (L1/L2), inspect store performance, and export store reports.
- **L&D Admins:** Author, upload (CSV/JSON), preview, publish, and retire Conversion OJT assessment templates and download organisation-wide Pass/Fail reports.
- **Regional Managers & Zonal Trainers:** Monitor regional and zonal OJT progress within assigned scopes.
- **Super Admins (non-technical operations & HR/training leads):** Create and manage employee accounts, issue one-time password setup links, assign or revoke roles, manage store reviewers, configure plain-language L&D permissions, assign OJT cycles, process due refreshers, and inspect audit history.

## Product Purpose

V-Mart Digital Conversion OJT digitizes V-Mart's Conversion Champ (Associate) and FM Conversion Coach (Floor Manager) On-the-Job Training programs so non-technical store teams and administrators can run compliant training cycles, approvals, role governance, and compliance tracking without developer assistance.

Success means every user—especially non-technical Admins and store staff—understands what each role can and cannot do in plain language, completes interactive template and OJT assignment flows with zero guesswork, and receives actionable recovery guidance whenever an error occurs.

## Positioning

A store-to-headquarters retail Conversion OJT system built directly around V-Mart's GUEST and DILO evaluation rules, multi-level store approval chains, immutable per-cycle snapshots, and plain-language governance rather than generic technical RBAC or survey forms.

## Operating Context

- **Dual environment:** Fast mobile/tablet completion and approvals on busy retail store floors, paired with comprehensive desktop workspaces for L&D Admins and Super Admins.
- **Governance & auditability:** Every role assignment, revocation, L&D permission update, account action, and template lifecycle transition requires an accountable reason and writes to an immutable audit trail.
- **Auth modes:** Supports local development mock identities (`development-mock`), standalone password login (`standalone-password`), and one-time hashed password setup links (`#/setup?token=...`).

## Capabilities and Constraints

- **Evaluation & scoring (`docs/CONVERSION_OJT_REQUIREMENTS.md`):**
  - Shared 3-point scale: `Always = 2`, `Sometimes = 1`, `Never = 0` for every scored observation.
  - Pass threshold: `>= 80%` (`(Total marks / (N * 2)) * 100`); below 80% is `Fail`.
  - Original observation wording, sections (`Before Shift`, `During Shift`, `Post Shift` / DILO slots), duplicate serials (e.g., Associate `#5`), gaps (`9-13`), and blank-serial rows must be preserved verbatim.
  - Final numeric scores and Pass/Fail results are hidden until the required review workflow completes.
- **Review chains:**
  - Associate OJT: `Employee submission -> L1 Floor Manager -> L2 Store Manager / ASM` (or store-level L1 Store Manager/ASM queue as configured).
  - Floor Manager OJT: `Employee submission -> L1 Store Manager / ASM` (no L2 step).
  - Returning a submission requires a reviewer comment; prior submission snapshots and reviewer remarks are preserved read-only.
- **Assignment & refresher rules:**
  - Initial OJT assignments are due 7 calendar days after creation; checklist template and scoring rules snapshot at creation.
  - Refresher cycles become eligible 3 calendar months after a completed, finally approved `Pass`.
  - Super Admin monitors rules and assignments without acting as a checklist evaluator/reviewer.
- **Technical & API boundaries:**
  - Frontend is React 19 + Vite 7 consuming existing backend endpoints in `frontend/src/services/api.js` (`authApi`, `adminApi`, `conversionApi`).
  - Role definitions (`associate`, `floor-manager`, `store-manager`, `regional-manager`, `zonal-trainer`, `ld-admin`, `super-admin`) and `ld-admin` training permission updates (`PUT /api/admin/roles/ld-admin/training-permissions`) follow existing backend contracts.

## Brand Commitments

- **Name:** V-Mart | Digital Conversion OJT
- **Tone:** Clear, practical, plain-language retail operations voice—zero raw permission slugs or developer jargon exposed without plain-English explanation.

## Evidence on Hand

- Authoritative business & checklist specification: `docs/CONVERSION_OJT_REQUIREMENTS.md`
- Backend API & role catalog contracts: `backend/src/routes/adminRoutes.js`, `backend/src/routes/ojtAdminRoutes.js`, `backend/src/routes/conversionChecklistRoutes.js`, `backend/src/routes/conversionWorkspaceRoutes.js`, `backend/src/dev/roleCatalog.js`
- Existing frontend application: `frontend/src/` and `frontend/test/`
- No external marketing assets or separate customer testimonials are present or needed.

## Product Principles

1. **Plain language over technical codes:** Every role, scope, permission, status, and error message translates technical identifiers into concrete "what they can do / cannot do" and "what happened / how to fix it" guidance.
2. **Self-explanatory workflows:** Multi-step tasks (role assignment, template authoring/publishing, OJT cycle assignment, checklist review) show live context, prerequisites, and next steps inline.
3. **Preserved audit & scoring integrity:** Visual clarity never alters V-Mart's verbatim checklist wording, serial numbers, scoring math, or immutable history rules.
4. **Store-floor to back-office adaptability:** Touch-comfortable checklist and approval interactions on mobile alongside structured data tables and governance drawers on desktop.

## Accessibility & Inclusion

- Designed for non-technical users across varied digital literacy levels in retail stores.
- Keyboard navigable, high-contrast status indicators (never color-only), visible field labels with inline validation, and `prefers-reduced-motion` support.
