import { Router } from 'express'
import { getMockIdentityFixture, mockIdentityFixtures } from '../dev/roleCatalog.js'
import { getDevelopmentSuperAdminFixture } from '../dev/mockProvisioning.js'
import { writeAudit } from '../security/audit.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { effectiveGrants, requirePermission, requireScopeRead, requireStoreReviewFor } from '../security/authorization.js'

async function denySelfApproval(request, response) {
  try {
    await writeAudit({
    actorEmployeeKey: request.auth.user.employeeKey,
    subjectEmployeeKey: request.auth.user.employeeKey,
    eventType: 'self_approval_denied',
    outcome: 'denied',
    reasonCode: 'reviewer_is_submission_owner',
    route: request.path,
    })
  } catch {
    // Self-approval remains denied if its audit record cannot be written.
  }
  response.status(403).json({ error: 'Access denied.' })
}

export function createDevelopmentRouter({ idleMs }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: true, idleMs })

  router.get('/protected/me', authenticate, requirePermission('profile.read.self'), async (request, response) => {
    const fixture = Object.values(mockIdentityFixtures).find((identity) => identity.employeeKey === request.auth.user.employeeKey)
      ?? (await getDevelopmentSuperAdminFixture(request.auth.user.employeeKey))?.fixture
    if (!fixture || request.auth.session.authenticationMethod !== 'development-mock') {
      response.status(404).json({ error: 'Not found.' })
      return
    }

    response.json({
      employeeKey: request.auth.user.employeeKey,
      displayName: fixture.displayName,
      designation: fixture.designation,
      authenticationMode: 'development-mock',
      syntheticIdentity: true,
      expiresAt: request.auth.session.expiresAt,
    })
  })

  router.get('/protected/access', authenticate, requirePermission('roles.read.self'), async (request, response) => {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      response.json({ roles: grants.map(({ roleCode, label, permissions, scope, grantSource }) => ({ roleCode, label, permissions, scope, grantSource })) })
    } catch {
      response.status(503).json({ error: 'Authorisation is temporarily unavailable.' })
    }
  })

  router.get('/protected/scopes/:scopeType/:scopeId', authenticate, requireScopeRead, (request, response) => {
    response.json({
      authorized: true,
      scope: { type: request.auth.scopeGrant.scope.type, id: request.auth.scopeGrant.scope.id },
      demonstrationOnly: true,
    })
  })

  router.post('/protected/review-check', authenticate, requireCsrf, requirePermission('conversion.review.store'), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 1
      || typeof body.ownerIdentityKey !== 'string') {
      response.status(400).json({ error: 'A predefined synthetic owner identity is required.' })
      return
    }

    const owner = getMockIdentityFixture(body.ownerIdentityKey)
    if (!owner) {
      response.status(400).json({ error: 'A predefined synthetic owner identity is required.' })
      return
    }
    if (owner.employeeKey === request.auth.user.employeeKey) {
      await denySelfApproval(request, response)
      return
    }

    try {
      if (!await requireStoreReviewFor(owner.homeStoreKey, request, response)) return
      await writeAudit({
        actorEmployeeKey: request.auth.user.employeeKey,
        subjectEmployeeKey: owner.employeeKey,
        eventType: 'review_authorization_checked',
        outcome: 'success',
        reasonCode: 'synthetic_scope_check_only',
        route: request.path,
        permissionKey: 'conversion.review.store',
        scopeType: 'store',
        scopeId: owner.homeStoreKey,
      })
      response.json({ authorized: true, demonstrationOnly: true, reviewPerformed: false })
    } catch {
      response.status(503).json({ error: 'Authorisation is temporarily unavailable.' })
    }
  })

  return router
}
