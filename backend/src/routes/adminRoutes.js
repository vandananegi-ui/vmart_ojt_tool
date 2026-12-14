import { Router } from 'express'
import mongoose from 'mongoose'
import AppUser from '../models/AppUser.js'
import AuditLog from '../models/AuditLog.js'
import RoleAssignment from '../models/RoleAssignment.js'
import RoleAssignmentEvent from '../models/RoleAssignmentEvent.js'
import RoleDefinition from '../models/RoleDefinition.js'
import { mockRoleDefinitions } from '../dev/roleCatalog.js'
import { invalidateEmployeeSessions } from '../security/sessionInvalidation.js'
import { writeAudit } from '../security/audit.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { effectiveGrants, requirePermission } from '../security/authorization.js'
import { withAdminTransaction } from '../security/adminTransactions.js'

const DEFAULT_PAGE = 1
const DEFAULT_LIMIT = 25
const MAX_PAGE = 1000
const MAX_LIMIT = 100
const ROLE_ADMIN_PERMISSION = 'platform.role_assignment.manage'
const SCOPE_ADMIN_PERMISSION = 'platform.scope.manage'
const trainingPermissions = new Set(
  mockRoleDefinitions.find((role) => role.code === 'ld-admin').permissions.filter((permission) => permission.startsWith('training.')),
)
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

function adminRequestError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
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
    id: event._id.toString(),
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

