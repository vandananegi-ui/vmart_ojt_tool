// Plain-language translations for non-technical retail staff, L&D Admins, and Super Admins.
// All technical identifiers are translated into clear "what they can do / cannot do" statements
// and actionable error guidance without altering backend permission or API behavior.

export const SCOPE_LABELS = {
  self: {
    label: 'Personal Only',
    description: 'Applies strictly to the employee’s own profile, checklist, and history.',
  },
  store: {
    label: 'Assigned Store Only',
    description: 'Limited to employees and OJT reviews inside their assigned V-Mart store.',
  },
  region: {
    label: 'Assigned Region',
    description: 'View-only monitoring across stores inside their assigned region.',
  },
  zone: {
    label: 'Assigned Zone',
    description: 'View-only monitoring across regions and stores inside their assigned zone.',
  },
  organisation: {
    label: 'All V-Mart Stores (Organisation)',
    description: 'Company-wide visibility for L&D templates or approved Pass/Fail reports.',
  },
  platform: {
    label: 'Full Platform Administration',
    description: 'System-wide governance over accounts, roles, OJT rules, and audit logs.',
  },
}

export const PERMISSION_LABELS = {
  'profile.read.self': {
    label: 'View own profile & sign-in workspace',
    description: 'Can open their own dashboard and check their account details.',
    icon: 'badge',
  },
  'roles.read.self': {
    label: 'See own assigned roles',
    description: 'Can view which roles and store/region scopes are active on their account.',
    icon: 'verified_user',
  },
  'scope.read.self': {
    label: 'Access personal records',
    description: 'Can read their own saved progress and notifications.',
    icon: 'person',
  },
  'scope.read.store': {
    label: 'Access assigned store data',
    description: 'Can view OJT activity for employees mapped to their assigned store.',
    icon: 'storefront',
  },
  'scope.read.region': {
    label: 'Access assigned region data',
    description: 'Can view progress summaries for stores in their assigned region.',
    icon: 'map',
  },
  'scope.read.zone': {
    label: 'Access assigned zone data',
    description: 'Can view training summaries across stores in their assigned zone.',
    icon: 'public',
  },
  'scope.read.organisation': {
    label: 'Access company-wide training scope',
    description: 'Can work across all V-Mart stores for L&D content or reporting.',
    icon: 'apartment',
  },
  'conversion.assignment.read.self': {
    label: 'View own assigned OJT checklist & results',
    description: 'Can open their Conversion OJT checklist, view past attempts, and read in-app alerts.',
    icon: 'fact_check',
  },
  'conversion.assignment.submit.self': {
    label: 'Save drafts & submit own OJT checklist',
    description: 'Can rate observations (Always / Sometimes / Never), save drafts, and submit for review.',
    icon: 'send',
  },
  'conversion.assignment.read.store': {
    label: 'Monitor store OJT checklists & status',
    description: 'Can see which Associates and Floor Managers in their store are pending or overdue.',
    icon: 'visibility',
  },
  'conversion.review.store': {
    label: 'Review, return, or approve store OJT checklists',
    description: 'Can verify store submissions, add remarks, return work for correction, or give final approval.',
    icon: 'task_alt',
  },
  'conversion.progress.read.region': {
    label: 'Track regional OJT completion',
    description: 'Can monitor regional completion and Pass/Fail trends (read-only, no approvals).',
    icon: 'monitoring',
  },
  'conversion.progress.read.zone': {
    label: 'Track zonal OJT completion',
    description: 'Can monitor zonal completion and Pass/Fail trends (read-only, no approvals).',
    icon: 'query_stats',
  },
  'training.content.manage': {
    label: 'Create, upload & publish assessment checklists',
    description: 'Can draft new checklist versions, upload CSV/JSON forms, preview observations, and publish or retire templates.',
    cannotDo: 'Cannot create user accounts, change employee roles, or approve individual store submissions.',
    icon: 'checklist',
  },
  'training.reports.read.organisation': {
    label: 'View & export company-wide Pass/Fail reports',
    description: 'Can filter completed and approved Conversion OJT results across V-Mart and download CSV exports.',
    cannotDo: 'Cannot see raw numeric marks on restricted reports or edit employee records.',
    icon: 'download',
  },
  'platform.role_assignment.manage': {
    label: 'Create employee accounts & manage role access',
    description: 'Can create login accounts, issue password setup links, assign or revoke roles, and assign store reviewers.',
    cannotDo: 'Cannot act as a checklist evaluator or approve employee OJT submissions.',
    icon: 'admin_panel_settings',
  },
  'platform.scope.manage': {
    label: 'Manage store, region & zone access scopes',
    description: 'Can set or update which store or territory a user’s role covers.',
    icon: 'domain',
  },
  'platform.audit.read': {
    label: 'Inspect security & role-change audit history',
    description: 'Can read the immutable log of account updates, permission edits, and OJT assignments.',
    icon: 'history',
  },
  'platform.settings.manage': {
    label: 'Configure OJT rules & due-work cycles',
    description: 'Can activate or deactivate OJT rules and trigger scheduled refresher evaluations.',
    icon: 'tune',
  },
}

