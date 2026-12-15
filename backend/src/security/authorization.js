import RoleAssignment from '../models/RoleAssignment.js'
import RoleDefinition from '../models/RoleDefinition.js'
import { writeAudit } from './audit.js'

const allowedScopeTypes = new Set(['self', 'store', 'region', 'zone', 'organisation', 'platform'])

export async function effectiveGrants(employeeKey, now = new Date()) {
  const assignments = await RoleAssignment.find({
    employeeKey,
    status: 'active',
    revokedAt: null,
    assignedAt: { $lte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).lean()

  if (!assignments.length) return []
  const roleCodes = [...new Set(assignments.map((assignment) => assignment.roleCode))]
  const definitions = await RoleDefinition.find({ code: { $in: roleCodes }, active: true }).lean()
  const definitionByCode = new Map(definitions.map((definition) => [definition.code, definition]))

  return assignments.flatMap((assignment) => {
    const role = definitionByCode.get(assignment.roleCode)
    if (!role) return []
    return [{
      roleCode: role.code,
      label: role.label,
      permissions: role.code === 'super-admin'
        ? role.permissions
        : role.permissions.filter((permission) => {
          if (permission.startsWith('platform.')) return false
          const scopedPermission = permission.match(
            /^(?:scope\.read|conversion\.(?:assignment|progress)\.read|conversion\.review|training\.reports\.read)\.(store|region|zone|organisation)$/,
          )
          return !scopedPermission || scopedPermission[1] === assignment.scope.type
        }),
      scope: assignment.scope,
      grantSource: assignment.grantSource,
    }]
  })
}

async function authorizationDenied(request, response, permissionKey, reasonCode = 'permission_missing', scope = {}, message = 'Access denied.') {
  try {
    await writeAudit({
      actorEmployeeKey: request.auth.user.employeeKey,
      eventType: 'access_denied',
      outcome: 'denied',
      reasonCode,
      route: request.path,
      permissionKey,
      ...scope,
    })
  } catch {
    // The protected operation remains denied if the audit write fails.
  }
  response.status(403).json({ error: message })
}

export function requirePermission(permissionKey, denialMessage = 'Access denied.') {
  return async function permissionGuard(request, response, next) {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      if (!grants.some((grant) => grant.permissions.includes(permissionKey))) {
        await authorizationDenied(request, response, permissionKey, 'permission_missing', {}, denialMessage)
        return
      }
      request.auth.grants = grants
      next()
    } catch {
      response.status(503).json({ error: 'Authorisation is temporarily unavailable.' })
    }
  }
}

export async function findScopeGrant(employeeKey, scopeType, scopeId, now = new Date()) {
  if (!allowedScopeTypes.has(scopeType) || typeof scopeId !== 'string' || scopeId.length > 120) return null
  const permissionKey = `scope.read.${scopeType}`
  const grants = await effectiveGrants(employeeKey, now)
  return grants.find((grant) => grant.scope.type === scopeType
    && grant.scope.id === scopeId
    && grant.permissions.includes(permissionKey)) ?? null
}

export async function requireScopeRead(request, response, next) {
  const { scopeType, scopeId } = request.params
  const permissionKey = `scope.read.${scopeType}`
  try {
    const grant = await findScopeGrant(request.auth.user.employeeKey, scopeType, scopeId)
    if (!grant) {
      await authorizationDenied(request, response, permissionKey, 'scope_outside_grant', { scopeType, scopeId })
      return
    }
    request.auth.scopeGrant = grant
    next()
  } catch {
    response.status(503).json({ error: 'Authorisation is temporarily unavailable.' })
  }
}

export async function requireStoreReviewFor(storeKey, request, response) {
  const permissionKey = 'conversion.review.store'
  const grant = await findScopeGrant(request.auth.user.employeeKey, 'store', storeKey)
  if (grant?.permissions.includes(permissionKey)) return true
  await authorizationDenied(request, response, permissionKey, 'review_outside_store_scope', { scopeType: 'store', scopeId: storeKey })
  return false
}

export { allowedScopeTypes }
