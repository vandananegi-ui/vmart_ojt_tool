import { Router } from 'express'
import mongoose from 'mongoose'
import { randomBytes } from 'node:crypto'
import AppUser from '../models/AppUser.js'
import AuditLog from '../models/AuditLog.js'
import RoleAssignment from '../models/RoleAssignment.js'
import RoleAssignmentEvent from '../models/RoleAssignmentEvent.js'
import RoleDefinition from '../models/RoleDefinition.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import { mockRoleDefinitions } from '../dev/roleCatalog.js'
import { invalidateEmployeeSessions } from '../security/sessionInvalidation.js'
import { writeAudit } from '../security/audit.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { effectiveGrants, requirePermission } from '../security/authorization.js'
import { createRoleAuditEvent, persistRoleAuditProjection, persistRoleHistoryProjection } from '../security/roleAudit.js'
import { hashValue } from '../security/session.js'
import { reconcilePendingReviewerExceptionsForStore } from '../services/conversionReviewService.js'

const DEFAULT_PAGE = 1
const DEFAULT_LIMIT = 25
const MAX_PAGE = 1000
const MAX_LIMIT = 100
const ROLE_ADMIN_PERMISSION = 'platform.role_assignment.manage'
const SCOPE_ADMIN_PERMISSION = 'platform.scope.manage'
const STANDALONE_IDENTITY_ISSUER = 'urn:vmart:standalone-password'
const SETUP_TOKEN_TTL_MS = 24 * 60 * 60 * 1000
const EMPLOYEE_WORKSPACE_ROLE_CODES = ['associate', 'floor-manager']
const REQUIRED_EMPLOYEE_WORKSPACE_PERMISSIONS = [
  'profile.read.self',
  'roles.read.self',
  'conversion.assignment.read.self',
  'conversion.assignment.submit.self',
]
const EMPLOYEE_ACCOUNT_EVENTS = [
  'employee_account_created',
  'employee_details_updated',
  'employee_setup_link_issued',
  'employee_initial_password_configured',
  'employee_account_activated',
  'employee_account_deactivated',
  'session_invalidated',
]
const EMPLOYEE_AUDIT_FIELDS = [
  'actorEmployeeKey',
  'subjectEmployeeKey',
  'eventType',
  'outcome',
  'reasonCode',
  'route',
  'occurredAt',
].join(' ')
const trainingPermissions = new Set(
  mockRoleDefinitions.find((role) => role.code === 'ld-admin').permissions.filter((permission) => permission.startsWith('training.')),
)

function employeeAccessMapping(designation) {
  if (typeof designation !== 'string') return null
  const normalized = designation.trim().toLowerCase()
  const mapping = {
    associate: { roleCode: 'associate', designation: 'Associate' },
    'floor manager': { roleCode: 'floor-manager', designation: 'Floor Manager' },
    'store manager': { roleCode: 'store-manager', designation: 'Store Manager / ASM' },
    'store manager / asm': { roleCode: 'store-manager', designation: 'Store Manager / ASM' },
    'store manager/asm': { roleCode: 'store-manager', designation: 'Store Manager / ASM' },
    asm: { roleCode: 'store-manager', designation: 'Store Manager / ASM' },
    'assistant store manager': { roleCode: 'store-manager', designation: 'Store Manager / ASM' },
    'regional manager': { roleCode: 'regional-manager', designation: 'Regional Manager' },
    'zonal trainer': { roleCode: 'zonal-trainer', designation: 'Zonal Trainer' },
    'zonal manager': { roleCode: 'zonal-trainer', designation: 'Zonal Trainer' },
    'ld admin': { roleCode: 'ld-admin', designation: 'L&D Admin' },
    'l&d admin': { roleCode: 'ld-admin', designation: 'L&D Admin' },
  }[normalized]
  if (!mapping) return null
  const roleDefinition = mockRoleDefinitions.find((role) => role.code === mapping.roleCode)
  return roleDefinition ? { ...mapping, roleDefinition } : null
}

async function ensureEmployeeRoleDefinition(mapping) {
  await RoleDefinition.updateOne(
    { code: mapping.roleCode },
    { $setOnInsert: mapping.roleDefinition },
    { upsert: true },
  )
  const role = await RoleDefinition.findOne({ code: mapping.roleCode, active: true }).lean()
  if (!role || !role.scopeTypes.includes('self')) return null
  if (mapping.roleCode === 'store-manager') {
    const requiredReviewerPerms = ['profile.read.self', 'roles.read.self', 'scope.read.self', 'conversion.review.store']
    return requiredReviewerPerms.every((permission) => role.permissions.includes(permission)) ? role : null
  }
  if (mapping.roleCode === 'regional-manager') {
    const requiredPerms = ['profile.read.self', 'roles.read.self', 'scope.read.self', 'conversion.progress.read.region']
    return requiredPerms.every((permission) => role.permissions.includes(permission)) ? role : null
  }
  if (mapping.roleCode === 'zonal-trainer') {
    const requiredPerms = ['profile.read.self', 'roles.read.self', 'scope.read.self', 'conversion.progress.read.zone']
    return requiredPerms.every((permission) => role.permissions.includes(permission)) ? role : null
  }
  if (mapping.roleCode === 'ld-admin') {
    const requiredPerms = ['profile.read.self', 'roles.read.self', 'scope.read.self', 'training.content.manage', 'training.reports.read.organisation']
    return requiredPerms.every((permission) => role.permissions.includes(permission)) ? role : null
  }
  return REQUIRED_EMPLOYEE_WORKSPACE_PERMISSIONS.every((permission) => role.permissions.includes(permission))
    ? role
    : null
}

