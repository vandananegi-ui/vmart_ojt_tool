# DESIGN.md — V-Mart | Digital Conversion OJT

## 1. Design Direction & Brand Concept
**Retail Operations Manual & L&D Ledger**

V-Mart Digital Conversion OJT serves two distinct daily environments with one unified visual language:
- **Store Floor (Mobile / Tablet):** Associates, Floor Managers, and Store Managers/ASMs completing or reviewing GUEST & DILO checklists quickly between customer interactions.
- **Operations & L&D Back Office (Desktop):** L&D Admins and Super Admins managing accounts, plain-language role permissions, assessment templates, OJT assignments, and company-wide Pass/Fail reports.

Every screen prioritizes **plain language over technical codes**: raw permission slugs, scope codes, and HTTP/server errors are translated into concrete **"Can do / Cannot do"** lists and **"What happened / How to fix it"** recovery guidance.

---

## 2. Color Tokens (`frontend/src/index.css`)

| Role | Token | Hex / Value | Usage |
|---|---|---|---|
| Canvas ground | `--bg-canvas` | `#F8F7F4` | Warm alabaster paper workspace background |
| Card surface | `--bg-surface` | `#FFFFFF` | Elevated content cards, tables, checklists |
| Subtle surface | `--bg-subtle` | `#F2EFE9` | Segmented tab tracks, code pills |
| Muted surface | `--bg-muted` | `#FAF9F6` | Nested panels, table headers, step cards |
| Command rail | `--rail-bg` | `#7A091D` | V-Mart crimson left navigation rail |
| Rail deep | `--rail-bg-deep` | `#610616` | Active navigation item / identity block |
| Primary action | `--primary` | `#8F0B22` | Primary buttons, focus rings, active accents |
| Primary hover | `--primary-hover` | `#73081B` | Primary button hover |
| Primary tint | `--primary-tint` | `#FFF5F6` | Selected cards, unread notifications, active step |
| Primary ink | `--ink` | `#151A22` | Headings & primary copy |
| Secondary ink | `--ink-secondary` | `#3D4654` | Body descriptions, sublabels |
| Muted ink | `--muted` | `#566070` | Helper text, timestamps, secondary labels |
| Hairline border | `--border` | `#E4E1DA` | Card & table dividers |
| Strong border | `--border-strong` | `#CEC9BE` | Form inputs, secondary buttons |
| Success | `--success-ink` / `--success-bg` | `#065F46` / `#ECFDF5` | Pass, Approved, Active, "Can do" boxes |
| Warning | `--warning-ink` / `--warning-bg` | `#92400E` / `#FFFBEB` | Returned, Setup Pending, Overdue warnings |
| Danger | `--danger-ink` / `--danger-bg` | `#991B1B` / `#FEF2F2` | Fail, Deactivated, Overdue, "Cannot do" boxes |
| Info | `--info-ink` / `--info-bg` | `#075985` / `#F0F9FF` | Submitted, In Progress, Guidance callouts |

---

## 3. Typography & Iconography

- **Display / Headings (`--font-display`):** `Archivo` (weights `500`, `600`, `700`), `-0.02em` tracking, `1.18` line height, optical sizing enabled.
- **UI Body (`--font-sans`):** `Source Sans 3` (weights `400`, `500`, `600`, `700`), `16px` base size, `1.5` line height.
- **Monospace (`--font-mono`):** `JetBrains Mono` (`500`), strictly reserved for employee codes (`EMP1042`), store codes, template codes, and raw event identifiers.
- **Icons:** Google Material Symbols Outlined (`opsz 20`, `wght 500`), paired alongside clear text labels (never icon-only for critical actions).

---

## 4. Layout & Navigation Architecture

- **Desktop (`> 960px`):** Fixed `264px` V-Mart crimson left command rail (`Sidebar`) paired with a sticky translucent frosted top bar (`.topbar`) and max-width `1320px` content workspace.
- **Store-Floor Mobile (`<= 960px`):** Collapsible slide-in crimson navigation drawer with backdrop button, sticky top bar with drawer trigger, single-column stacked cards, and sticky frosted action footer (`.vm-sticky-footer`) for long checklists.
- **Navigation Labels & Subtitles (`frontend/src/roleConfig.js`):** Each sidebar entry pairs a plain-English title with a concise 2–4 word operational subtitle. Permission gating remains enforced by `getNavigationItems()`.

---

## 5. Core Reusable Primitives

### Feedback & Guidance (`frontend/src/components/UiFeedback.jsx` & `frontend/src/utils/plainLanguage.js`)
- **`PageHeader`:** Consistent eyebrow, `h2` (with optional `titleId` matching `aria-labelledby`), subtitle, and action slot.
- **`ActionableErrorBanner`:** Translates raw API/network errors via `describeError(error, context)` into:
  - **Title** (plain summary)
  - **What happened** (cause in human terms)
  - **How to fix it** (exact next step, plus optional `Try again` and `Dismiss` buttons)
- **`SuccessBanner`:** High-contrast emerald confirmation bar with optional dismiss action.
- **`StatusBadge`:** Semantic pill with icon + readable status text (never color-only).
- **`StepProgressRail`:** 3-step horizontal/responsive workflow tracker used in Template Builder (`ChecklistMaster.jsx`) and OJT Assignment (`OjtAdministration.jsx`).

### Plain-Language Role Governance (`RoleCatalog.jsx`, `UserManagement.jsx`)
- Every role renders explicit **"What they can do"** (`.vm-can-box`) and **"What they cannot do"** (`.vm-cannot-box`) lists from `ROLE_GUIDES`.
- Super Admins can customize `ld-admin` training permissions using plain-language toggle switches with mandatory audit reason chips/input.
- Role assignment and revocation in `UserManagement.jsx` explain what happens upon assigning/removing a role, require a clear reason, and record an audit trail entry.

### Checklist & Review Interactions (`MyConversionOjt.jsx`, `ConversionApprovals.jsx`, `OjtApprovals.jsx`)
- **Touch-friendly 3-button rating groups** (`ojt-rating-group` / `ojt-rating-btn`): `Always` (Consistently demonstrated), `Sometimes` (Partially / needs coaching), `Never` (Not yet demonstrated).
- **Verbatim integrity:** Checklist section headings, serial numbers (including duplicate serials and gaps), and observation wording are preserved verbatim from backend templates.
- **Score confidentiality:** Numeric marks and percentages remain hidden during pending L1/L2 reviews (`ConversionApprovals.jsx`) and on restricted Pass/Fail reports (`ConversionResultsReport.jsx`).

---

## 6. Motion & Accessibility
- Subtle spring press feedback (`--ease-press`, `--ease-spring`) on cards and checklist rating buttons.
- Global `@media (prefers-reduced-motion: reduce)` rule disables transitions/animations cleanly.
- Visible `:focus-visible` `2px` crimson outline on all interactive elements, semantic `aria-labelledby` links to `PageHeader` headings, and `role="status"` / `role="alert"` live regions.