export const ROLE_GUIDES = {
  associate: {
    audience: 'Store Floor Associates',
    summary: 'Completes their own Conversion Champ OJT checklist on the store floor.',
    whereItApplies: 'Personal account only',
    canDo: [
      'Open and fill out their assigned Conversion Champ OJT checklist',
      'Save unfinished drafts and continue later on mobile or desktop',
      'Read reviewer remarks if work is returned, update answers, and resubmit',
      'View final Pass/Fail result and score once all approvals finish',
    ],
    cannotDo: [
      'Cannot view or grade another employee’s checklist',
      'Cannot edit checklist questions or pass marks',
      'Cannot create accounts, assign OJT, or export store reports',
    ],
  },
  'floor-manager': {
    audience: 'Floor Managers',
    summary: 'Completes their own FM Conversion Coach OJT checklist (and reviews Associates when store-scoped).',
    whereItApplies: 'Personal account (or Store when provisioned as L1 reviewer)',
    canDo: [
      'Complete and submit their own FM Conversion Coach OJT checklist',
      'Save drafts, check returned feedback, and track refresher eligibility',
      'When assigned store scope: perform Level 1 review on Associate checklists',
    ],
    cannotDo: [
      'Cannot give final Level 2 approval on Associate checklists',
      'Cannot edit templates, manage user accounts, or change store settings',
    ],
  },
  'store-manager': {
    audience: 'Store Managers & ASMs',
    summary: 'Reviews and approves OJT submissions for Associates and Floor Managers in their store.',
    whereItApplies: 'Assigned V-Mart store only',
    canDo: [
      'Review submitted Associate (L1/L2) and Floor Manager (L1) checklists',
      'Add observation remarks, return checklists for correction, or approve them',
      'Track store completion rates, overdue checklists, and store Pass/Fail reports',
    ],
    cannotDo: [
      'Cannot fill out a personal Conversion OJT checklist',
      'Cannot view or approve submissions from other stores',
      'Cannot create user accounts, change roles, or edit templates',
    ],
  },
  'regional-manager': {
    audience: 'Regional Managers',
    summary: 'Monitors OJT progress and completion across stores in their region.',
    whereItApplies: 'Assigned Region (read-only)',
    canDo: [
      'Monitor regional Conversion OJT completion and progress trends',
    ],
    cannotDo: [
      'Cannot approve or return individual checklists (no L2 review in this workflow)',
      'Cannot create accounts, assign OJT, or edit checklist templates',
    ],
  },
  'zonal-trainer': {
    audience: 'Zonal Trainers',
    summary: 'Tracks training completion and readiness across stores in their zone.',
    whereItApplies: 'Assigned Zone (read-only)',
    canDo: [
      'Monitor zonal Conversion OJT completion and readiness metrics',
    ],
    cannotDo: [
      'Cannot approve or return checklists',
      'Cannot create accounts, revoke roles, or change OJT rules',
    ],
  },
  'ld-admin': {
    audience: 'Learning & Development Admins',
    summary: 'Manages Conversion OJT assessment templates and downloads company-wide Pass/Fail reports.',
    whereItApplies: 'Entire V-Mart organisation (permissions configurable by Super Admin)',
    canDo: [
      'Create, upload (CSV/JSON), preview, publish, or retire checklist templates (when enabled)',
      'View and export company-wide Pass/Fail reports (when enabled)',
    ],
    cannotDo: [
      'Cannot create employee accounts, issue password links, or assign/revoke roles',
      'Cannot act as a Store Manager / checklist reviewer',
      'Cannot read platform security audit logs unless separately granted',
    ],
  },
  'super-admin': {
    audience: 'Platform & Operations Administrators',
    summary: 'Governs employee accounts, role assignments, store reviewers, OJT rules, and audit logs.',
    whereItApplies: 'Full platform & all stores',
    canDo: [
      'Create employee accounts, update details, deactivate accounts, and issue setup links',
      'Assign or revoke employee roles and appoint Store Manager / ASM reviewers',
      'Customize which training permissions L&D Admins can use',
      'Configure OJT rules, assign Initial/Refresher cycles, and inspect audit history',
    ],
    cannotDo: [
      'Never acts as an evaluator or reviewer on an employee’s OJT checklist',
      'Cannot silently delete historical audit records or completed OJT attempts',
    ],
  },
}