async function hasEmployeeWorkspaceGrant(employeeKey, excludedAssignmentId, now = new Date()) {
  const assignments = await RoleAssignment.find({
    _id: { $ne: excludedAssignmentId },
    employeeKey,
    roleCode: { $in: EMPLOYEE_WORKSPACE_ROLE_CODES },
    status: 'active',
    revokedAt: null,
    assignedAt: { $lte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).lean()
  if (!assignments.length) return false
  const definitions = await RoleDefinition.find({
    code: { $in: [...new Set(assignments.map((assignment) => assignment.roleCode))] },
    active: true,
  }).lean()
  const definitionsByCode = new Map(definitions.map((role) => [role.code, role]))
  return assignments.some((assignment) => {
    const role = definitionsByCode.get(assignment.roleCode)
    return role && REQUIRED_EMPLOYEE_WORKSPACE_PERMISSIONS.every((permission) => role.permissions.includes(permission))
  })
}
const AUDIT_FIELDS = [
  'actorEmployeeKey',
  'subjectEmployeeKey',
  'eventType',
  'outcome',
  'reasonCode',
  'route',
  'permissionKey',
  'roleCode',
  'scopeType',
  'scopeId',
  'occurredAt',
  'eventId',
].join(' ')

function parsePositiveInteger(value, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function pagination(request, response) {
  const page = parsePositiveInteger(request.query.page, DEFAULT_PAGE)
  const requestedLimit = parsePositiveInteger(request.query.limit, DEFAULT_LIMIT)
  if (page === null || page > MAX_PAGE || requestedLimit === null) {
    response.status(400).json({ error: 'Invalid pagination. Use a positive integer page and limit.' })
    return null
  }
  const limit = Math.min(requestedLimit, MAX_LIMIT)
  return { page, limit, skip: (page - 1) * limit }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizedEmployeeKey(value) {
  if (typeof value !== 'string') return null
  const employeeKey = value.trim().toUpperCase()
  return /^[A-Z0-9][A-Z0-9._-]{1,119}$/.test(employeeKey) ? employeeKey : null
}

function validEmployeeText(value, maxLength) {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.trim().length <= maxLength
    && !/[\u0000-\u001f\u007f]/.test(value)
}

function optionalEmployeeText(value, maxLength) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > maxLength || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined
  return trimmed
}

function safeEmployeeProjection(user, now = new Date()) {
  return {
    employeeKey: user.employeeKey,
    displayName: user.displayName,
    designation: user.designation,
    homeStoreKey: user.homeStoreKey ?? null,
    homeStoreName: user.homeStoreName ?? null,
    regionKey: user.regionKey ?? null,
    zoneKey: user.zoneKey ?? null,
    employmentStatus: user.employmentStatus ?? null,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    hasPassword: Boolean(user.passwordHash),
    setupLinkActive: Boolean(user.setupTokenHash && user.setupTokenExpiresAt > now),
    hasLinkedIdentity: user.identityLinks?.length > 0,
  }
}

function validReason(value) {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.trim().length <= 240
    && !containsSensitiveReasonMaterial(value)
}

const sensitiveReasonTests = [
  /\b(?:password|passwd|secret|token|cookie|authorization|api[_ -]?key|client[_ -]?secret)\b\s*[:=]\s*\S+/i,
  /\bBearer\s+\S+/i,
  /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql):\/\/\S+/i,
  /\beyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b/i,
  /\bvmart_[a-z0-9_]*(?:session|csrf)\s*=\s*[^\s;]+/i,
  /\b(?:sk|pk)_(?:live|test)_[a-z0-9]+\b/i,
]

function containsSensitiveReasonMaterial(value) {
  return sensitiveReasonTests.some((pattern) => pattern.test(value))
}

function redactReason(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/\b(password|passwd|secret|token|cookie|authorization|api[_ -]?key|client[_ -]?secret)\b(\s*[:=]\s*)\S+/gi, '$1$2[redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql):\/\/\S+/gi, '[connection string redacted]')
    .replace(/\beyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\b/gi, '[token redacted]')
    .replace(/\b(vmart_[a-z0-9_]*(?:session|csrf))(\s*=\s*)[^\s;]+/gi, '$1$2[redacted]')
    .replace(/\b(?:sk|pk)_(?:live|test)_[a-z0-9]+\b/gi, '[key redacted]')
}

function normalizeRoleCode(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

async function auditRoleDenial(request, { reasonCode, subjectEmployeeKey = null, roleCode = null, scope = null }) {
  try {
    await writeAudit({
      actorEmployeeKey: request.auth?.user?.employeeKey ?? null,
      subjectEmployeeKey,
      eventType: 'role_denied',
      outcome: 'denied',
      reasonCode,
      route: request.path,
      roleCode,
      scopeType: scope?.type,
      scopeId: scope?.id,
    })
  } catch {
    // The requested administrative change remains denied if audit storage fails.
  }
}

function safeAssignmentEvent(event) {
  return {
    id: event.eventId || event._id.toString(),
    assignmentId: event.assignmentId.toString(),
    employeeKey: event.employeeKey,
    roleCode: event.roleCode,
    action: event.action,
    previousScope: event.previousScope ?? null,
    newScope: event.newScope ?? null,
    actorEmployeeKey: event.actorEmployeeKey,
    reason: redactReason(event.reason),
    occurredAt: event.occurredAt,
  }
}

export function createAdminRouter({ mockAuthEnabled, standaloneAuthEnabled = false, idleMs, secureCookies = false, clickHouseService = null }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs, secureCookies })

  router.get('/role-catalog', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (_request, response) => {
    try {
      const roles = await RoleDefinition.find({ active: true })
        .select('code label permissions scopeTypes sensitive version -_id')
        .sort({ code: 1 })
        .lean()
      response.json({ roles, trainingPermissions: [...trainingPermissions].sort() })
    } catch {
      response.status(503).json({ error: 'Role catalog is temporarily unavailable.' })
    }
  })

  router.get('/dashboard', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const designation = request.query.designation
    if (designation !== undefined && !['associate', 'floor_manager'].includes(designation)) {
      response.status(400).json({ error: 'Designation must be associate or floor_manager.' })
      return
    }

    try {
      const now = new Date()
      const [activeApplicationAccounts, [assignmentCounts]] = await Promise.all([
        AppUser.countDocuments({ status: 'active' }),
        ConversionOjtAssignment.aggregate([
          ...(designation ? [{ $match: { designation } }] : []),
          {
            $facet: {
              statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
              reviewLevels: [
                { $match: { status: 'submitted' } },
                { $group: { _id: '$currentReviewLevel', count: { $sum: 1 } } },
              ],
              outcomes: [
                { $match: { status: 'completed' } },
                { $project: { latestAttempt: { $arrayElemAt: ['$submissionHistory', -1] } } },
                { $match: { 'latestAttempt.status': 'approved', 'latestAttempt.assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
                { $group: { _id: '$latestAttempt.assessmentResult.outcome', count: { $sum: 1 } } },
              ],
              overdue: [
                { $match: { status: { $in: ['assigned', 'in_progress', 'returned'] }, dueAt: { $lt: now } } },
                { $count: 'count' },
              ],
            },
          },
        ]),
      ])
      const countBy = (rows, key) => rows.find((row) => row._id === key)?.count ?? 0
      const statuses = assignmentCounts?.statuses ?? []
      const reviewLevels = assignmentCounts?.reviewLevels ?? []
      const outcomes = assignmentCounts?.outcomes ?? []
      const overdue = assignmentCounts?.overdue?.[0]?.count ?? 0
      const byStatus = Object.fromEntries(statuses.map(({ _id, count }) => [_id, count]))

      response.json({
        activeApplicationAccounts,
        activeEmployeeCount: null,
        activeEmployeeCountUnavailableReason: 'An authoritative employee directory is not configured.',
        assignments: {
          total: statuses.reduce((total, row) => total + row.count, 0),
          notStarted: byStatus.assigned ?? 0,
          inProgress: byStatus.in_progress ?? 0,
          submittedAwaitingReview: byStatus.submitted ?? 0,
          awaitingL1: countBy(reviewLevels, 'L1'),
          awaitingL2: countBy(reviewLevels, 'L2'),
          completed: byStatus.completed ?? 0,
          passed: countBy(outcomes, 'Pass'),
          failed: countBy(outcomes, 'Fail'),
        },
        overdueAssignmentCount: overdue,
        overdueTrackingUnavailableReason: null,
      })
    } catch {
      response.status(503).json({ error: 'Super Admin dashboard data is temporarily unavailable.' })
    }
  })

  router.get('/users', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const paging = pagination(request, response)
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''
    if (!paging) return
    const designation = typeof request.query.designation === 'string' ? request.query.designation.trim() : ''
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    if (search.length === 1 || search.length > 120 || designation.length > 80 || !['', 'active', 'disabled'].includes(status)) {
      response.status(400).json({ error: 'Invalid employee search or filter.' })
      return
    }

    try {
      const filter = {
        ...(search ? {
          $or: [
            { employeeKey: { $regex: `^${escapeRegex(search)}`, $options: 'i' } },
            { displayName: { $regex: escapeRegex(search), $options: 'i' } },
          ],
        } : {}),
        ...(designation ? { designation: { $regex: `^${escapeRegex(designation)}$`, $options: 'i' } } : {}),
        ...(status ? { status } : {}),
      }
      const [users, total] = await Promise.all([
        AppUser.find(filter)
          .select('employeeKey displayName designation status createdAt updatedAt identityLinks')
          .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
          .sort({ createdAt: -1, employeeKey: 1 })
          .skip(paging.skip)
          .limit(paging.limit)
          .lean(),
        AppUser.countDocuments(filter),
      ])
      const items = await Promise.all(users.map(async (user) => ({
        ...safeEmployeeProjection(user),
        roles: await effectiveGrants(user.employeeKey),
      })))
      response.json({ items, page: paging.page, limit: paging.limit, total, totalPages: Math.ceil(total / paging.limit) })
    } catch {
      response.status(503).json({ error: 'Employee accounts are temporarily unavailable.' })
    }
  })

  if (standaloneAuthEnabled) {
    router.post('/users', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const body = request.body
      const allowedCreateKeys = new Set([
        'employeeKey',
        'displayName',
        'designation',
        'homeStoreKey',
        'homeStoreName',
        'regionKey',
        'zoneKey',
      ])
      const employeeKey = normalizedEmployeeKey(body?.employeeKey)
      const bodyHomeStoreKey = optionalEmployeeText(body?.homeStoreKey, 120)
      const bodyHomeStoreName = optionalEmployeeText(body?.homeStoreName, 160)
      const bodyRegionKey = optionalEmployeeText(body?.regionKey, 120)
      const bodyZoneKey = optionalEmployeeText(body?.zoneKey, 120)
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some((key) => !allowedCreateKeys.has(key))
        || !employeeKey
        || !validEmployeeText(body.displayName, 120)
        || !validEmployeeText(body.designation, 80)
        || bodyHomeStoreKey === undefined
        || bodyHomeStoreName === undefined
        || bodyRegionKey === undefined
        || bodyZoneKey === undefined) {
        response.status(400).json({ error: 'Provide a valid employee identifier, name, and designation.' })
        return
      }

      const accessMapping = employeeAccessMapping(body.designation)
      if (!accessMapping) {
        response.status(400).json({ error: 'Employee onboarding supports Associate, Floor Manager, Store Manager / ASM, Regional Manager, Zonal Trainer, and L&D Admin designations.' })
        return
      }

      let directoryEmp = null
      if (clickHouseService?.employeeLookup) {
        try {
          const lookup = await clickHouseService.employeeLookup.lookupByEmployeeCode(employeeKey)
          if (lookup.status === 'found' && lookup.employee) {
            if (!lookup.eligibility?.eligible) {
              response.status(409).json({ error: 'Employee is not eligible for account creation based on employment status in ClickHouse.' })
              return
            }
            directoryEmp = lookup.employee
          }
        } catch {
          // Fall back to request payload when directory lookup is optional.
        }
      }

      const resolvedStoreKey = bodyHomeStoreKey || optionalEmployeeText(directoryEmp?.STORE_CODE, 120) || optionalEmployeeText(directoryEmp?.STORE_NAME, 120) || null
      const resolvedStoreName = bodyHomeStoreName || optionalEmployeeText(directoryEmp?.STORE_NAME, 160) || null
      const resolvedRegionKey = bodyRegionKey || optionalEmployeeText(directoryEmp?.REGION, 120) || null
      const resolvedZoneKey = bodyZoneKey || optionalEmployeeText(directoryEmp?.ZONE, 120) || null
      const resolvedEmploymentStatus = optionalEmployeeText(directoryEmp?.EMPLOYMENT_STATUS, 60) || null

      if (accessMapping.roleCode === 'zonal-trainer' && !resolvedZoneKey) {
        response.status(400).json({ error: 'An explicit zone assignment is required when provisioning a Zonal Trainer.' })
        return
      }
      if (accessMapping.roleCode === 'regional-manager' && !resolvedRegionKey) {
        response.status(400).json({ error: 'A region assignment is required when provisioning a Regional Manager.' })
        return
      }

      let accessRole
      try {
        accessRole = await ensureEmployeeRoleDefinition(accessMapping)
      } catch {
        response.status(503).json({ error: 'The required employee access role is temporarily unavailable. No account was created.' })
        return
      }
      if (!accessRole) {
        response.status(503).json({ error: 'The required employee access role is unavailable or incomplete. No account was created.' })
        return
      }

      const setupToken = randomBytes(32).toString('base64url')
      const setupTokenExpiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS)
      let user
      try {
        user = await AppUser.create({
          employeeKey,
          identityLinks: [{ issuer: STANDALONE_IDENTITY_ISSUER, subject: employeeKey }],
          displayName: body.displayName.trim(),
          designation: accessMapping.designation,
          homeStoreKey: resolvedStoreKey,
          homeStoreName: resolvedStoreName,
          regionKey: resolvedRegionKey,
          zoneKey: resolvedZoneKey,
          employmentStatus: resolvedEmploymentStatus,
          directorySyncedAt: directoryEmp ? new Date() : null,
          status: 'active',
          authorizationVersion: 1,
          setupTokenHash: hashValue(setupToken),
          setupTokenExpiresAt,
        })
      } catch (error) {
        if (error?.code === 11000) {
          response.status(409).json({ error: 'An account or standalone identity already exists for that employee identifier.' })
          return
        }
        response.status(503).json({ error: 'Employee account could not be created.' })
        return
      }

      const scope = accessRole.code === 'store-manager'
        ? { type: 'store', id: resolvedStoreKey || 'UNASSIGNED' }
        : accessRole.code === 'regional-manager'
          ? { type: 'region', id: resolvedRegionKey }
          : accessRole.code === 'zonal-trainer'
            ? { type: 'zone', id: resolvedZoneKey }
            : accessRole.code === 'ld-admin'
              ? { type: 'organisation', id: 'VMART' }
              : { type: 'self', id: employeeKey }
      const grantSource = (accessRole.code === 'zonal-trainer' || accessRole.code === 'ld-admin')
        ? 'explicit-admin'
        : 'designation-mapping'
      const actorEmployeeKey = request.auth.user.employeeKey
      const occurredAt = new Date()
      const roleAuditEvent = createRoleAuditEvent({
        actorEmployeeKey,
        subjectEmployeeKey: employeeKey,
        eventType: 'role_granted',
        reasonCode: grantSource === 'explicit-admin' ? 'explicit_admin_grant' : 'employee_designation_access',
        route: request.path,
        roleCode: accessRole.code,
        scopeType: scope.type,
        scopeId: scope.id,
        occurredAt,
      })
      const roleHistoryEvent = {
        eventId: roleAuditEvent.eventId,
        action: 'granted',
        newScope: scope,
        actorEmployeeKey,
        reason: grantSource === 'explicit-admin'
          ? 'Explicit Super Admin authorization during account provisioning.'
          : 'Required employee workspace/reviewer access from the supported designation mapping.',
        occurredAt,
        auditEvent: roleAuditEvent,
      }

      let assignment
      try {
        assignment = await RoleAssignment.create({
          employeeKey,
          roleCode: accessRole.code,
          scope,
          grantSource,
          status: 'active',
          grantedByEmployeeKey: actorEmployeeKey,
          reason: roleHistoryEvent.reason,
          assignedAt: occurredAt,
          history: [roleHistoryEvent],
        })
      } catch {
        response.status(503).json({ error: 'The account was created, but its required employee access role could not be assigned. Do not share the setup link; refresh the account and contact an administrator.' })
        return
      }

      if (accessRole.code === 'store-manager' && scope.type === 'store' && scope.id && scope.id !== 'UNASSIGNED') {
        try {
          await reconcilePendingReviewerExceptionsForStore(scope.id)
        } catch {
          // Non-blocking reconciliation.
        }
      }

      const [roleAuditPersisted, roleHistoryPersisted] = await Promise.all([
        persistRoleAuditProjection(roleAuditEvent),
        persistRoleHistoryProjection({
          ...roleHistoryEvent,
          assignmentId: assignment._id,
          employeeKey,
          roleCode: assignment.roleCode,
        }),
      ])

      try {
        await writeAudit({
          actorEmployeeKey,
          subjectEmployeeKey: employeeKey,
          eventType: 'employee_account_created',
          outcome: 'success',
          reasonCode: 'super_admin_created_standalone_account',
          route: request.path,
        })
        await writeAudit({
          actorEmployeeKey,
          subjectEmployeeKey: employeeKey,
          eventType: 'employee_setup_link_issued',
          outcome: 'success',
          reasonCode: 'initial_setup_link',
          route: request.path,
        })
      } catch {
        response.status(503).json({ error: 'The account and employee access role were created, but the audit record could not be confirmed. Refresh the account list before retrying.' })
        return
      }

      response.status(201).json({
        employee: safeEmployeeProjection(user),
        roleAssignment: {
          roleCode: assignment.roleCode,
          label: accessRole.label,
          scope: assignment.scope,
        },
        roleAuditPersisted,
        roleHistoryPersisted,
        setupToken,
        setupTokenExpiresAt,
      })
    })

    router.get('/users/:employeeKey', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const employeeKey = normalizedEmployeeKey(request.params.employeeKey)
      if (!employeeKey) {
        response.status(400).json({ error: 'Invalid employee identifier.' })
        return
      }
      try {
        const user = await AppUser.findOne({ employeeKey })
          .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
          .lean()
        if (!user) {
          response.status(404).json({ error: 'Employee account not found.' })
          return
        }
        response.json({
          employee: safeEmployeeProjection(user),
          roles: await effectiveGrants(employeeKey),
        })
      } catch {
        response.status(503).json({ error: 'Employee account details are temporarily unavailable.' })
      }
    })

    router.put('/users/:employeeKey', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const employeeKey = normalizedEmployeeKey(request.params.employeeKey)
      const body = request.body
      if (!employeeKey) {
        response.status(400).json({ error: 'Invalid employee identifier.' })
        return
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 2
        || !Object.hasOwn(body, 'displayName')
        || !Object.hasOwn(body, 'designation')
        || !validEmployeeText(body.displayName, 120)
        || !validEmployeeText(body.designation, 80)) {
        response.status(400).json({ error: 'Only a valid display name and designation may be edited.' })
        return
      }

      try {
        const mappedAssignments = await RoleAssignment.find({
          employeeKey,
          roleCode: { $in: EMPLOYEE_WORKSPACE_ROLE_CODES },
          status: 'active',
          revokedAt: null,
          'scope.type': 'self',
          'scope.id': employeeKey,
        }).select('roleCode').lean()
        const nextMapping = employeeAccessMapping(body.designation)
        if (mappedAssignments.length
          && (!nextMapping || mappedAssignments.some((assignment) => assignment.roleCode !== nextMapping.roleCode))) {
          response.status(409).json({ error: 'The designation cannot be changed because it would no longer match the employee workspace role. Contact an administrator to review the role mapping first.' })
          return
        }
        const user = await AppUser.findOneAndUpdate(
          { employeeKey },
          { $set: {
            displayName: body.displayName.trim(),
            designation: mappedAssignments.length ? nextMapping.designation : body.designation.trim(),
          } },
          { returnDocument: 'after', runValidators: true },
        ).select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
        if (!user) {
          response.status(404).json({ error: 'Employee account not found.' })
          return
        }
        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
            subjectEmployeeKey: employeeKey,
            eventType: 'employee_details_updated',
            outcome: 'success',
            reasonCode: 'super_admin_updated_profile_fields',
            route: request.path,
          })
        } catch {
          response.status(503).json({ error: 'Employee details were updated, but the audit record could not be confirmed.' })
          return
        }
        response.json({ employee: safeEmployeeProjection(user) })
      } catch {
        response.status(503).json({ error: 'Employee details could not be updated.' })
      }
    })

    router.put('/users/:employeeKey/status', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const employeeKey = normalizedEmployeeKey(request.params.employeeKey)
      const body = request.body
      if (!employeeKey || !body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 1
        || !['active', 'disabled'].includes(body.status)) {
        response.status(400).json({ error: 'Provide a valid employee identifier and account status.' })
        return
      }
      if (body.status === 'disabled'
        && normalizedEmployeeKey(request.auth.user.employeeKey) === employeeKey) {
        response.status(409).json({ error: 'You cannot deactivate your own account.' })
        return
      }

      try {
        const current = await AppUser.findOne({ employeeKey })
        if (!current) {
          response.status(404).json({ error: 'Employee account not found.' })
          return
        }
        if (current.status === body.status) {
          response.status(409).json({ error: `This account is already ${body.status}.` })
          return
        }
        if (body.status === 'disabled' && await RoleAssignment.exists({
          employeeKey,
          roleCode: 'super-admin',
          status: 'active',
          revokedAt: null,
        })) {
          response.status(409).json({ error: 'Super Admin accounts are protected from deactivation. Contact V-Mart IT for account recovery.' })
          return
        }

        const statusUpdate = {
          $set: { status: body.status },
          $inc: { authorizationVersion: 1 },
        }
        if (body.status === 'disabled') {
          statusUpdate.$unset = { setupTokenHash: '', setupTokenExpiresAt: '' }
        }
        const updated = await AppUser.findOneAndUpdate(
          { _id: current._id, status: current.status },
          statusUpdate,
          { returnDocument: 'after', runValidators: true },
        )
        if (!updated) {
          response.status(409).json({ error: 'The account status changed concurrently. Refresh and try again.' })
          return
        }

        let sessionsInvalidated = true
        try {
          await invalidateEmployeeSessions(employeeKey, {
            actorEmployeeKey: request.auth.user.employeeKey,
            reasonCode: body.status === 'disabled' ? 'employee_account_deactivated' : 'employee_account_reactivated',
          })
        } catch {
          sessionsInvalidated = false
        }

        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
            subjectEmployeeKey: employeeKey,
            eventType: body.status === 'disabled' ? 'employee_account_deactivated' : 'employee_account_activated',
            outcome: 'success',
            reasonCode: body.status === 'disabled' ? 'super_admin_deactivated_account' : 'super_admin_activated_account',
            route: request.path,
          })
        } catch {
          response.status(503).json({ error: 'Account status changed, but its audit record could not be confirmed. Verify the account before retrying.' })
          return
        }

        const updatedUser = await AppUser.findById(updated._id)
          .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
          .lean()
        response.json({
          employee: safeEmployeeProjection(updatedUser),
          sessionsInvalidated,
          warning: sessionsInvalidated ? null : 'The account status changed and authentication is blocked by the backend, but session revocation could not be confirmed.',
        })
      } catch {
        response.status(503).json({ error: 'Account status could not be changed.' })
      }
    })

    router.post('/users/:employeeKey/setup-link', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const employeeKey = normalizedEmployeeKey(request.params.employeeKey)
      if (!employeeKey) {
        response.status(400).json({ error: 'Invalid employee identifier.' })
        return
      }
      if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)
        || Object.keys(request.body).length !== 0) {
        response.status(400).json({ error: 'Setup-link requests do not accept data fields.' })
        return
      }
      const setupToken = randomBytes(32).toString('base64url')
      const setupTokenExpiresAt = new Date(Date.now() + SETUP_TOKEN_TTL_MS)
      try {
        const current = await AppUser.findOne({ employeeKey })
          .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
        if (!current) {
          response.status(404).json({ error: 'Employee account not found.' })
          return
        }
        if (current.status !== 'active') {
          response.status(409).json({ error: 'Activate the account before issuing a setup link.' })
          return
        }
        if (current.passwordHash) {
          response.status(409).json({ error: 'This account already has a password. Password reset is not available in this workflow.' })
          return
        }

        const updated = await AppUser.findOneAndUpdate(
          {
            _id: current._id,
            status: 'active',
            passwordHash: { $exists: false },
            setupTokenHash: current.setupTokenHash ?? null,
          },
          {
            $set: {
              setupTokenHash: hashValue(setupToken),
              setupTokenExpiresAt,
            },
          },
          { returnDocument: 'after', runValidators: true },
        )
        if (!updated) {
          response.status(409).json({ error: 'The account changed concurrently. Refresh and try again.' })
          return
        }

        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
            subjectEmployeeKey: employeeKey,
            eventType: 'employee_setup_link_issued',
            outcome: 'success',
            reasonCode: current.setupTokenHash ? 'setup_link_reissued' : 'setup_link_issued',
            route: request.path,
          })
        } catch {
          response.status(503).json({ error: 'A new link was generated, but its audit record could not be confirmed. Issue another link only after checking account history.' })
          return
        }

        response.json({ employeeKey, setupToken, setupTokenExpiresAt })
      } catch {
        response.status(503).json({ error: 'A password setup link could not be issued.' })
      }
    })

    router.get('/users/:employeeKey/account-history', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
      const employeeKey = normalizedEmployeeKey(request.params.employeeKey)
      const paging = pagination(request, response)
      if (!employeeKey || !paging) {
        if (!employeeKey) response.status(400).json({ error: 'Invalid employee identifier.' })
        return
      }
      try {
        const filter = { subjectEmployeeKey: employeeKey, eventType: { $in: EMPLOYEE_ACCOUNT_EVENTS } }
        const [items, total] = await Promise.all([
          AuditLog.find(filter)
            .select(EMPLOYEE_AUDIT_FIELDS)
            .sort({ occurredAt: -1, _id: -1 })
            .skip(paging.skip)
            .limit(paging.limit)
            .lean(),
          AuditLog.countDocuments(filter),
        ])
        response.json({
          items: items.map((event) => ({
            actorEmployeeKey: event.actorEmployeeKey ?? null,
            eventType: event.eventType,
            outcome: event.outcome,
            reasonCode: event.reasonCode,
            occurredAt: event.occurredAt,
          })),
          page: paging.page,
          limit: paging.limit,
          total,
          totalPages: Math.ceil(total / paging.limit),
        })
      } catch {
        response.status(503).json({ error: 'Employee account history is temporarily unavailable.' })
      }
    })
  }

  router.get('/users/:employeeKey/role-assignments', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    try {
      const userExists = await AppUser.exists({ employeeKey: request.params.employeeKey })
      if (!userExists) {
        response.status(404).json({ error: 'Application user not found.' })
        return
      }
      const assignments = await RoleAssignment.find({
        employeeKey: request.params.employeeKey,
        status: 'active',
        revokedAt: null,
      })
        .select('roleCode scope grantSource assignedAt expiresAt grantedByEmployeeKey')
        .sort({ assignedAt: -1, _id: -1 })
        .lean()
      response.json({
        items: assignments.map((assignment) => ({
          id: assignment._id.toString(),
          roleCode: assignment.roleCode,
          scope: assignment.scope,
          grantSource: assignment.grantSource,
          assignedAt: assignment.assignedAt,
          expiresAt: assignment.expiresAt,
          grantedByEmployeeKey: assignment.grantedByEmployeeKey,
        })),
      })
    } catch {
      response.status(503).json({ error: 'Role assignments are temporarily unavailable.' })
    }
  })

  router.get('/users/:employeeKey/role-history', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const paging = pagination(request, response)
    if (!paging) return
    try {
      const filter = { employeeKey: request.params.employeeKey }
      const [legacyEvents, assignments] = await Promise.all([
        RoleAssignmentEvent.find(filter).lean(),
        RoleAssignment.find(filter).select('employeeKey roleCode history').lean(),
      ])
      const eventById = new Map()
      for (const event of legacyEvents) eventById.set(event.eventId || event._id.toString(), event)
      for (const assignment of assignments) {
        for (const event of assignment.history ?? []) {
          eventById.set(event.eventId, {
            ...event,
            assignmentId: assignment._id,
            employeeKey: assignment.employeeKey,
            roleCode: assignment.roleCode,
          })
        }
      }
      const events = [...eventById.values()].sort((left, right) => (
        new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime()
        || String(right.eventId || right._id).localeCompare(String(left.eventId || left._id))
      ))
      const total = events.length
      response.json({
        items: events.slice(paging.skip, paging.skip + paging.limit).map(safeAssignmentEvent),
        page: paging.page,
        limit: paging.limit,
        total,
        totalPages: Math.ceil(total / paging.limit),
      })
    } catch {
      response.status(503).json({ error: 'Role assignment history is temporarily unavailable.' })
    }
  })

  router.post('/role-assignments', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const body = request.body
    const allowedKeys = ['employeeKey', 'roleCode', 'scope', 'reason']
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !allowedKeys.includes(key))
      || Object.keys(body).length !== allowedKeys.length
      || typeof body.employeeKey !== 'string' || typeof body.roleCode !== 'string'
      || !body.scope || typeof body.scope !== 'object' || Array.isArray(body.scope)
      || Object.keys(body.scope).length !== 2
      || typeof body.scope.type !== 'string' || typeof body.scope.id !== 'string'
      || !validReason(body.reason)) {
      response.status(400).json({ error: 'Invalid role assignment request.' })
      return
    }

    const roleCode = normalizeRoleCode(body.roleCode)
    if (!roleCode) {
      response.status(400).json({ error: 'Invalid role code.' })
      return
    }
    if (roleCode === 'super-admin') {
      await auditRoleDenial(request, { reasonCode: 'super_admin_requires_it_bootstrap', subjectEmployeeKey: body.employeeKey, roleCode })
      response.status(409).json({ error: 'Super Admin provisioning is restricted to the controlled V-Mart IT process.' })
      return
    }

    try {
      const [user, role] = await Promise.all([
        AppUser.findOne({ employeeKey: body.employeeKey }),
        RoleDefinition.findOne({ code: roleCode, active: true }),
      ])
      if (!user) {
        response.status(404).json({ error: 'Application user not found.' })
        return
      }
      if (user.status !== 'active' || !user.identityLinks.length) {
        response.status(409).json({ error: 'The application user is inactive or has no linked identity.' })
        return
      }
      if (!role) {
        response.status(400).json({ error: 'Unknown or inactive role.' })
        return
      }
      if (!role.scopeTypes.includes(body.scope.type) || body.scope.id.trim().length === 0 || body.scope.id.length > 120) {
        response.status(400).json({ error: 'The scope is not valid for this role.' })
        return
      }
      if (body.scope.type !== 'self') {
        if (!request.auth.grants.some((grant) => grant.permissions.includes(SCOPE_ADMIN_PERMISSION))) {
          await auditRoleDenial(request, { reasonCode: 'scope_permission_missing', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
          response.status(403).json({ error: 'Access denied.' })
          return
        }
        if (!clickHouseService?.employeeDirectory) {
          await auditRoleDenial(request, { reasonCode: 'scope_verification_unavailable', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
          response.status(503).json({ error: 'Organisation scope verification is unavailable until the approved directory source is configured.' })
          return
        }
        const scopeId = body.scope.id.trim()
        if (body.scope.type === 'store') {
          const storesResult = await clickHouseService.employeeDirectory.listStores({})
          if (storesResult.status !== 'ok') {
            await auditRoleDenial(request, { reasonCode: 'scope_verification_unavailable', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(503).json({ error: 'ClickHouse directory verification is temporarily unavailable.' })
            return
          }
          if (!storesResult.stores.some((store) => store.storeCode === scopeId)) {
            await auditRoleDenial(request, { reasonCode: 'unknown_store_scope', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(400).json({ error: 'The specified store was not found in the ClickHouse employee directory.' })
            return
          }
        } else if (body.scope.type === 'region') {
          const regionsResult = await clickHouseService.employeeDirectory.listRegions('')
          if (regionsResult.status !== 'ok') {
            await auditRoleDenial(request, { reasonCode: 'scope_verification_unavailable', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(503).json({ error: 'ClickHouse directory verification is temporarily unavailable.' })
            return
          }
          if (!regionsResult.regions.includes(scopeId)) {
            await auditRoleDenial(request, { reasonCode: 'unknown_region_scope', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(400).json({ error: 'The specified region was not found in the ClickHouse employee directory.' })
            return
          }
        } else if (body.scope.type === 'zone') {
          const zonesResult = await clickHouseService.employeeDirectory.listZones()
          if (zonesResult.status !== 'ok') {
            await auditRoleDenial(request, { reasonCode: 'scope_verification_unavailable', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(503).json({ error: 'ClickHouse directory verification is temporarily unavailable.' })
            return
          }
          if (!zonesResult.zones.includes(scopeId)) {
            await auditRoleDenial(request, { reasonCode: 'unknown_zone_scope', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(400).json({ error: 'The specified zone was not found in the ClickHouse employee directory.' })
            return
          }
        } else if (body.scope.type === 'organisation') {
          if (!['VMART', 'ALL'].includes(scopeId)) {
            await auditRoleDenial(request, { reasonCode: 'unknown_organisation_scope', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
            response.status(400).json({ error: 'Invalid organisation scope identifier.' })
            return
          }
        } else {
          await auditRoleDenial(request, { reasonCode: 'unsupported_scope_type', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
          response.status(400).json({ error: 'Unsupported scope type.' })
          return
        }
      } else if (body.scope.id !== body.employeeKey) {
        response.status(400).json({ error: 'A self scope must match the target employee key.' })
        return
      }

      const actorEmployeeKey = request.auth.user.employeeKey
      const occurredAt = new Date()
      const auditEvent = createRoleAuditEvent({
        actorEmployeeKey,
        subjectEmployeeKey: body.employeeKey,
        eventType: 'role_granted',
        reasonCode: 'explicit_admin_grant',
        route: request.path,
        roleCode,
        scopeType: body.scope.type,
        scopeId: body.scope.id,
        occurredAt,
      })
      const historyEvent = {
        eventId: auditEvent.eventId,
        action: 'granted',
        newScope: body.scope,
        actorEmployeeKey,
        reason: body.reason.trim(),
        occurredAt,
        auditEvent,
      }
      const assignment = await RoleAssignment.create({
        employeeKey: body.employeeKey,
        roleCode,
        scope: body.scope,
        grantSource: 'explicit-admin',
        status: 'active',
        grantedByEmployeeKey: actorEmployeeKey,
        reason: body.reason.trim(),
        assignedAt: occurredAt,
        history: [historyEvent],
      })
      const [auditPersisted, historyProjectionPersisted] = await Promise.all([
        persistRoleAuditProjection(auditEvent),
        persistRoleHistoryProjection({
          ...historyEvent,
          assignmentId: assignment._id,
          employeeKey: assignment.employeeKey,
          roleCode: assignment.roleCode,
        }),
      ])
      if (roleCode === 'store-manager' && body.scope.type === 'store') {
        try {
          await reconcilePendingReviewerExceptionsForStore(body.scope.id.trim())
        } catch {
          // Non-blocking reconciliation.
        }
      }
      response.status(201).json({ assignment: {
        id: assignment._id.toString(), employeeKey: assignment.employeeKey, roleCode: assignment.roleCode,
        scope: assignment.scope, assignedAt: assignment.assignedAt,
      }, auditPersisted, historyProjectionPersisted })
    } catch (error) {
      if (error?.code === 11000) {
        response.status(409).json({ error: 'This active role assignment already exists.' })
        return
      }
      response.status(error?.status ?? 503).json(error?.status ? error.message : 'Role assignment could not be completed.')
    }
  })

  router.delete('/role-assignments/:assignmentId', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 1 || !validReason(body.reason)) {
      response.status(400).json({ error: 'A safe, nonempty revocation reason is required.' })
      return
    }
    if (!mongoose.isValidObjectId(request.params.assignmentId)) {
      response.status(400).json({ error: 'Invalid role assignment identifier.' })
      return
    }

    try {
      const current = await RoleAssignment.findOne({ _id: request.params.assignmentId, status: 'active' })
      if (!current) {
        response.status(404).json({ error: 'Active role assignment not found.' })
        return
      }
      if (normalizeRoleCode(current.roleCode) === 'super-admin') {
        await auditRoleDenial(request, { reasonCode: 'sole_super_admin_protected', subjectEmployeeKey: current.employeeKey, roleCode: current.roleCode, scope: current.scope })
        response.status(409).json({ error: 'The sole Super Admin cannot be revoked through the application. Contact V-Mart IT for recovery.' })
        return
      }
      if (EMPLOYEE_WORKSPACE_ROLE_CODES.includes(current.roleCode)
        && current.scope.type === 'self'
        && current.scope.id === current.employeeKey
        && await AppUser.exists({ employeeKey: current.employeeKey, status: 'active' })
        && !await hasEmployeeWorkspaceGrant(current.employeeKey, current._id)) {
        response.status(409).json({ error: "Cannot revoke the employee's last self-scoped workspace role. Assign another approved employee role first." })
        return
      }

      const actorEmployeeKey = request.auth.user.employeeKey
      const now = new Date()
      const auditEvent = createRoleAuditEvent({
        actorEmployeeKey,
        subjectEmployeeKey: current.employeeKey,
        eventType: 'role_revoked',
        reasonCode: 'explicit_admin_revocation',
        route: request.path,
        roleCode: current.roleCode,
        scopeType: current.scope.type,
        scopeId: current.scope.id,
        occurredAt: now,
      })
      const historyEvent = {
        eventId: auditEvent.eventId,
        action: 'revoked',
        previousScope: current.scope,
        actorEmployeeKey,
        reason: body.reason.trim(),
        occurredAt: now,
        auditEvent,
      }
      const revoked = await RoleAssignment.findOneAndUpdate(
        { _id: current._id, status: 'active', roleCode: { $ne: 'super-admin' } },
        { $set: { status: 'revoked', revokedAt: now }, $push: { history: historyEvent } },
        { returnDocument: 'after', runValidators: true },
      )
      if (!revoked) {
        await auditRoleDenial(request, {
          reasonCode: 'role_assignment_changed_concurrently',
          subjectEmployeeKey: current.employeeKey,
          roleCode: current.roleCode,
          scope: current.scope,
        })
        response.status(409).json({ error: 'Role assignment has already changed.' })
        return
      }
      const [auditPersisted, historyProjectionPersisted] = await Promise.all([
        persistRoleAuditProjection(auditEvent),
        persistRoleHistoryProjection({
          ...historyEvent,
          assignmentId: revoked._id,
          employeeKey: revoked.employeeKey,
          roleCode: revoked.roleCode,
        }),
      ])
      let sessionsInvalidated = true
      try {
        await invalidateEmployeeSessions(revoked.employeeKey, { actorEmployeeKey, reasonCode: 'role_assignment_revoked' })
      } catch {
        sessionsInvalidated = false
      }
      response.json({
        revoked: true,
        assignmentId: revoked._id.toString(),
        auditPersisted,
        historyProjectionPersisted,
        sessionsInvalidated,
      })
    } catch (error) {
      response.status(503).json({ error: 'Role revocation could not be completed.' })
    }
  })

  router.put('/roles/ld-admin/training-permissions', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 2
      || !Array.isArray(body.permissions) || !validReason(body.reason)
      || body.permissions.some((permission) => typeof permission !== 'string' || !trainingPermissions.has(permission))
      || new Set(body.permissions).size !== body.permissions.length) {
      response.status(400).json({ error: 'Provide a unique approved training-permission subset and a safe, nonempty reason.' })
      return
    }

    try {
      const actorEmployeeKey = request.auth.user.employeeKey
      const role = await RoleDefinition.findOne({ code: 'ld-admin', active: true })
      if (!role) {
        response.status(404).json({ error: 'L&D Admin role definition not found.' })
        return
      }
      if (role.permissionHistory.length >= 500) {
        response.status(409).json({ error: 'L&D permission history requires archiving before another change.' })
        return
      }

      const previousTrainingPermissions = role.permissions.filter((permission) => trainingPermissions.has(permission))
      const preexistingPlatformPermissions = role.permissions.filter((permission) => permission.startsWith('platform.'))
      const requested = new Set(body.permissions)
      const nextPermissions = [
        ...role.permissions.filter((permission) => !trainingPermissions.has(permission) && !permission.startsWith('platform.')),
        ...body.permissions,
      ]
      const occurredAt = new Date()
      const auditEvents = []
      for (const permissionKey of trainingPermissions) {
        const wasGranted = previousTrainingPermissions.includes(permissionKey)
        const isGranted = requested.has(permissionKey)
        if (wasGranted !== isGranted) {
          auditEvents.push(createRoleAuditEvent({
            actorEmployeeKey,
            eventType: 'role_permissions_updated',
            reasonCode: isGranted ? 'training_permission_granted' : 'training_permission_revoked',
            permissionKey,
            roleCode: 'ld-admin',
            occurredAt,
          }))
        }
      }
      for (const permissionKey of preexistingPlatformPermissions) {
        auditEvents.push(createRoleAuditEvent({
          actorEmployeeKey,
          eventType: 'role_permissions_updated',
          reasonCode: 'platform_permission_removed_from_ld_admin',
          permissionKey,
          roleCode: 'ld-admin',
          occurredAt,
        }))
      }

      const permissionHistory = {
        version: role.version + 1,
        actorEmployeeKey,
        reason: body.reason.trim(),
        previousPermissions: role.permissions,
        newPermissions: nextPermissions,
        occurredAt,
        auditEvents,
      }
      const updated = await RoleDefinition.findOneAndUpdate(
        { _id: role._id, version: role.version },
        { $set: { permissions: nextPermissions }, $inc: { version: 1 }, $push: { permissionHistory } },
        { returnDocument: 'after', runValidators: true },
      )
      if (!updated) {
        response.status(409).json({ error: 'L&D permissions changed concurrently; reload and retry.' })
        return
      }
      const auditResults = await Promise.all(auditEvents.map(persistRoleAuditProjection))
      let sessionsInvalidated = true
      try {
        const employeeKeys = await RoleAssignment.distinct('employeeKey', { roleCode: 'ld-admin', status: 'active', revokedAt: null })
        for (const employeeKey of employeeKeys) {
          await invalidateEmployeeSessions(employeeKey, { actorEmployeeKey, reasonCode: 'training_permissions_changed' })
        }
      } catch {
        sessionsInvalidated = false
      }
      response.json({
        roleCode: updated.code,
        permissions: updated.permissions,
        version: updated.version,
        auditPersisted: auditResults.every(Boolean),
        sessionsInvalidated,
      })
    } catch {
      response.status(503).json({ error: 'L&D permissions could not be updated.' })
    }
  })

  router.get('/audit-history', authenticate, requirePermission('platform.audit.read'), async (request, response) => {
    const paging = pagination(request, response)
    if (!paging) return

    try {
      const [total, assignmentSources, roleSources] = await Promise.all([
        AuditLog.countDocuments({}),
        RoleAssignment.find({ 'history.0': { $exists: true } }).select('history.auditEvent').lean(),
        RoleDefinition.find({ 'permissionHistory.0': { $exists: true } }).select('permissionHistory.auditEvents').lean(),
      ])
      const canonicalEventsById = new Map([
        ...assignmentSources.flatMap((assignment) => (assignment.history ?? []).map((entry) => entry.auditEvent)),
        ...roleSources.flatMap((role) => (role.permissionHistory ?? []).flatMap((entry) => entry.auditEvents)),
      ].filter((event) => event?.eventId).map((event) => [event.eventId, event]))
      const canonicalEvents = [...canonicalEventsById.values()]
      const canonicalIds = [...canonicalEventsById.keys()]
      const projectedIds = canonicalIds.length
        ? new Set((await AuditLog.find({ eventId: { $in: canonicalIds } }).select('eventId').lean()).map(({ eventId }) => eventId))
        : new Set()
      const missingProjectionCount = canonicalIds.filter((eventId) => !projectedIds.has(eventId)).length
      const records = await AuditLog.find({})
        .select(AUDIT_FIELDS)
        .sort({ occurredAt: -1, _id: -1 })
        .limit(paging.skip + paging.limit + missingProjectionCount)
        .lean()
      const recordsById = new Map(records.map((record) => [record.eventId || record._id.toString(), record]))
      for (const event of canonicalEvents) recordsById.set(event.eventId, event)
      const mergedRecords = [...recordsById.values()].sort((left, right) => (
        new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime()
        || String(right.eventId || right._id).localeCompare(String(left.eventId || left._id))
      ))
      const pageRecords = mergedRecords.slice(paging.skip, paging.skip + paging.limit)

      response.json({
        items: pageRecords.map((record) => ({
          id: record.eventId || record._id.toString(),
          actorEmployeeKey: record.actorEmployeeKey ?? null,
          subjectEmployeeKey: record.subjectEmployeeKey ?? null,
          eventType: record.eventType,
          outcome: record.outcome,
          reasonCode: record.reasonCode,
          route: record.route ?? null,
          permissionKey: record.permissionKey ?? null,
          roleCode: record.roleCode ?? null,
          scopeType: record.scopeType ?? null,
          scopeId: record.scopeId ?? null,
          occurredAt: record.occurredAt,
        })),
        page: paging.page,
        limit: paging.limit,
        total: total + missingProjectionCount,
        totalPages: Math.ceil((total + missingProjectionCount) / paging.limit),
      })
    } catch {
      response.status(503).json({ error: 'Audit history is temporarily unavailable.' })
    }
  })

  async function enrichDirectoryEmployees(employees) {
    const empCodes = employees.map((item) => item.EMP_CODE).filter(Boolean)
    if (empCodes.length === 0) return []

    const [users, assignments] = await Promise.all([
      AppUser.find({ employeeKey: { $in: empCodes } })
        .select('employeeKey status designation homeStoreKey regionKey zoneKey +passwordHash')
        .lean(),
      ConversionOjtAssignment.find({ employeeKey: { $in: empCodes } })
        .select('employeeKey designation checklistSnapshot status cycleId dueAt assignedAt reviewerConfigurationPending')
        .sort({ assignedAt: -1 })
        .lean(),
    ])

    const userByKey = new Map(users.map((user) => [user.employeeKey, user]))
    const assignmentByKey = new Map()
    for (const assignment of assignments) {
      if (!assignmentByKey.has(assignment.employeeKey)) {
        assignmentByKey.set(assignment.employeeKey, assignment)
      }
    }

    return employees.map((emp) => {
      const user = userByKey.get(emp.EMP_CODE) || null
      const assignment = assignmentByKey.get(emp.EMP_CODE) || null
      const mapping = employeeAccessMapping(emp.DESIGNATION_NAME)
      return {
        ...emp,
        provisionableRole: mapping ? { roleCode: mapping.roleCode, designation: mapping.designation } : null,
        accountStatus: user
          ? {
              exists: true,
              active: user.status === 'active',
              status: user.status,
              passwordSetupPending: !user.passwordHash,
              employeeKey: user.employeeKey,
              designation: user.designation,
              homeStoreKey: user.homeStoreKey ?? null,
              regionKey: user.regionKey ?? null,
              zoneKey: user.zoneKey ?? null,
            }
          : {
              exists: false,
              active: false,
              status: null,
              passwordSetupPending: false,
              employeeKey: null,
              designation: null,
              homeStoreKey: null,
              regionKey: null,
              zoneKey: null,
            },
        ojtAssignmentStatus: assignment
          ? {
              exists: true,
              assignmentId: assignment._id,
              checklistCode: assignment.checklistSnapshot?.code || assignment.designation || null,
              checklistName: assignment.checklistSnapshot?.title || null,
              status: assignment.status,
              cycleId: assignment.cycleId,
              dueDate: assignment.dueAt ?? null,
              dueAt: assignment.dueAt ?? null,
              assignedAt: assignment.assignedAt,
              reviewerConfigurationPending: Boolean(assignment.reviewerConfigurationPending),
            }
          : {
              exists: false,
              assignmentId: null,
              checklistCode: null,
              checklistName: null,
              status: null,
              cycleId: null,
              dueDate: null,
              dueAt: null,
              assignedAt: null,
              reviewerConfigurationPending: false,
            },
      }
    })
  }

  router.get('/directory/zones', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (_request, response) => {
    if (!clickHouseService?.employeeDirectory) {
      response.status(503).json({ error: 'Employee directory service is not configured.' })
      return
    }
    const result = await clickHouseService.employeeDirectory.listZones()
    if (result.status !== 'ok') {
      response.status(503).json({ error: 'ClickHouse employee directory is temporarily unavailable.' })
      return
    }
    response.json({ zones: result.zones })
  })

  router.get('/directory/regions', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    if (!clickHouseService?.employeeDirectory) {
      response.status(503).json({ error: 'Employee directory service is not configured.' })
      return
    }
    const zone = typeof request.query.zone === 'string' ? request.query.zone : ''
    const result = await clickHouseService.employeeDirectory.listRegions(zone)
    if (result.status !== 'ok') {
      response.status(503).json({ error: 'ClickHouse employee directory is temporarily unavailable.' })
      return
    }
    response.json({ regions: result.regions })
  })

  router.get('/directory/stores', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    if (!clickHouseService?.employeeDirectory) {
      response.status(503).json({ error: 'Employee directory service is not configured.' })
      return
    }
    const zone = typeof request.query.zone === 'string' ? request.query.zone : ''
    const region = typeof request.query.region === 'string' ? request.query.region : ''
    const result = await clickHouseService.employeeDirectory.listStores({ zone, region })
    if (result.status !== 'ok') {
      response.status(503).json({ error: 'ClickHouse employee directory is temporarily unavailable.' })
      return
    }
    response.json({ stores: result.stores })
  })

  router.get('/directory/employees', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    if (!clickHouseService?.employeeDirectory) {
      response.status(503).json({ error: 'Employee directory service is not configured.' })
      return
    }
    try {
      const result = await clickHouseService.employeeDirectory.listEmployees({
        zone: typeof request.query.zone === 'string' ? request.query.zone : '',
        region: typeof request.query.region === 'string' ? request.query.region : '',
        storeCode: typeof request.query.storeCode === 'string' ? request.query.storeCode : '',
        search: typeof request.query.search === 'string' ? request.query.search : '',
        designation: typeof request.query.designation === 'string' ? request.query.designation : '',
        employmentStatus: typeof request.query.employmentStatus === 'string' ? request.query.employmentStatus : '',
        page: request.query.page,
        limit: request.query.limit,
      })
      if (result.status !== 'ok') {
        response.status(503).json({ error: 'ClickHouse employee directory is temporarily unavailable.' })
        return
      }
      const items = await enrichDirectoryEmployees(result.employees)
      response.json({ items, pagination: result.pagination })
    } catch {
      response.status(503).json({ error: 'Employee directory is temporarily unavailable.' })
    }
  })

  router.get('/directory/employees/:employeeCode', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    if (!clickHouseService?.employeeLookup) {
      response.status(503).json({ error: 'Employee directory service is not configured.' })
      return
    }
    try {
      const lookup = await clickHouseService.employeeLookup.lookupByEmployeeCode(request.params.employeeCode)
      if (lookup.status === 'invalid_employee_code') {
        response.status(400).json({ error: 'Employee code is invalid.' })
        return
      }
      if (lookup.status === 'not_found') {
        response.status(404).json({ error: 'Employee not found in ClickHouse directory.' })
        return
      }
      if (lookup.status === 'duplicate_records') {
        response.status(409).json({ error: 'Multiple employee records found for this employee code.' })
        return
      }
      if (lookup.status !== 'found' || !lookup.employee) {
        response.status(503).json({ error: 'ClickHouse employee directory is temporarily unavailable.' })
        return
      }
      const [item] = await enrichDirectoryEmployees([{ ...lookup.employee, eligibility: lookup.eligibility }])
      response.json({ employee: item })
    } catch {
      response.status(503).json({ error: 'Employee directory is temporarily unavailable.' })
    }
  })

  router.get('/directory/stores/:storeCode/reviewers', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const storeCode = typeof request.params.storeCode === 'string' ? request.params.storeCode.trim() : ''
    if (!storeCode) {
      response.status(400).json({ error: 'Store code is required.' })
      return
    }
    try {
      const assignments = await RoleAssignment.find({
        roleCode: 'store-manager',
        status: 'active',
        revokedAt: null,
        'scope.type': 'store',
        'scope.id': storeCode,
      }).lean()
      const employeeKeys = [...new Set(assignments.map((a) => a.employeeKey))]
      const users = employeeKeys.length
        ? await AppUser.find({ employeeKey: { $in: employeeKeys } })
          .select('employeeKey displayName designation status homeStoreKey')
          .lean()
        : []
      const userByKey = new Map(users.map((u) => [u.employeeKey, u]))
      response.json({
        storeCode,
        reviewers: assignments.map((a) => ({
          id: a._id,
          roleCode: a.roleCode,
          employeeKey: a.employeeKey,
          assignedAt: a.assignedAt || a.createdAt,
          user: userByKey.get(a.employeeKey) || null,
        })),
      })
    } catch {
      response.status(503).json({ error: 'Store reviewers could not be loaded.' })
    }
  })

  router.post('/directory/stores/:storeCode/reviewers', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const storeCode = typeof request.params.storeCode === 'string' ? request.params.storeCode.trim() : ''
    const { roleCode, employeeKey: rawKey, reason: rawReason } = request.body || {}
    const employeeKey = typeof rawKey === 'string' ? rawKey.trim() : ''
    const reason = typeof rawReason === 'string' ? rawReason.trim() : ''

    if (!storeCode || roleCode !== 'store-manager' || !employeeKey || !reason) {
      response.status(400).json({ error: 'Store code, valid reviewer role, employee key, and reason are required.' })
      return
    }

    if (!clickHouseService?.employeeLookup) {
      response.status(503).json({ error: 'ClickHouse employee lookup is not configured.' })
      return
    }

    try {
      const user = await AppUser.findOne({ employeeKey, status: 'active' }).select('employeeKey displayName designation status homeStoreKey').lean()
      if (!user) {
        response.status(404).json({ error: 'An active application account was not found for this employee.' })
        return
      }

      const lookup = await clickHouseService.employeeLookup.lookupByEmployeeCode(employeeKey)
      if (lookup.status !== 'found' || !lookup.employee) {
        response.status(404).json({ error: 'Employee was not found in ClickHouse directory.' })
        return
      }
      if (!lookup.eligibility?.eligible) {
        response.status(409).json({ error: 'Employee is not eligible for reviewer provisioning based on employment status.' })
        return
      }
      if ((lookup.employee.STORE_CODE || '').trim() !== storeCode) {
        response.status(409).json({ error: 'Employee does not belong to the selected store in ClickHouse.' })
        return
      }

      const normDesig = (lookup.employee.DESIGNATION_NAME || '').trim().toLowerCase()
      const validDesig = roleCode === 'floor-manager'
        ? normDesig === 'floor manager'
        : ['store manager', 'asm', 'store manager / asm'].includes(normDesig)
      if (!validDesig) {
        response.status(409).json({ error: `Employee designation (${lookup.employee.DESIGNATION_NAME || 'Unknown'}) does not match ${roleCode}.` })
        return
      }

      const existingDuplicate = await RoleAssignment.findOne({
        employeeKey,
        roleCode,
        status: 'active',
        revokedAt: null,
        'scope.type': 'store',
        'scope.id': storeCode,
      }).lean()
      if (existingDuplicate) {
        response.status(409).json({ error: `${employeeKey} is already assigned as an active ${roleCode} for store ${storeCode}.` })
        return
      }

      const roleDef = mockRoleDefinitions.find((r) => r.code === roleCode)
      if (roleDef) {
        await RoleDefinition.updateOne({ code: roleCode }, { $setOnInsert: roleDef }, { upsert: true })
      }

      const actorEmployeeKey = request.auth.user.employeeKey
      const occurredAt = new Date()
      await AppUser.updateOne(
        { employeeKey },
        {
          $set: {
            homeStoreKey: storeCode,
            homeStoreName: (lookup.employee.STORE_NAME || '').trim() || null,
            regionKey: (lookup.employee.REGION || '').trim() || null,
            zoneKey: (lookup.employee.ZONE || '').trim() || null,
            employmentStatus: (lookup.employee.EMPLOYMENT_STATUS || '').trim() || null,
            directorySyncedAt: occurredAt,
          },
        },
      )

      const roleAuditEvent = createRoleAuditEvent({
        actorEmployeeKey,
        subjectEmployeeKey: employeeKey,
        eventType: 'role_granted',
        reasonCode: 'store_reviewer_assigned',
        route: request.path,
        roleCode,
        scopeType: 'store',
        scopeId: storeCode,
        occurredAt,
      })
      const roleHistoryEvent = {
        eventId: roleAuditEvent.eventId,
        action: 'granted',
        newScope: { type: 'store', id: storeCode },
        actorEmployeeKey,
        reason,
        occurredAt,
        auditEvent: roleAuditEvent,
      }
      const assignment = await RoleAssignment.create({
        employeeKey,
        roleCode,
        scope: { type: 'store', id: storeCode },
        status: 'active',
        grantSource: 'explicit-admin',
        grantedByEmployeeKey: actorEmployeeKey,
        reason,
        assignedAt: occurredAt,
        history: [roleHistoryEvent],
      })

      await Promise.all([
        persistRoleAuditProjection(roleAuditEvent),
        persistRoleHistoryProjection({
          ...roleHistoryEvent,
          assignmentId: assignment._id,
          employeeKey,
          roleCode,
        }),
        writeAudit({
          actorEmployeeKey,
          subjectEmployeeKey: employeeKey,
          eventType: 'store_reviewer_provisioned',
          outcome: 'success',
          reasonCode: 'store_reviewer_assigned',
          route: request.originalUrl,
          roleCode,
          scopeType: 'store',
          scopeId: storeCode,
        }),
      ])

      const reconciliation = await reconcilePendingReviewerExceptionsForStore(storeCode)

      response.status(201).json({
        reviewer: {
          id: assignment._id,
          roleCode,
          employeeKey,
          storeCode,
        },
        reconciliation,
      })
    } catch {
      response.status(503).json({ error: 'Store reviewer provisioning failed.' })
    }
  })

  router.post('/leadership-assignments', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const body = request.body || {}
    const roleCode = typeof body.roleCode === 'string' ? body.roleCode.trim() : ''
    const scopeIdInput = typeof body.scopeId === 'string' ? body.scopeId.trim() : ''
    const reason = typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 240)
      : 'Assigned via Super Admin leadership & admin role assignment.'

    const allowedRoles = {
      'regional-manager': { scopeType: 'region', designation: 'Regional Manager' },
      'zonal-trainer': { scopeType: 'zone', designation: 'Zonal Trainer' },
      'ld-admin': { scopeType: 'organisation', designation: 'L&D Admin' },
    }
    const roleMeta = allowedRoles[roleCode]
    if (!roleMeta) {
      response.status(400).json({ error: 'Select Regional Manager, Zonal Trainer, or L&D Admin.' })
      return
    }

    const rawKeys = Array.isArray(body.employeeKeys) ? body.employeeKeys : []
    const employeeKeys = [...new Set(
      rawKeys
        .map((k) => (typeof k === 'string' ? k.trim().toUpperCase() : ''))
        .filter((k) => k.length > 0 && k.length <= 120),
    )]
    if (employeeKeys.length === 0) {
      response.status(400).json({ error: 'Provide at least one employee code.' })
      return
    }
    if (employeeKeys.length > 500) {
      response.status(400).json({ error: 'Upload or enter at most 500 employee codes at a time.' })
      return
    }

    const roleDef = mockRoleDefinitions.find((r) => r.code === roleCode)
    if (roleDef) {
      await RoleDefinition.updateOne({ code: roleCode }, { $setOnInsert: roleDef }, { upsert: true })
    }

    const actorEmployeeKey = request.auth.user.employeeKey
    const occurredAt = new Date()
    const results = []
    let assigned = 0
    let alreadyAssigned = 0
    let failed = 0

    for (const employeeKey of employeeKeys) {
      try {
        let user = await AppUser.findOne({ employeeKey }).lean()
        let emp = null
        if (clickHouseService?.employeeLookup) {
          const lookup = await clickHouseService.employeeLookup.lookupByEmployeeCode(employeeKey)
          if (lookup.status === 'found' && lookup.employee) {
            if (!lookup.eligibility?.eligible) {
              failed += 1
              results.push({ employeeKey, status: 'failed', reason: `Ineligible employment status (${lookup.employee.EMPLOYMENT_STATUS || 'unknown'}).` })
              continue
            }
            emp = lookup.employee
          } else if (!user) {
            failed += 1
            results.push({ employeeKey, status: 'failed', reason: 'Employee code not found in ClickHouse directory.' })
            continue
          }
        } else if (!user) {
          failed += 1
          results.push({ employeeKey, status: 'failed', reason: 'Employee account does not exist and ClickHouse directory is unavailable.' })
          continue
        }

        const resolvedScopeId = roleCode === 'ld-admin'
          ? 'VMART'
          : (scopeIdInput
            || (roleCode === 'regional-manager' ? (emp?.REGION || user?.regionKey || '').trim() : (emp?.ZONE || user?.zoneKey || '').trim()))

        if (!resolvedScopeId) {
          failed += 1
          results.push({ employeeKey, status: 'failed', reason: `Missing ${roleMeta.scopeType} scope for ${roleCode}.` })
          continue
        }

        if (!user) {
          user = (await AppUser.create({
            employeeKey,
            identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: employeeKey }],
            displayName: (emp?.EMPLOYEE_NAME || employeeKey).trim(),
            designation: roleMeta.designation,
            homeStoreKey: (emp?.STORE_CODE || '').trim() || null,
            homeStoreName: (emp?.STORE_NAME || '').trim() || null,
            regionKey: (emp?.REGION || '').trim() || null,
            zoneKey: (emp?.ZONE || '').trim() || null,
            employmentStatus: (emp?.EMPLOYMENT_STATUS || '').trim() || null,
            directorySyncedAt: occurredAt,
            status: 'active',
            authorizationVersion: 1,
          })).toObject()
        } else if (emp) {
          await AppUser.updateOne(
            { _id: user._id },
            {
              $set: {
                homeStoreKey: (emp.STORE_CODE || '').trim() || user.homeStoreKey || null,
                homeStoreName: (emp.STORE_NAME || '').trim() || user.homeStoreName || null,
                regionKey: (emp.REGION || '').trim() || user.regionKey || null,
                zoneKey: (emp.ZONE || '').trim() || user.zoneKey || null,
                employmentStatus: (emp.EMPLOYMENT_STATUS || '').trim() || user.employmentStatus || null,
                directorySyncedAt: occurredAt,
              },
            },
          )
        }

        const existingGrant = await RoleAssignment.findOne({
          employeeKey,
          roleCode,
          'scope.type': roleMeta.scopeType,
          'scope.id': resolvedScopeId,
          status: 'active',
          revokedAt: null,
        }).lean()

        if (existingGrant) {
          alreadyAssigned += 1
          results.push({ employeeKey, status: 'already_assigned', scope: `${roleMeta.scopeType}: ${resolvedScopeId}` })
          continue
        }

        const auditEvent = createRoleAuditEvent({
          actorEmployeeKey,
          subjectEmployeeKey: employeeKey,
          eventType: 'role_granted',
          reasonCode: 'leadership_bulk_assigned',
          route: request.path,
          roleCode,
          scopeType: roleMeta.scopeType,
          scopeId: resolvedScopeId,
          occurredAt,
        })
        const historyEvent = {
          eventId: auditEvent.eventId,
          action: 'granted',
          newScope: { type: roleMeta.scopeType, id: resolvedScopeId },
          actorEmployeeKey,
          reason,
          occurredAt,
          auditEvent,
        }
        const assignment = await RoleAssignment.create({
          employeeKey,
          roleCode,
          scope: { type: roleMeta.scopeType, id: resolvedScopeId },
          status: 'active',
          grantSource: 'explicit-admin',
          grantedByEmployeeKey: actorEmployeeKey,
          reason,
          assignedAt: occurredAt,
          history: [historyEvent],
        })
        await Promise.all([
          persistRoleAuditProjection(auditEvent),
          persistRoleHistoryProjection({
            ...historyEvent,
            assignmentId: assignment._id,
            employeeKey,
            roleCode,
          }),
        ])
        assigned += 1
        results.push({ employeeKey, status: 'assigned', scope: `${roleMeta.scopeType}: ${resolvedScopeId}` })
      } catch {
        failed += 1
        results.push({ employeeKey, status: 'failed', reason: 'Unexpected error while assigning role.' })
      }
    }

    response.status(201).json({
      summary: { total: employeeKeys.length, assigned, alreadyAssigned, failed },
      results,
    })
  })

  router.get('/reviewer-exceptions', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (_request, response) => {
    try {
      const pending = await ConversionOjtAssignment.find({
        status: 'submitted',
        reviewerConfigurationPending: true,
      })
        .select('employeeKey designation reviewStoreKey reviewerExceptionReason submissionHistory assignedAt dueAt updatedAt')
        .sort({ updatedAt: -1 })
        .limit(200)
        .lean()
      const employeeKeys = [...new Set(pending.map((item) => item.employeeKey))]
      const users = employeeKeys.length
        ? await AppUser.find({ employeeKey: { $in: employeeKeys } })
          .select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey')
          .lean()
        : []
      const userByKey = new Map(users.map((user) => [user.employeeKey, user]))
      response.json({
        items: pending.map((item) => {
          const user = userByKey.get(item.employeeKey)
          const latestAttempt = item.submissionHistory?.at(-1)
          return {
            assignmentId: item._id.toString(),
            employeeKey: item.employeeKey,
            displayName: user?.displayName || item.employeeKey,
            designation: item.designation,
            storeKey: item.reviewStoreKey || user?.homeStoreKey || null,
            storeName: user?.homeStoreName || null,
            regionKey: user?.regionKey || null,
            zoneKey: user?.zoneKey || null,
            reasonCode: item.reviewerExceptionReason || 'no_eligible_store_reviewer',
            attemptNumber: latestAttempt?.attemptNumber ?? 1,
            submittedAt: latestAttempt?.submittedAt ?? item.updatedAt,
            dueAt: item.dueAt ?? null,
          }
        }),
      })
    } catch {
      response.status(503).json({ error: 'Pending reviewer exceptions could not be loaded.' })
    }
  })

  router.post('/reviewer-exceptions/reconcile', authenticate, requireCsrf, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const storeCode = typeof request.body?.storeCode === 'string' ? request.body.storeCode.trim() : ''
    try {
      const storeKeys = storeCode
        ? [storeCode]
        : await ConversionOjtAssignment.distinct('reviewStoreKey', {
          status: 'submitted',
          reviewerConfigurationPending: true,
          reviewStoreKey: { $ne: null },
        })
      let updated = 0
      let resolved = 0
      let pendingException = 0
      for (const key of storeKeys) {
        if (!key) continue
        const res = await reconcilePendingReviewerExceptionsForStore(key)
        updated += res.updated
        resolved += res.resolved
        pendingException += res.pendingException
      }
      response.json({ reconciledStores: storeKeys.length, updated, resolved, pendingException })
    } catch {
      response.status(503).json({ error: 'Reviewer exception reconciliation failed.' })
    }
  })

  return router
}