export function createAdminRouter({ mockAuthEnabled, idleMs }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs })

  router.get('/role-catalog', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (_request, response) => {
    try {
      const roles = await RoleDefinition.find({ active: true })
        .select('code label permissions scopeTypes sensitive version -_id')
        .sort({ code: 1 })
        .lean()
      response.json({ roles })
    } catch {
      response.status(503).json({ error: 'Role catalog is temporarily unavailable.' })
    }
  })

  router.get('/users', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const paging = pagination(request, response)
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''
    if (!paging) return
    if (search.length < 2 || search.length > 64) {
      response.status(400).json({ error: 'Search must contain between 2 and 64 characters.' })
      return
    }

    try {
      const filter = { employeeKey: { $regex: `^${search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, $options: 'i' } }
      const [users, total] = await Promise.all([
        AppUser.find(filter).select('employeeKey status createdAt').sort({ employeeKey: 1 }).skip(paging.skip).limit(paging.limit).lean(),
        AppUser.countDocuments(filter),
      ])
      const items = await Promise.all(users.map(async (user) => ({
        employeeKey: user.employeeKey,
        status: user.status,
        createdAt: user.createdAt,
        roles: await effectiveGrants(user.employeeKey),
      })))
      response.json({ items, page: paging.page, limit: paging.limit, total, totalPages: Math.ceil(total / paging.limit) })
    } catch {
      response.status(503).json({ error: 'Application user search is temporarily unavailable.' })
    }
  })

  router.get('/users/:employeeKey/role-history', authenticate, requirePermission(ROLE_ADMIN_PERMISSION), async (request, response) => {
    const paging = pagination(request, response)
    if (!paging) return
    try {
      const filter = { employeeKey: request.params.employeeKey }
      const [events, total] = await Promise.all([
        RoleAssignmentEvent.find(filter).sort({ occurredAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).lean(),
        RoleAssignmentEvent.countDocuments(filter),
      ])
      response.json({ items: events.map(safeAssignmentEvent), page: paging.page, limit: paging.limit, total, totalPages: Math.ceil(total / paging.limit) })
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
        await auditRoleDenial(request, { reasonCode: 'scope_verification_unavailable', subjectEmployeeKey: body.employeeKey, roleCode: body.roleCode, scope: body.scope })
        response.status(503).json({ error: 'Organisation scope verification is unavailable until the approved directory source is configured.' })
        return
      }
      if (body.scope.id !== body.employeeKey) {
        response.status(400).json({ error: 'A self scope must match the target employee key.' })
        return
      }

      const actorEmployeeKey = request.auth.user.employeeKey
      const assignment = await withAdminTransaction(async (session) => {
        const [currentUser, currentRole] = await Promise.all([
          AppUser.findOne({ employeeKey: body.employeeKey }).session(session),
          RoleDefinition.findOne({ code: roleCode, active: true }).session(session),
        ])
        if (!currentUser) throw adminRequestError(404, 'Application user not found.')
        if (currentUser.status !== 'active' || !currentUser.identityLinks.length) {
          throw adminRequestError(409, 'The application user is inactive or has no linked identity.')
        }
        if (!currentRole) throw adminRequestError(400, 'Unknown or inactive role.')
        if (!currentRole.scopeTypes.includes(body.scope.type)) throw adminRequestError(400, 'The scope is not valid for this role.')

        const [created] = await RoleAssignment.create([{
          employeeKey: body.employeeKey,
          roleCode,
          scope: body.scope,
          grantSource: 'explicit-admin',
          status: 'active',
          grantedByEmployeeKey: actorEmployeeKey,
          reason: body.reason.trim(),
        }], { session })
        await RoleAssignmentEvent.create([{
          assignmentId: created._id,
          employeeKey: body.employeeKey,
          roleCode,
          action: 'granted',
          newScope: body.scope,
          actorEmployeeKey,
          reason: body.reason.trim(),
        }], { session })
        await writeAudit({
          actorEmployeeKey,
          subjectEmployeeKey: body.employeeKey,
          eventType: 'role_granted',
          outcome: 'success',
          reasonCode: 'explicit_admin_grant',
          roleCode,
          scopeType: body.scope.type,
          scopeId: body.scope.id,
        }, { session })
        return created
      })
      response.status(201).json({ assignment: {
        id: assignment._id.toString(), employeeKey: assignment.employeeKey, roleCode: assignment.roleCode,
        scope: assignment.scope, assignedAt: assignment.assignedAt,
      } })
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

      const actorEmployeeKey = request.auth.user.employeeKey
      const result = await withAdminTransaction(async (session) => {
        const fresh = await RoleAssignment.findOne({ _id: current._id, status: 'active' }).session(session)
        if (!fresh) return { status: 409, error: 'Role assignment has already changed.' }
        if (normalizeRoleCode(fresh.roleCode) === 'super-admin') return { status: 409, error: 'The sole Super Admin cannot be revoked through the application. Contact V-Mart IT for recovery.' }

        const now = new Date()
        const revoked = await RoleAssignment.findOneAndUpdate(
          { _id: fresh._id, status: 'active' },
          { $set: { status: 'revoked', revokedAt: now } },
          { returnDocument: 'after', session },
        )
        if (!revoked) return { status: 409, error: 'Role assignment has already changed.' }
        await RoleAssignmentEvent.create([{
          assignmentId: revoked._id,
          employeeKey: revoked.employeeKey,
          roleCode: revoked.roleCode,
          action: 'revoked',
          previousScope: revoked.scope,
          actorEmployeeKey,
          reason: body.reason.trim(),
          occurredAt: now,
        }], { session })
        await writeAudit({
          actorEmployeeKey,
          subjectEmployeeKey: revoked.employeeKey,
          eventType: 'role_revoked',
          outcome: 'success',
          reasonCode: 'explicit_admin_revocation',
          roleCode: revoked.roleCode,
          scopeType: revoked.scope.type,
          scopeId: revoked.scope.id,
        }, { session })
        await invalidateEmployeeSessions(revoked.employeeKey, { actorEmployeeKey, reasonCode: 'role_assignment_revoked', session })
        return { status: 200, assignmentId: revoked._id.toString() }
      })
      if (result.status !== 200) {
        response.status(result.status).json({ error: result.error })
        return
      }
      response.json({ revoked: true, assignmentId: result.assignmentId })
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
      const result = await withAdminTransaction(async (session) => {
        const role = await RoleDefinition.findOne({ code: 'ld-admin', active: true }).session(session)
        if (!role) return { status: 404, error: 'L&D Admin role definition not found.' }

        const previousTrainingPermissions = role.permissions.filter((permission) => trainingPermissions.has(permission))
        const preexistingPlatformPermissions = role.permissions.filter((permission) => permission.startsWith('platform.'))
        const requested = new Set(body.permissions)
        const nextPermissions = [
          ...role.permissions.filter((permission) => !trainingPermissions.has(permission) && !permission.startsWith('platform.')),
          ...body.permissions,
        ]
        const updated = await RoleDefinition.findOneAndUpdate(
          { _id: role._id, version: role.version },
          { $set: { permissions: nextPermissions }, $inc: { version: 1 } },
          { returnDocument: 'after', session },
        )
        if (!updated) return { status: 409, error: 'L&D permissions changed concurrently; reload and retry.' }

        for (const permissionKey of trainingPermissions) {
          const wasGranted = previousTrainingPermissions.includes(permissionKey)
          const isGranted = requested.has(permissionKey)
          if (wasGranted !== isGranted) {
            await writeAudit({
              actorEmployeeKey,
              eventType: 'role_permissions_updated',
              outcome: 'success',
              reasonCode: isGranted ? 'training_permission_granted' : 'training_permission_revoked',
              permissionKey,
              roleCode: 'ld-admin',
            }, { session })
          }
        }
        for (const permissionKey of preexistingPlatformPermissions) {
          await writeAudit({
            actorEmployeeKey,
            eventType: 'role_permissions_updated',
            outcome: 'success',
            reasonCode: 'platform_permission_removed_from_ld_admin',
            permissionKey,
            roleCode: 'ld-admin',
          }, { session })
        }

        const employeeKeys = await RoleAssignment.distinct('employeeKey', { roleCode: 'ld-admin', status: 'active', revokedAt: null }).session(session)
        for (const employeeKey of employeeKeys) {
          await invalidateEmployeeSessions(employeeKey, {
            actorEmployeeKey,
            reasonCode: 'training_permissions_changed',
            session,
          })
        }
        return { status: 200, roleCode: updated.code, permissions: updated.permissions, version: updated.version }
      })
      if (result.status !== 200) {
        response.status(result.status).json({ error: result.error })
        return
      }
      response.json({ roleCode: result.roleCode, permissions: result.permissions, version: result.version })
    } catch {
      response.status(503).json({ error: 'L&D permissions could not be updated.' })
    }
  })

  router.get('/audit-history', authenticate, requirePermission('platform.audit.read'), async (request, response) => {
    const paging = pagination(request, response)
    if (!paging) return

    try {
      const [records, total] = await Promise.all([
        AuditLog.find({})
          .select(AUDIT_FIELDS)
          .sort({ occurredAt: -1, _id: -1 })
          .skip(paging.skip)
          .limit(paging.limit)
          .lean(),
        AuditLog.countDocuments({}),
      ])

      response.json({
        items: records.map((record) => ({
          id: record._id.toString(),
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
        total,
        totalPages: Math.ceil(total / paging.limit),
      })
    } catch {
      response.status(503).json({ error: 'Audit history is temporarily unavailable.' })
    }
  })

  return router
}