export const AUDIT_EVENT_LABELS = {
  employee_account_created: 'Employee account created',
  employee_account_updated: 'Employee details updated',
  employee_account_status_changed: 'Account status changed',
  employee_setup_link_issued: 'Password setup link issued',
  role_granted: 'Role assigned to employee',
  role_revoked: 'Role removed from employee',
  ld_training_permissions_updated: 'L&D Admin permissions updated',
  ojt_assignment_created: 'OJT checklist assigned',
  ojt_rule_status_changed: 'OJT rule activated/deactivated',
  ojt_processing_run: 'Due OJT refreshers processed',
  template_created: 'Draft assessment template created',
  template_updated: 'Draft assessment template edited',
  template_published: 'Assessment template published',
  template_status_changed: 'Assessment template status changed',
  store_reviewer_assigned: 'Store reviewer assigned',
  login_success: 'Signed in',
  login_failed: 'Sign-in failed',
  logout: 'Signed out',
}

export function getScopeLabel(scopeType) {
  return SCOPE_LABELS[scopeType]?.label || scopeType || 'Standard'
}

export function getAuditEventLabel(eventType) {
  if (!eventType) return 'System event'
  return AUDIT_EVENT_LABELS[eventType] || eventType.replaceAll('_', ' ')
}

export function describeError(cause, context = '') {
  const raw = typeof cause === 'string' ? cause : (cause?.message || '')
  const status = typeof cause === 'object' ? cause?.status : undefined
  const lower = raw.toLowerCase()

  if (lower.includes('unavailable') && (lower.includes('backend') || lower.includes('authentication service') || lower.includes('failed to fetch'))) {
    return {
      title: 'Cannot connect to the V-Mart OJT server',
      whatHappened: raw || 'Your browser could not reach the application backend.',
      howToFix: 'Make sure the backend server is running and your network connection is active, then click Try Again.',
    }
  }

  if (status === 401 || lower.includes('session') && lower.includes('expired')) {
    return {
      title: 'Your sign-in session ended',
      whatHappened: raw || 'You were signed out for inactivity or your session expired.',
      howToFix: 'Refresh the page or sign in again to continue safely without losing saved drafts.',
    }
  }

  if (status === 403 || lower.includes('permission') || lower.includes('not authorised') || lower.includes('not authorized')) {
    return {
      title: 'You do not have access to this action',
      whatHappened: raw || 'Your current role or store scope does not permit this step.',
      howToFix: 'Check the "Roles & What They Can Do" guide or ask a Super Admin to verify your role and store/region scope.',
    }
  }

  if (lower.includes('setup') && lower.includes('password')) {
    return {
      title: 'Employee must set their password first',
      whatHappened: raw,
      howToFix: 'Open "People & Accounts", select this employee, and copy or issue a Password Setup Link so they can activate their login before OJT is assigned.',
    }
  }

  if (lower.includes('reviewer') || lower.includes('l1') || lower.includes('l2')) {
    return {
      title: 'Store reviewer mapping is missing or incomplete',
      whatHappened: raw,
      howToFix: 'Go to "Employee Management → Store Directory & Reviewers", select the employee’s store, and assign an active Store Manager / ASM reviewer first.',
    }
  }

  if (status === 409 || lower.includes('already exists') || lower.includes('duplicate') || lower.includes('active assignment')) {
    return {
      title: 'This record or active OJT cycle already exists',
      whatHappened: raw,
      howToFix: 'Search the existing list below to view or update the current record instead of creating a duplicate.',
    }
  }

  if (lower.includes('refresher') || lower.includes('eligible')) {
    return {
      title: 'Refresher cycle is not eligible yet',
      whatHappened: raw,
      howToFix: 'A refresher cycle can only be created 3 calendar months after a completed and finally approved Pass cycle. Check the employee’s previous cycle status below.',
    }
  }

  if (lower.includes('reason')) {
    return {
      title: 'A short reason is required for the audit log',
      whatHappened: raw || 'Changes to roles, permissions, or returned checklists must explain why.',
      howToFix: 'Pick a quick reason or type a short plain-language explanation (at least a few words) and try again.',
    }
  }

  if (lower.includes('csv') || lower.includes('json') || lower.includes('wording')) {
    return {
      title: 'Template file format needs adjustment',
      whatHappened: raw,
      howToFix: 'Ensure your CSV has a header row with a "wording" (or "question") column, or your JSON has a non-empty "items" list with wording on every row.',
    }
  }

  return {
    title: context ? `Could not complete ${context}` : 'Something needs your attention',
    whatHappened: raw || 'The request could not be completed as entered.',
    howToFix: 'Review the highlighted fields, verify the required prerequisites are met, and try again. If it keeps happening, click Refresh.',
  }
}
