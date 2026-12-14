import { Router } from 'express'
import AuthSession from '../models/AuthSession.js'
import { writeAudit } from '../security/audit.js'
import { requireAuthentication, requireCsrf, requireLocalOrigin } from '../security/authentication.js'
import { clearSessionCookies, createSession, setSessionCookies } from '../security/session.js'
import { provisionMockIdentity } from '../dev/mockProvisioning.js'

export function createAuthRouter({ mockAuthEnabled, idleMs, absoluteMs }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs })

  if (mockAuthEnabled) {
    router.post('/mock', requireLocalOrigin, async (request, response) => {
      const body = request.body
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 1
        || typeof body.identityKey !== 'string') {
        await writeAudit({ eventType: 'login_denied', outcome: 'denied', reasonCode: 'invalid_mock_login_shape', route: request.path })
        response.status(400).json({ error: 'Invalid development identity request.' })
        return
      }

      try {
        const provisioned = await provisionMockIdentity(body.identityKey)
        if (!provisioned) {
          await writeAudit({ eventType: 'login_denied', outcome: 'denied', reasonCode: 'unknown_or_disabled_mock_identity', route: request.path })
          response.status(401).json({ error: 'Development identity could not be authenticated.' })
          return
        }

        const { user, fixture } = provisioned
        const { session, sessionToken, csrfToken, expiresAt } = await createSession({
          user,
          idleMs,
          absoluteMs,
        })

        try {
          await writeAudit({
            actorEmployeeKey: user.employeeKey,
            subjectEmployeeKey: user.employeeKey,
            eventType: 'login_succeeded',
            outcome: 'success',
            reasonCode: 'development_mock_identity',
            route: request.path,
            roleCode: fixture.roleCode,
            scopeType: fixture.scope.type,
            scopeId: fixture.scope.id,
          })
        } catch {
          session.revokedAt = new Date()
          await session.save()
          response.status(503).json({ error: 'Authentication is temporarily unavailable.' })
          return
        }

        const maxAgeSeconds = Math.max(1, (expiresAt.getTime() - Date.now()) / 1000)
        setSessionCookies(response, { sessionToken, csrfToken, maxAgeSeconds })
        response.status(200).json({
          authenticated: true,
          authenticationMode: 'development-mock',
          user: {
            employeeKey: user.employeeKey,
            displayName: fixture.displayName,
            designation: fixture.designation,
          },
          expiresAt,
        })
      } catch {
        response.status(503).json({ error: 'Authentication is temporarily unavailable.' })
      }
    })
  } else {
    router.post('/mock', (_request, response) => response.status(404).json({ error: 'Not found.' }))
  }

  router.post('/logout', authenticate, requireCsrf, async (request, response) => {
    try {
      const now = new Date()
      request.auth.session.revokedAt = now
      await request.auth.session.save()
      await writeAudit({
        actorEmployeeKey: request.auth.user.employeeKey,
        subjectEmployeeKey: request.auth.user.employeeKey,
        eventType: 'logout',
        outcome: 'success',
        reasonCode: 'user_logout',
        route: request.path,
      })
      clearSessionCookies(response)
      response.status(200).json({ authenticated: false, message: 'Logged out.' })
    } catch {
      response.status(503).json({ error: 'Logout could not be completed.' })
    }
  })

  return router
}
