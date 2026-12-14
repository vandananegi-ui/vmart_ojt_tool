import AppUser from '../models/AppUser.js'
import AuthSession from '../models/AuthSession.js'
import { writeAudit } from './audit.js'
import { cookieValue, csrfTokenMatches, hashValue, sessionCookieNames, setSessionCookies, touchSession } from './session.js'

const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function isLoopbackRequest(request) {
  return loopbackAddresses.has(request.socket.remoteAddress)
}

function isSameOriginLoopbackRequest(request) {
  const expectedOrigin = `http://127.0.0.1:${request.socket.localPort}`
  const frontendOrigin = request.app?.locals?.devFrontendOrigin
  const origin = request.get('origin')
  return isLoopbackRequest(request) && (origin === expectedOrigin || (frontendOrigin && origin === frontendOrigin))
}

function isTrustedOriginRequest(request, frontendOrigin) {
  const origin = request.get('origin')
  if (!origin) return false
  if (frontendOrigin && origin === frontendOrigin) return true
  return isSameOriginLoopbackRequest(request)
}

async function deny(request, response, reasonCode, statusCode, eventType = 'access_denied', details = {}) {
  try {
    await writeAudit({
      actorEmployeeKey: request.auth?.user?.employeeKey ?? null,
      eventType,
      outcome: 'denied',
      reasonCode,
      route: request.path,
      ...details,
    })
  } catch {
    // The request remains denied even if the audit store is unavailable.
  }
  response.status(statusCode).json({ error: statusCode === 503 ? 'Authentication is unavailable.' : 'Access denied.' })
}

export function requireAuthentication({ enabled, idleMs, secureCookies = false }) {
  return async function authenticate(request, response, next) {
    if (!enabled) {
      response.status(503).json({ error: 'Authentication is not configured.' })
      return
    }
    const cookieNames = sessionCookieNames(secureCookies)
    const rawSessionToken = cookieValue(request, cookieNames.session)
    if (!rawSessionToken) {
      await deny(request, response, 'session_missing', 401)
      return
    }

    try {
      const session = await AuthSession.findOne({ tokenHash: hashValue(rawSessionToken), revokedAt: null }).select('+csrfTokenHash')
      if (!session) {
        await deny(request, response, 'session_invalid', 401)
        return
      }

      if (session.authenticationMethod === 'development-mock' && !isLoopbackRequest(request)) {
        await deny(request, response, 'mock_auth_non_loopback', 403)
        return
      }

      const now = new Date()
      if (session.idleExpiresAt <= now || session.absoluteExpiresAt <= now || session.expiresAt <= now) {
        session.revokedAt = now
        await session.save()
        await deny(request, response, 'session_expired', 401, 'session_expired', { subjectEmployeeKey: session.employeeKey })
        return
      }

      const user = await AppUser.findOne({ _id: session.userId, employeeKey: session.employeeKey, status: 'active' })
      if (!user || user.authorizationVersion !== session.authorizationVersion) {
        session.revokedAt = now
        await session.save()
        await deny(request, response, 'user_disabled_or_access_changed', 401, 'access_denied', { subjectEmployeeKey: session.employeeKey })
        return
      }

      request.auth = { user, session }
      const idleExpiresAt = await touchSession(session, { now, idleMs })
      const csrfToken = cookieValue(request, cookieNames.csrf)
      if (csrfToken) {
        const expiresAt = new Date(Math.min(idleExpiresAt.getTime(), session.absoluteExpiresAt.getTime()))
        setSessionCookies(response, {
          sessionToken: rawSessionToken,
          csrfToken,
          maxAgeSeconds: Math.max(1, (expiresAt.getTime() - Date.now()) / 1000),
          secure: secureCookies,
        })
      }
      next()
    } catch {
      response.status(503).json({ error: 'Authentication is temporarily unavailable.' })
    }
  }
}

export function requireLocalOrigin(request, response, next) {
  if (!isSameOriginLoopbackRequest(request)) {
    void deny(request, response, 'mock_origin_rejected', 403)
    return
  }
  next()
}

export function requireTrustedOrigin(frontendOrigin) {
  return function trustedOrigin(request, response, next) {
    if (!isTrustedOriginRequest(request, frontendOrigin)) {
      void deny(request, response, 'origin_rejected', 403)
      return
    }
    next()
  }
}

export function requireCsrf(request, response, next) {
  const headerToken = request.get('x-csrf-token')
  const secureCookies = request.app?.locals?.secureAuthCookies === true
  const frontendOrigin = request.app?.locals?.frontendOrigin
  const cookieToken = cookieValue(request, sessionCookieNames(secureCookies).csrf)
  const headerMatchesCookie = typeof headerToken === 'string'
    && typeof cookieToken === 'string'
    && Buffer.from(headerToken).equals(Buffer.from(cookieToken))

  if (!isTrustedOriginRequest(request, frontendOrigin)
    || !headerMatchesCookie
    || !csrfTokenMatches(headerToken, request.auth.session.csrfTokenHash)) {
    void deny(request, response, 'csrf_or_origin_rejected', 403, 'access_denied', { subjectEmployeeKey: request.auth.user.employeeKey })
    return
  }
  next()
}
