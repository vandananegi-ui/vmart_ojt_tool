import { Router } from 'express'
import AuthSession from '../models/AuthSession.js'
import AppUser from '../models/AppUser.js'
import LoginAttempt from '../models/LoginAttempt.js'
import { getMockIdentityFixture } from '../dev/roleCatalog.js'
import { getDevelopmentSuperAdminFixture } from '../dev/mockProvisioning.js'
import { writeAudit } from '../security/audit.js'
import { requireAuthentication, requireCsrf, requireLocalOrigin, requireTrustedOrigin } from '../security/authentication.js'
import { clearSessionCookies, createSession, setSessionCookies } from '../security/session.js'
import { hashValue } from '../security/session.js'
import { hashPassword, verifyPassword } from '../security/passwords.js'
import { effectiveGrants, requirePermission } from '../security/authorization.js'
import { provisionMockIdentity } from '../dev/mockProvisioning.js'
import { ensureInitialOjtAssignmentForEmployee, syncEmployeeFromClickHouse } from '../services/employeeDirectorySyncService.js'

const MAX_LOGIN_FAILURES = 5
const LOGIN_LOCK_MS = 15 * 60 * 1000
const LOGIN_WINDOW_MS = 30 * 60 * 1000
const SETUP_IP_ATTEMPT_LIMIT = 30
const SETUP_TOKEN_ATTEMPT_LIMIT = 8
const SETUP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000
const GENERIC_LOGIN_ERROR = 'Sign-in failed. Check your username and password or contact an administrator.'
const SELF_ACCESS_ERROR = 'Your sign-in succeeded, but this account is missing the access required for the employee workspace. Contact your administrator.'
const GENERIC_SETUP_ERROR = 'This setup link is invalid, expired, or already used. Request a new link from your administrator.'
const dummyPasswordHash = hashPassword('not-a-real-user-password')

async function consumeSetupAttempt(key, limit, now) {
  let attempt = await LoginAttempt.findOne({ key })
  if (attempt?.expiresAt <= now) {
    await LoginAttempt.deleteOne({ _id: attempt._id })
    attempt = null
  }
  if (attempt?.lockedUntil && attempt.lockedUntil > now) return false

  attempt = await LoginAttempt.findOneAndUpdate(
    { key },
    { $inc: { failures: 1 }, $set: { expiresAt: new Date(now.getTime() + SETUP_ATTEMPT_WINDOW_MS) } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
  if (attempt.failures > limit) {
    await LoginAttempt.updateOne(
      { _id: attempt._id },
      { $set: { lockedUntil: new Date(now.getTime() + SETUP_ATTEMPT_WINDOW_MS) } },
    )
    return false
  }
  return true
}

async function allowSetupAttempt(request, tokenHash, now) {
  const address = request.socket.remoteAddress || 'unknown'
  const ipKey = hashValue(`employee-setup-ip:${address}`)
  const tokenKey = hashValue(`employee-setup-token:${tokenHash}`)
  const ipAllowed = await consumeSetupAttempt(ipKey, SETUP_IP_ATTEMPT_LIMIT, now)
  const tokenAllowed = await consumeSetupAttempt(tokenKey, SETUP_TOKEN_ATTEMPT_LIMIT, now)
  return { allowed: ipAllowed && tokenAllowed, tokenKey }
}

async function failedLogin(key, now) {
  let attempt = await LoginAttempt.findOne({ key })
  if (attempt?.expiresAt <= now) {
    await LoginAttempt.deleteOne({ _id: attempt._id })
    attempt = null
  }
  if (attempt?.lockedUntil && attempt.lockedUntil > now) return true

  attempt = await LoginAttempt.findOneAndUpdate(
    { key },
    { $inc: { failures: 1 }, $set: { expiresAt: new Date(now.getTime() + LOGIN_WINDOW_MS) } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
  if (attempt.failures >= MAX_LOGIN_FAILURES) {
    await LoginAttempt.updateOne({ _id: attempt._id }, { $set: { lockedUntil: new Date(now.getTime() + LOGIN_LOCK_MS) } })
    return true
  }
  return false
}

export function createAuthRouter({
  mockAuthEnabled,
  standaloneAuthEnabled = false,
  idleMs,
  absoluteMs,
  secureCookies = false,
  frontendOrigin = null,
  clickHouseService = null,
}) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled || standaloneAuthEnabled, idleMs, secureCookies })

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
          authenticationMethod: 'development-mock',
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
        setSessionCookies(response, { sessionToken, csrfToken, maxAgeSeconds, secure: secureCookies })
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

  if (standaloneAuthEnabled) {
    router.post('/login', requireTrustedOrigin(frontendOrigin), async (request, response) => {
      const body = request.body
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).length !== 2
        || typeof body.username !== 'string'
        || typeof body.password !== 'string'
        || body.username.trim().length < 1
        || body.username.trim().length > 120
        || body.password.length > 1024) {
        response.status(401).json({ error: GENERIC_LOGIN_ERROR })
        return
      }

      const employeeKey = body.username.trim().toUpperCase()
      const attemptKey = hashValue(employeeKey)
      const now = new Date()
      try {
        const existingAttempt = await LoginAttempt.findOne({ key: attemptKey })
        if (existingAttempt?.lockedUntil && existingAttempt.lockedUntil > now) {
          await verifyPassword(body.password, await dummyPasswordHash)
          await writeAudit({ eventType: 'login_denied', outcome: 'denied', reasonCode: 'standalone_login_rate_limited', route: request.path })
          response.status(401).json({ error: GENERIC_LOGIN_ERROR })
          return
        }

        const rawUsername = body.username.trim()
        const isDevDemoLogin = process.env.NODE_ENV === 'development' && body.password === ''
        const isEmployeeCodeAutoLogin = body.password === '' && Boolean(clickHouseService?.employeeLookup)

        if (isEmployeeCodeAutoLogin) {
          const syncResult = await syncEmployeeFromClickHouse(employeeKey, {
            clickHouseService,
            actorEmployeeKey: 'SYSTEM:auth-empcode-login',
            route: request.path,
            allowProvision: true,
            now,
          })
          const allowedAutoRoles = new Set(['associate', 'floor-manager', 'store-manager'])
          const explicitLeadershipGrant = syncResult.user
            ? await AppUser.db.model('RoleAssignment').exists({
              employeeKey: syncResult.user.employeeKey,
              roleCode: { $in: ['regional-manager', 'zonal-trainer', 'ld-admin'] },
              status: 'active',
              revokedAt: null,
            })
            : false
          const isExplicitLeadershipWithoutPassword = Boolean(
            explicitLeadershipGrant
            && syncResult.user?.status === 'active'
            && !syncResult.user?.passwordHash,
          )
          if (syncResult.status !== 'synced'
            || !syncResult.user
            || syncResult.user.status !== 'active'
            || (!allowedAutoRoles.has(syncResult.mapping?.roleCode) && !isExplicitLeadershipWithoutPassword)) {
            await writeAudit({
              actorEmployeeKey: employeeKey,
              subjectEmployeeKey: employeeKey,
              eventType: 'login_denied',
              outcome: 'denied',
              reasonCode: syncResult.status === 'ineligible' ? 'clickhouse_ineligible_status' : 'empcode_auto_login_denied',
              route: request.path,
            })
            response.status(401).json({ error: GENERIC_LOGIN_ERROR })
            return
          }

          await LoginAttempt.deleteOne({ key: attemptKey })
          try {
            await ensureInitialOjtAssignmentForEmployee({
              employeeKey: syncResult.user.employeeKey,
              actorEmployeeKey: 'SYSTEM:auth-login-ojt',
              now,
            })
          } catch {
            // Non-blocking: login succeeds even if initial OJT provisioning is deferred.
          }
          const { session, sessionToken, csrfToken, expiresAt } = await createSession({
            user: syncResult.user,
            idleMs,
            absoluteMs,
            authenticationMethod: 'standalone-password',
          })
          try {
            await writeAudit({
              actorEmployeeKey: syncResult.user.employeeKey,
              subjectEmployeeKey: syncResult.user.employeeKey,
              eventType: 'login_succeeded',
              outcome: 'success',
              reasonCode: 'empcode_auto_login_succeeded',
              route: request.path,
            })
          } catch {
            // Non-blocking.
          }
          setSessionCookies(response, { sessionToken, csrfToken, expiresAt, secure: secureCookies })
          response.json({ authenticated: true, expiresAt: session.expiresAt })
          return
        }

        let user = await AppUser.findOne({ employeeKey }).select('+passwordHash')
        if (!user && isDevDemoLogin) {
          user = await AppUser.findOne({
            displayName: new RegExp(`^${rawUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
          }).select('+passwordHash')
        }
        const passwordMatches = isDevDemoLogin
          ? Boolean(user && user.status === 'active')
          : await verifyPassword(body.password, user?.passwordHash ?? await dummyPasswordHash)
        if (!user || !passwordMatches || user.status !== 'active' || (!isDevDemoLogin && !user.passwordHash)) {
          const locked = await failedLogin(attemptKey, now)
          await writeAudit({
            eventType: 'login_denied',
            outcome: 'denied',
            reasonCode: locked ? 'standalone_login_rate_limited' : 'standalone_credentials_rejected',
            route: request.path,
          })
          response.status(401).json({ error: GENERIC_LOGIN_ERROR })
          return
        }

        await LoginAttempt.deleteOne({ key: attemptKey })
        const syncResult = await syncEmployeeFromClickHouse(user.employeeKey, {
          clickHouseService,
          actorEmployeeKey: 'SYSTEM:auth-login-sync',
          route: request.path,
          allowProvision: false,
          now,
        })
        if (syncResult.status === 'ineligible') {
          const refreshed = await AppUser.findOne({ employeeKey: user.employeeKey }).select('status').lean()
          if (!refreshed || refreshed.status !== 'active') {
            await writeAudit({
              actorEmployeeKey: user.employeeKey,
              subjectEmployeeKey: user.employeeKey,
              eventType: 'login_denied',
              outcome: 'denied',
              reasonCode: 'clickhouse_ineligible_status',
              route: request.path,
            })
            response.status(401).json({ error: GENERIC_LOGIN_ERROR })
            return
          }
        }
        try {
          await ensureInitialOjtAssignmentForEmployee({
            employeeKey: user.employeeKey,
            actorEmployeeKey: 'SYSTEM:auth-login-ojt',
            now,
          })
        } catch {
          // Non-blocking: login succeeds even if initial OJT provisioning is deferred.
        }
        const activeUser = syncResult.user || user
        const { session, sessionToken, csrfToken, expiresAt } = await createSession({
          user: activeUser,
          idleMs,
          absoluteMs,
          authenticationMethod: 'standalone-password',
        })
        try {
          await writeAudit({
            actorEmployeeKey: user.employeeKey,
            subjectEmployeeKey: user.employeeKey,
            eventType: 'login_succeeded',
            outcome: 'success',
            reasonCode: 'standalone_password',
            route: request.path,
          })
        } catch {
          session.revokedAt = new Date()
          await session.save()
          response.status(503).json({ error: 'Authentication is temporarily unavailable.' })
          return
        }
        setSessionCookies(response, {
          sessionToken,
          csrfToken,
          maxAgeSeconds: Math.max(1, (expiresAt.getTime() - Date.now()) / 1000),
          secure: secureCookies,
        })
        response.status(200).json({ authenticated: true, authenticationMode: 'standalone-password', expiresAt })
      } catch {
        response.status(503).json({ error: 'Authentication is temporarily unavailable.' })
      }
    })
  } else {
    router.post('/login', (_request, response) => response.status(404).json({ error: 'Not found.' }))
  }

  if (standaloneAuthEnabled) {
    const trustedOrigin = requireTrustedOrigin(frontendOrigin)

    router.post('/setup/verify', trustedOrigin, async (request, response) => {
      const body = request.body
      const validShape = body && typeof body === 'object' && !Array.isArray(body)
        && Object.keys(body).length === 1 && Object.hasOwn(body, 'token')
      const presentedToken = validShape && typeof body.token === 'string'
        && /^[A-Za-z0-9_-]{43}$/.test(body.token)
        ? body.token
        : null
      const tokenHash = hashValue(presentedToken || 'invalid-setup-token')
      const now = new Date()
      try {
        const { allowed } = await allowSetupAttempt(request, tokenHash, now)
        if (!allowed) {
          response.status(429).json({ error: 'Too many setup attempts. Try again later or request a new link.' })
          return
        }
        if (!presentedToken) {
          response.status(400).json({ error: GENERIC_SETUP_ERROR })
          return
        }
        const user = await AppUser.findOne({
          setupTokenHash: tokenHash,
          setupTokenExpiresAt: { $gt: now },
          status: 'active',
          passwordHash: { $exists: false },
        }).select('_id')
        if (!user) {
          response.status(400).json({ error: GENERIC_SETUP_ERROR })
          return
        }
        response.json({ valid: true })
      } catch {
        response.status(503).json({ error: 'Password setup is temporarily unavailable.' })
      }
    })

    router.post('/setup/password', trustedOrigin, async (request, response) => {
      const body = request.body
      const presentedToken = typeof body?.token === 'string'
        && /^[A-Za-z0-9_-]{43}$/.test(body.token)
        ? body.token
        : null
      const tokenHash = hashValue(presentedToken || 'invalid-setup-token')
      const now = new Date()
      try {
        const { allowed, tokenKey } = await allowSetupAttempt(request, tokenHash, now)
        if (!allowed) {
          response.status(429).json({ error: 'Too many setup attempts. Try again later or request a new link.' })
          return
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).length !== 2
          || !presentedToken
          || typeof body.password !== 'string') {
          response.status(400).json({ error: GENERIC_SETUP_ERROR })
          return
        }

        const user = await AppUser.findOne({
          setupTokenHash: tokenHash,
          setupTokenExpiresAt: { $gt: now },
          status: 'active',
          passwordHash: { $exists: false },
        }).select('employeeKey')
        if (!user) {
          response.status(400).json({ error: GENERIC_SETUP_ERROR })
          return
        }
        const preSetupSync = await syncEmployeeFromClickHouse(user.employeeKey, {
          clickHouseService,
          actorEmployeeKey: 'SYSTEM:auth-setup-sync',
          route: request.path,
          allowProvision: false,
          now,
        })
        if (preSetupSync.status === 'ineligible') {
          const refreshed = await AppUser.findOne({ employeeKey: user.employeeKey }).select('status').lean()
          if (!refreshed || refreshed.status !== 'active') {
            response.status(400).json({ error: GENERIC_SETUP_ERROR })
            return
          }
        }
        if (body.password.length < 12 || body.password.length > 1024) {
          response.status(400).json({ error: 'Password must be between 12 and 1024 characters.' })
          return
        }

        const passwordHash = await hashPassword(body.password)
        const configured = await AppUser.findOneAndUpdate(
          {
            _id: user._id,
            setupTokenHash: tokenHash,
            setupTokenExpiresAt: { $gt: new Date() },
            status: 'active',
            passwordHash: { $exists: false },
          },
          {
            $set: { passwordHash },
            $unset: { setupTokenHash: '', setupTokenExpiresAt: '' },
          },
          { returnDocument: 'after', runValidators: true },
        ).select('employeeKey')
        if (!configured) {
          response.status(400).json({ error: GENERIC_SETUP_ERROR })
          return
        }

        await LoginAttempt.deleteOne({ key: tokenKey })
        try {
          await ensureInitialOjtAssignmentForEmployee({
            employeeKey: configured.employeeKey,
            actorEmployeeKey: 'SYSTEM:auth-setup-ojt',
            now,
          })
        } catch {
          // Non-blocking: initial OJT provisioning will also be ensured at login.
        }
        await writeAudit({
          actorEmployeeKey: configured.employeeKey,
          subjectEmployeeKey: configured.employeeKey,
          eventType: 'employee_initial_password_configured',
          outcome: 'success',
          reasonCode: 'single_use_setup_link',
          route: request.path,
        })
        response.json({ configured: true })
      } catch {
        response.status(503).json({ error: 'Password setup could not be confirmed. Contact your administrator before retrying.' })
      }
    })
  } else {
    router.post('/setup/verify', (_request, response) => response.status(404).json({ error: 'Not found.' }))
    router.post('/setup/password', (_request, response) => response.status(404).json({ error: 'Not found.' }))
  }

  async function syncAuthenticatedEmployee(request, response, next) {
    if (request.auth?.session?.authenticationMethod === 'development-mock') {
      next()
      return
    }
    try {
      const syncResult = await syncEmployeeFromClickHouse(request.auth.user.employeeKey, {
        clickHouseService,
        actorEmployeeKey: 'SYSTEM:auth-session-sync',
        route: request.path,
        allowProvision: false,
      })
      if (syncResult.status === 'ineligible') {
        const refreshed = await AppUser.findOne({ employeeKey: request.auth.user.employeeKey }).select('status').lean()
        if (!refreshed || refreshed.status !== 'active') {
          clearSessionCookies(response, { secure: secureCookies })
          response.status(401).json({ error: 'Authentication is required.' })
          return
        }
      }
      if (syncResult.user) {
        request.auth.user = {
          ...(typeof request.auth.user.toObject === 'function' ? request.auth.user.toObject() : request.auth.user),
          displayName: syncResult.user.displayName,
          designation: syncResult.user.designation,
          homeStoreKey: syncResult.user.homeStoreKey ?? null,
          homeStoreName: syncResult.user.homeStoreName ?? null,
          regionKey: syncResult.user.regionKey ?? null,
          zoneKey: syncResult.user.zoneKey ?? null,
          employmentStatus: syncResult.user.employmentStatus ?? null,
        }
      }
      await ensureInitialOjtAssignmentForEmployee({
        employeeKey: request.auth.user.employeeKey,
        actorEmployeeKey: 'SYSTEM:auth-session-ojt',
      })
    } catch {
      // Non-blocking sync fallback.
    }
    next()
  }

  router.get('/me', authenticate, syncAuthenticatedEmployee, requirePermission('profile.read.self', SELF_ACCESS_ERROR), async (request, response) => {
    try {
      let profile = null
      if (request.auth.session.authenticationMethod === 'development-mock') {
        profile = getMockIdentityFixture(request.auth.user.employeeKey)
          ?? (await getDevelopmentSuperAdminFixture(request.auth.user.employeeKey))?.fixture
      }
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      response.json({
        employeeKey: request.auth.user.employeeKey,
        displayName: profile?.displayName || request.auth.user.displayName || request.auth.user.employeeKey,
        designation: profile?.designation || request.auth.user.designation || grants[0]?.label || 'Employee',
        homeStoreKey: profile?.homeStoreKey ?? request.auth.user.homeStoreKey ?? null,
        homeStoreName: request.auth.user.homeStoreName ?? null,
        regionKey: request.auth.user.regionKey ?? null,
        zoneKey: request.auth.user.zoneKey ?? null,
        employmentStatus: request.auth.user.employmentStatus ?? null,
        authenticationMode: request.auth.session.authenticationMethod,
        syntheticIdentity: request.auth.session.authenticationMethod === 'development-mock',
        expiresAt: request.auth.session.expiresAt,
      })
    } catch {
      response.status(503).json({ error: 'Profile is temporarily unavailable.' })
    }
  })

  router.get('/access', authenticate, syncAuthenticatedEmployee, requirePermission('roles.read.self', SELF_ACCESS_ERROR), async (request, response) => {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      response.json({ roles: grants.map(({ roleCode, label, permissions, scope, grantSource }) => ({ roleCode, label, permissions, scope, grantSource })) })
    } catch {
      response.status(503).json({ error: 'Authorisation is temporarily unavailable.' })
    }
  })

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
      clearSessionCookies(response, { secure: secureCookies })
      response.status(200).json({ authenticated: false, message: 'Logged out.' })
    } catch {
      response.status(503).json({ error: 'Logout could not be completed.' })
    }
  })

  return router
}
