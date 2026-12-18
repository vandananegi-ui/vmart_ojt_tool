import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { PassThrough, Writable } from 'node:stream'
import { after, afterEach, before, beforeEach, describe, it } from 'node:test'
import mongoose from 'mongoose'
import { resolveMockAuthEnabled, resolveStandaloneAuthConfig } from '../src/config/env.js'
import { createApp } from '../src/app.js'
import AppUser from '../src/models/AppUser.js'
import BootstrapState from '../src/models/BootstrapState.js'
import AuditLog from '../src/models/AuditLog.js'
import AuthSession from '../src/models/AuthSession.js'
import LoginAttempt from '../src/models/LoginAttempt.js'
import RoleAssignment from '../src/models/RoleAssignment.js'
import RoleAssignmentEvent from '../src/models/RoleAssignmentEvent.js'
import RoleDefinition from '../src/models/RoleDefinition.js'
import ConversionChecklistTemplate from '../src/models/ConversionChecklistTemplate.js'
import ConversionOjtAssignment from '../src/models/ConversionOjtAssignment.js'
import ConversionOjtRuleTemplate from '../src/models/ConversionOjtRuleTemplate.js'
import ConversionOjtSubmission from '../src/models/ConversionOjtSubmission.js'
import EmployeeNotification from '../src/models/EmployeeNotification.js'
import { invalidateEmployeeSessions } from '../src/security/sessionInvalidation.js'
import { mockRoleDefinitions } from '../src/dev/roleCatalog.js'
import { provisionDevelopmentSuperAdmin } from '../src/dev/mockProvisioning.js'
import { hashPassword, verifyPassword } from '../src/security/passwords.js'
import {
  addCalendarDays,
  addCalendarMonths,
  createOjtAssignment,
  initializeOjtConfiguration,
  processDueAssignmentNotifications,
  processDueRefreshers,
} from '../src/services/ojtAssignmentService.js'
import { resolveReviewChain, resolveReviewRouting } from '../src/services/conversionReviewService.js'
import {
  LOCAL_TRANSITION_KEY,
  performLocalSuperAdminTransition,
  promptHiddenSecret,
  validateLocalTransitionConfiguration,
} from '../scripts/createLocalSuperAdmin.js'

const defaultTestUri = 'mongodb://127.0.0.1:27017/vmart_digital_ojt_auth_test'
const testUri = process.env.TEST_MONGODB_URI || defaultTestUri
const testUriParts = new URL(testUri)
if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(testUriParts.hostname)
  || testUriParts.pathname === '/vmart_digital_ojt') {
  throw new Error('Tests must target an isolated loopback database other than vmart_digital_ojt.')
}
const allModels = [AppUser, BootstrapState, AuditLog, AuthSession, LoginAttempt, RoleAssignment, RoleAssignmentEvent, RoleDefinition, ConversionChecklistTemplate, ConversionOjtAssignment, ConversionOjtRuleTemplate, ConversionOjtSubmission, EmployeeNotification]
let server
let baseUrl
let standaloneServer
let standaloneBaseUrl

function cookiePair(setCookieLine) {
  return setCookieLine.split(';', 1)[0]
}

function readCookies(response) {
  return response.headers.getSetCookie().map(cookiePair)
}

function getCookie(cookies, name) {
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1)
}

async function login(identityKey, origin = baseUrl) {
  const response = await fetch(`${baseUrl}/api/auth/mock`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ identityKey }),
  })
  return { response, body: await response.json(), cookies: readCookies(response) }
}

async function apiRequest(path, { cookies = [], method = 'GET', body, csrf = true } = {}) {
  const headers = { origin: baseUrl }
  if (cookies.length) headers.cookie = cookies.join('; ')
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (method !== 'GET' && csrf === true) {
    const token = getCookie(cookies, 'vmart_dev_csrf')
    if (token) headers['x-csrf-token'] = decodeURIComponent(token)
  } else if (method !== 'GET' && typeof csrf === 'string') {
    headers['x-csrf-token'] = csrf
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { response, body: await response.json() }
}

async function standaloneLogin(username, password, origin = standaloneBaseUrl) {
  const response = await fetch(`${standaloneBaseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return { response, body: await response.json(), cookies: readCookies(response) }
}

async function standaloneRequest(path, { cookies = [], method = 'GET', body, csrf = true } = {}) {
  const headers = { origin: standaloneBaseUrl }
  if (cookies.length) headers.cookie = cookies.join('; ')
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (method !== 'GET' && csrf) {
    const token = getCookie(cookies, 'vmart_dev_csrf')
    if (token) headers['x-csrf-token'] = decodeURIComponent(token)
  }
  const response = await fetch(`${standaloneBaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { response, body: await response.json() }
}

async function createStandaloneUser({ employeeKey = 'EMP-LOGIN-001', password = 'correct-horse-battery-staple', status = 'active' } = {}) {
  const user = await AppUser.create({
    employeeKey,
    identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: employeeKey }],
    displayName: 'Test Employee',
    designation: 'Associate',
    passwordHash: await hashPassword(password),
    status,
  })
  const role = mockRoleDefinitions.find(({ code }) => code === 'associate')
  await RoleDefinition.updateOne({ code: role.code }, { $setOnInsert: role }, { upsert: true })
  await RoleAssignment.create({
    employeeKey,
    roleCode: 'associate',
    scope: { type: 'self', id: employeeKey },
    grantSource: 'explicit-admin',
    status: 'active',
    grantedByEmployeeKey: 'TEST-HARNESS',
    reason: 'Standalone authentication test fixture.',
  })
  return user
}

// Seeds an explicit store-scoped reviewer directory without any development
// mock identity so that reviewer resolution can be exercised against real
// account and role-assignment records.
async function seedReviewerDirectory(storeKey) {
  const reviewers = [['REVIEW-FLOOR-MANAGER-001', 'floor-manager'], ['REVIEW-STORE-MANAGER-001', 'store-manager']]
  for (const [employeeKey, roleCode] of reviewers) {
    const role = mockRoleDefinitions.find((definition) => definition.code === roleCode)
    await RoleDefinition.updateOne({ code: roleCode }, { $setOnInsert: role }, { upsert: true })
    await AppUser.create({
      employeeKey,
      identityLinks: [{ issuer: 'urn:vmart:test-directory', subject: employeeKey }],
      displayName: `Directory ${role.label}`,
      designation: role.label,
      status: 'active',
    })
    await RoleAssignment.create({
      employeeKey,
      roleCode,
      scope: { type: 'store', id: storeKey },
      grantSource: 'explicit-admin',
      status: 'active',
      grantedByEmployeeKey: 'TEST-HARNESS',
      reason: 'Isolated reviewer-directory fixture.',
    })
  }
}

async function createStandaloneAdmin(employeeKey = 'TEST-ADMIN-001') {
  const user = await AppUser.create({
    employeeKey,
    identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: employeeKey }],
    displayName: 'Test Super Admin',
    designation: 'Super Admin',
    passwordHash: await hashPassword('test-super-admin-password'),
    status: 'active',
  })
  for (const code of ['super-admin', 'associate', 'floor-manager']) {
    const role = mockRoleDefinitions.find((definition) => definition.code === code)
    await RoleDefinition.updateOne({ code }, { $setOnInsert: role }, { upsert: true })
  }
  await RoleAssignment.create({
    employeeKey,
    roleCode: 'super-admin',
    scope: { type: 'platform', id: 'test-platform' },
    grantSource: 'initial-bootstrap',
    status: 'active',
    grantedByEmployeeKey: 'TEST-HARNESS',
    reason: 'Isolated employee-management test fixture.',
  })
  return user
}

async function grantAuditReadForTest(identityKey = 'associate-self') {
  const session = await login(identityKey)
  assert.equal(session.response.status, 200)
  const employeeKey = session.body.user.employeeKey
  const assignment = await RoleAssignment.create({
    employeeKey,
    roleCode: 'super-admin',
    scope: { type: 'platform', id: 'test-platform' },
    grantSource: 'explicit-admin',
    status: 'active',
    grantedByEmployeeKey: 'TEST-HARNESS',
    reason: 'Isolated audit API test fixture.',
  })
  return { session, assignment }
}

async function createConversionTemplate(designation, items = [{ itemKey: 'sample-1', originalSerial: 1, order: 1, wording: 'Synthetic checklist wording.' }]) {
  return ConversionChecklistTemplate.create({
    code: `conversion-${designation}-test-v1`,
    designation,
    version: 1,
    status: 'published',
    title: 'Synthetic checklist fixture',
    sourceSheet: designation === 'associate' ? 'Conversion Champ OJT' : 'FM-Conversion Coach OJT',
    evaluationScale: [
      { option: 'Always', marks: 2 },
      { option: 'Sometimes', marks: 1 },
      { option: 'Never', marks: 0 },
    ],
    sections: designation === 'associate' ? [{ name: 'Before Shift', order: 1, items }] : [],
    items: designation === 'floor_manager' ? items : [],
    marksVisibleToLearner: false,
    scoredObservationCountConfirmed: true,
  })
}

describe('development authentication and authorization foundation', () => {
  before(async () => {
    await mongoose.connect(testUri, { serverSelectionTimeoutMS: 4000 })
    const topology = await mongoose.connection.db.admin().command({ hello: 1 })
    assert.equal(topology.setName, undefined, 'tests must use standalone MongoDB, not a replica set')
    assert.notEqual(topology.msg, 'isdbgrid', 'tests must use standalone MongoDB, not a sharded cluster')
    for (const model of allModels) await model.syncIndexes()
    const app = createApp({ nodeEnv: 'development', mockAuthEnabled: true })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })
    baseUrl = `http://127.0.0.1:${server.address().port}`
    const standaloneApp = createApp({ nodeEnv: 'development', standaloneAuthEnabled: true })
    standaloneServer = standaloneApp.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => {
      standaloneServer.once('listening', resolve)
      standaloneServer.once('error', reject)
    })
    standaloneBaseUrl = `http://127.0.0.1:${standaloneServer.address().port}`
  })

  beforeEach(async () => {
    await Promise.all(allModels.map((model) => model.deleteMany({})))
  })

  afterEach(async () => {
    await Promise.all(allModels.map((model) => model.deleteMany({})))
  })

  after(async () => {
    if (server?.listening) await new Promise((resolve) => server.close(resolve))
    if (standaloneServer?.listening) await new Promise((resolve) => standaloneServer.close(resolve))
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })

  it('is disabled unless explicitly enabled in development and refuses production mock mode', () => {
    assert.equal(resolveMockAuthEnabled('development'), false)
    assert.equal(resolveMockAuthEnabled('development', 'false'), false)
    assert.equal(resolveMockAuthEnabled('development', 'true'), true)
    assert.throws(() => resolveMockAuthEnabled('production', 'true'), /only be enabled when NODE_ENV is development/)
    assert.throws(() => createApp({ nodeEnv: 'production', mockAuthEnabled: true }), /only be enabled when NODE_ENV is development/)
  })

  it('requires an HTTPS frontend origin for production standalone authentication', () => {
    assert.deepEqual(resolveStandaloneAuthConfig('development', 'false'), { enabled: false, frontendOrigin: null })
    assert.deepEqual(resolveStandaloneAuthConfig('development', 'true'), { enabled: true, frontendOrigin: null })
    assert.throws(() => resolveStandaloneAuthConfig('production', 'true'), /FRONTEND_ORIGIN must be configured/)
    assert.throws(() => resolveStandaloneAuthConfig('production', 'false'), /STANDALONE_AUTH_ENABLED must be true/)
    assert.throws(() => resolveStandaloneAuthConfig('production', 'true', 'http://ojt.example.test'), /must use HTTPS/)
    assert.deepEqual(resolveStandaloneAuthConfig('production', 'true', 'https://ojt.example.test'), {
      enabled: true,
      frontendOrigin: 'https://ojt.example.test',
    })
    assert.throws(() => createApp({ nodeEnv: 'production' }), /Standalone authentication must be enabled/)
  })

  it('authenticates standalone users with stored password hashes and supports session restore and logout', async () => {
    const user = await createStandaloneUser()
    const stored = await AppUser.findById(user._id).select('+passwordHash')
    assert.notEqual(stored.passwordHash, 'correct-horse-battery-staple')
    assert.equal(await verifyPassword('correct-horse-battery-staple', stored.passwordHash), true)
    assert.equal((await AppUser.findById(user._id).lean()).passwordHash, undefined)

    const loginResult = await standaloneLogin('emp-login-001', 'correct-horse-battery-staple')
    assert.equal(loginResult.response.status, 200)
    assert.equal(loginResult.body.authenticationMode, 'standalone-password')
    assert.ok(getCookie(loginResult.cookies, 'vmart_dev_session'))
    const session = await AuthSession.findOne({ employeeKey: user.employeeKey })
    assert.equal(session.authenticationMethod, 'standalone-password')

    const profile = await standaloneRequest('/api/auth/me', { cookies: loginResult.cookies })
    assert.equal(profile.response.status, 200)
    assert.equal(profile.body.employeeKey, user.employeeKey)
    assert.equal(profile.body.displayName, 'Test Employee')
    assert.equal(profile.body.syntheticIdentity, false)
    const access = await standaloneRequest('/api/auth/access', { cookies: loginResult.cookies })
    assert.equal(access.response.status, 200)
    assert.deepEqual(access.body.roles.map(({ roleCode }) => roleCode), ['associate'])

    const logout = await standaloneRequest('/api/auth/logout', { cookies: loginResult.cookies, method: 'POST' })
    assert.equal(logout.response.status, 200)
    assert.ok((await AuthSession.findById(session._id)).revokedAt)
    const afterLogout = await standaloneRequest('/api/auth/me', { cookies: loginResult.cookies })
    assert.equal(afterLogout.response.status, 401)
  })

  it('uses the same credential error for incorrect, inactive, and unknown accounts', async () => {
    await createStandaloneUser()
    await createStandaloneUser({ employeeKey: 'EMP-INACTIVE-001', status: 'disabled' })

    const incorrect = await standaloneLogin('EMP-LOGIN-001', 'wrong-password-value')
    const inactive = await standaloneLogin('EMP-INACTIVE-001', 'correct-horse-battery-staple')
    const unknown = await standaloneLogin('EMP-UNKNOWN-001', 'wrong-password-value')
    assert.equal(incorrect.response.status, 401)
    assert.equal(inactive.response.status, 401)
    assert.equal(unknown.response.status, 401)
    assert.equal(incorrect.body.error, inactive.body.error)
    assert.equal(incorrect.body.error, unknown.body.error)
    assert.equal(await AuthSession.countDocuments({}), 0)
  })

  it('limits repeated failed standalone logins and does not permit self-registration or role injection', async () => {
    const secret = 'correct-horse-battery-staple'
    await createStandaloneUser({ password: secret })
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await standaloneLogin('EMP-LOGIN-001', 'invalid-password')
      assert.equal(failed.response.status, 401)
    }
    const locked = await standaloneLogin('EMP-LOGIN-001', secret)
    assert.equal(locked.response.status, 401)
    const registration = await standaloneLogin('UNPROVISIONED-001', secret)
    assert.equal(registration.response.status, 401)
    const injected = await fetch(`${standaloneBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { origin: standaloneBaseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'UNPROVISIONED-002', password: secret, role: 'super-admin' }),
    })
    assert.equal(injected.status, 401)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'UNPROVISIONED-001' }), 0)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'UNPROVISIONED-002' }), 0)
    assert.equal(await RoleAssignment.countDocuments({ roleCode: 'super-admin' }), 0)
  })

  it('sets secure production cookies and never exposes the development mock login', async () => {
    await createStandaloneUser()
    const productionApp = createApp({
      nodeEnv: 'production',
      standaloneAuthEnabled: true,
      frontendOrigin: 'https://ojt.example.test',
    })
    const productionServer = productionApp.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => {
      productionServer.once('listening', resolve)
      productionServer.once('error', reject)
    })
    try {
      const origin = 'https://ojt.example.test'
      const response = await fetch(`http://127.0.0.1:${productionServer.address().port}/api/auth/login`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'EMP-LOGIN-001', password: 'correct-horse-battery-staple' }),
      })
      assert.equal(response.status, 200)
      const cookies = response.headers.getSetCookie()
      assert.ok(cookies.some((cookie) => cookie.startsWith('__Host-vmart_session=') && /; Secure/.test(cookie) && /; HttpOnly/.test(cookie)))
      assert.ok(cookies.some((cookie) => cookie.startsWith('__Host-vmart_csrf=') && /; Secure/.test(cookie)))
      const mockResponse = await fetch(`http://127.0.0.1:${productionServer.address().port}/api/auth/mock`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ identityKey: 'associate-self' }),
      })
      assert.equal(mockResponse.status, 404)
    } finally {
      await new Promise((resolve) => productionServer.close(resolve))
    }
  })

  it('provisions the initial Super Admin once through the operator bootstrap command', async () => {
    const password = 'bootstrap-password-that-is-long'
    const command = [process.execPath, ['scripts/bootstrapSuperAdmin.js']]
    const environment = {
      ...process.env,
      MONGODB_URI: testUri,
      PORT: '3000',
      NODE_ENV: 'test',
      MOCK_AUTH_ENABLED: 'false',
      STANDALONE_AUTH_ENABLED: 'true',
      INITIAL_SUPER_ADMIN_USERNAME: 'BOOTSTRAP-ADMIN-001',
      INITIAL_SUPER_ADMIN_PASSWORD: password,
      INITIAL_SUPER_ADMIN_DISPLAY_NAME: 'Bootstrap Administrator',
    }
    const run = () => spawnSync(command[0], command[1], {
      cwd: new URL('..', import.meta.url),
      env: environment,
      encoding: 'utf8',
      timeout: 30000,
    })
    const first = run()
    assert.equal(first.status, 0, first.stderr)
    assert.doesNotMatch(first.stdout + first.stderr, new RegExp(password))
    const admin = await AppUser.findOne({ employeeKey: 'BOOTSTRAP-ADMIN-001' }).select('+passwordHash')
    assert.ok(admin.passwordHash)
    assert.equal(await verifyPassword(password, admin.passwordHash), true)
    assert.ok(await RoleAssignment.exists({ employeeKey: admin.employeeKey, roleCode: 'super-admin', status: 'active' }))

    const second = run()
    assert.notEqual(second.status, 0)
    assert.doesNotMatch(second.stdout + second.stderr, new RegExp(password))
    assert.equal(await AppUser.countDocuments({ employeeKey: 'BOOTSTRAP-ADMIN-001' }), 1)
  })

  it('does not expose mock or protected test endpoints when mock mode is disabled', async () => {
    const disabledApp = createApp({ nodeEnv: 'development', mockAuthEnabled: false })
    const disabledServer = disabledApp.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => {
      disabledServer.once('listening', resolve)
      disabledServer.once('error', reject)
    })
    try {
      const port = disabledServer.address().port
      const mockResponse = await fetch(`http://127.0.0.1:${port}/api/auth/mock`, { method: 'POST' })
      const protectedResponse = await fetch(`http://127.0.0.1:${port}/api/dev/protected/me`)
      const adminResponse = await fetch(`http://127.0.0.1:${port}/api/admin/role-catalog`)
      const checklistResponse = await fetch(`http://127.0.0.1:${port}/api/conversion/checklists`)
      assert.equal(mockResponse.status, 404)
      assert.equal(protectedResponse.status, 404)
      assert.equal(adminResponse.status, 503)
      assert.equal(checklistResponse.status, 503)
    } finally {
      await new Promise((resolve) => disabledServer.close(resolve))
    }
  })

  it('rejects unauthenticated access and does not accept arbitrary identities, IDs, or roles', async () => {
    const unauthenticated = await apiRequest('/api/dev/protected/me')
    assert.equal(unauthenticated.response.status, 401)

    const nonLocalOrigin = await fetch(`${baseUrl}/api/auth/mock`, {
      method: 'POST',
      headers: { origin: 'https://untrusted.example', 'content-type': 'application/json' },
      body: JSON.stringify({ identityKey: 'associate-self' }),
    })
    assert.equal(nonLocalOrigin.status, 403)

    const arbitraryFields = await fetch(`${baseUrl}/api/auth/mock`, {
      method: 'POST',
      headers: { origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ employeeId: 'REAL-EMPLOYEE', role: 'super-admin' }),
    })
    assert.equal(arbitraryFields.status, 400)

    const unknownIdentity = await login('REAL-EMPLOYEE-001')
    assert.equal(unknownIdentity.response.status, 401)
    const inheritedKeyIdentity = await login('toString')
    assert.equal(inheritedKeyIdentity.response.status, 401)
    assert.equal(await AppUser.countDocuments({}), 0)
    assert.equal(await RoleAssignment.countDocuments({}), 0)
  })

  it('allows only the configured Vite origin with credentialed CORS and retains CSRF protection', async () => {
    const viteOrigin = 'http://127.0.0.1:5173'
    const preflight = await fetch(`${baseUrl}/api/auth/mock`, {
      method: 'OPTIONS', headers: { origin: viteOrigin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), viteOrigin)
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true')
    assert.match(preflight.headers.get('access-control-allow-methods'), /PUT/)

    const session = await login('associate-self', viteOrigin)
    assert.equal(session.response.status, 200)
    assert.equal(session.response.headers.get('access-control-allow-origin'), viteOrigin)
    const profile = await fetch(`${baseUrl}/api/dev/protected/me`, { headers: { origin: viteOrigin, cookie: session.cookies.join('; ') } })
    assert.equal(profile.status, 200)
    const deniedOrigin = await fetch(`${baseUrl}/api/auth/mock`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ identityKey: 'associate-self' }) })
    assert.equal(deniedOrigin.status, 403)
  })

  it('provides only each predefined identity’s assigned role through the backend access endpoint', async () => {
    const cases = [
      ['associate-self', 'associate'], ['associate-store-a', 'associate'], ['associate-store-b', 'associate'],
      ['floor-manager-self', 'floor-manager'], ['floor-manager-store-b', 'floor-manager'], ['store-manager-north-a', 'store-manager'],
      ['store-manager-south-b', 'store-manager'], ['regional-manager-north', 'regional-manager'],
      ['zonal-trainer-north', 'zonal-trainer'], ['ld-admin-org', 'ld-admin'],
    ]
    for (const [identityKey, roleCode] of cases) {
      const session = await login(identityKey)
      assert.equal(session.response.status, 200, `${identityKey} login`)
      const access = await apiRequest('/api/dev/protected/access', { cookies: session.cookies })
      assert.equal(access.response.status, 200, `${identityKey} access`)
      assert.deepEqual([...new Set(access.body.roles.map((role) => role.roleCode))], [roleCode])
      if (roleCode === 'floor-manager') {
        assert.ok(!access.body.roles.some((role) => role.permissions.includes('conversion.review.store')))
      }
      if (roleCode === 'store-manager') {
        assert.ok(access.body.roles.some((role) => role.scope.type === 'store' && role.permissions.includes('conversion.review.store')))
      }
    }
  })

  it('keeps audit history behind authentication and the existing platform.audit.read permission', async () => {
    assert.ok(mockRoleDefinitions.find((role) => role.code === 'super-admin')?.permissions.includes('platform.audit.read'))

    const unauthenticated = await apiRequest('/api/admin/audit-history')
    assert.equal(unauthenticated.response.status, 401)

    const associate = await login('associate-self')
    const forbidden = await apiRequest('/api/admin/audit-history', { cookies: associate.cookies })
    assert.equal(forbidden.response.status, 403)

    const { session } = await grantAuditReadForTest()
    await AuditLog.create({
      actorEmployeeKey: 'TEST-ACTOR',
      subjectEmployeeKey: 'TEST-SUBJECT',
      eventType: 'role_granted',
      outcome: 'success',
      reasonCode: 'test_event',
      permissionKey: 'platform.audit.read',
      roleCode: 'super-admin',
      scopeType: 'platform',
      scopeId: 'test-platform',
      occurredAt: new Date('2026-01-01T00:00:00.000Z'),
    })
    const authorized = await apiRequest('/api/admin/audit-history', { cookies: session.cookies })
    assert.equal(authorized.response.status, 200)
    assert.equal(authorized.body.page, 1)
    assert.equal(authorized.body.limit, 25)
    assert.ok(authorized.body.items.some((item) => item.eventType === 'role_granted' && item.actorEmployeeKey === 'TEST-ACTOR'))
  })

  it('serves real dashboard aggregates only to platform administrators', async () => {
    const associate = await login('associate-self')
    let result = await apiRequest('/api/admin/dashboard', { cookies: associate.cookies })
    assert.equal(result.response.status, 403)

    const { session: admin } = await grantAuditReadForTest()
    result = await apiRequest('/api/admin/dashboard', { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.assignments.total, 0)
    assert.equal(result.body.assignments.notStarted, 0)
    assert.equal(result.body.assignments.passed, 0)

    const template = await createConversionTemplate('associate')
    const makeAssignment = (employeeKey, status, currentReviewLevel = null, outcome = null) => ({
      employeeKey,
      designation: 'associate',
      checklistTemplateId: template._id,
      status,
      currentReviewLevel,
      assignedByEmployeeKey: 'TEST-ADMIN',
      ...(outcome ? {
        submissionHistory: [{
          attemptNumber: 1,
          checklistTemplateId: template._id,
          templateVersion: template.version,
          responseSnapshot: [],
          status: 'approved',
          submittedAt: new Date(),
          assessmentResult: {
            totalMarks: outcome === 'Pass' ? 8 : 4,
            maxMarks: 10,
            percentage: outcome === 'Pass' ? 80 : 40,
            outcome,
            calculatedAt: new Date(),
          },
        }],
      } : {}),
    })
    await ConversionOjtAssignment.create([
      makeAssignment('DASH-ASSIGNED', 'assigned'),
      makeAssignment('DASH-IN-PROGRESS', 'in_progress'),
      makeAssignment('DASH-SUBMITTED-L1', 'submitted', 'L1'),
      makeAssignment('DASH-SUBMITTED-L2', 'submitted', 'L2'),
      makeAssignment('DASH-PASSED', 'completed', null, 'Pass'),
      makeAssignment('DASH-FAILED', 'completed', null, 'Fail'),
    ])
    const floorManagerTemplate = await createConversionTemplate('floor_manager')
    await ConversionOjtAssignment.create({
      employeeKey: 'DASH-FM-ASSIGNED',
      designation: 'floor_manager',
      checklistTemplateId: floorManagerTemplate._id,
      assignedByEmployeeKey: 'TEST-ADMIN',
      status: 'assigned',
    })
    await AppUser.create({ employeeKey: 'DASH-DISABLED', status: 'disabled' })

    result = await apiRequest('/api/admin/dashboard', { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.activeApplicationAccounts, await AppUser.countDocuments({ status: 'active' }))
    assert.equal(result.body.activeEmployeeCount, null)
    assert.equal(result.body.assignments.total, 7)
    assert.equal(result.body.assignments.notStarted, 2)
    assert.equal(result.body.assignments.inProgress, 1)
    assert.equal(result.body.assignments.submittedAwaitingReview, 2)
    assert.equal(result.body.assignments.awaitingL1, 1)
    assert.equal(result.body.assignments.awaitingL2, 1)
    assert.equal(result.body.assignments.completed, 2)
    assert.equal(result.body.assignments.passed, 1)
    assert.equal(result.body.assignments.failed, 1)
    assert.equal(result.body.overdueAssignmentCount, 0)
    assert.equal(result.body.overdueTrackingUnavailableReason, null)

    result = await apiRequest('/api/admin/dashboard?designation=associate', { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.assignments.total, 6)
    result = await apiRequest('/api/admin/dashboard?designation=floor_manager', { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.assignments.total, 1)
    assert.equal(result.body.assignments.notStarted, 1)
    result = await apiRequest('/api/admin/dashboard?designation=unknown', { cookies: admin.cookies })
    assert.equal(result.response.status, 400)
  })

  it('denies unauthenticated and insufficient-permission role mutations', async () => {
    const { assignment } = await grantAuditReadForTest()
    const associate = await login('associate-store-a')
    const employeeKey = associate.body.user.employeeKey
    const initialAssignmentCount = await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate', status: 'active' })
    const grantBody = { employeeKey, roleCode: 'associate', scope: { type: 'self', id: employeeKey }, reason: 'Approved test change.' }
    const mutationRequests = [
      ['/api/admin/role-assignments', 'POST', grantBody],
      [`/api/admin/role-assignments/${assignment._id}`, 'DELETE', { reason: 'Test revoke.' }],
      ['/api/admin/roles/ld-admin/training-permissions', 'PUT', { permissions: [], reason: 'Test permission edit.' }],
    ]

    for (const [path, method, body] of mutationRequests) {
      let result = await apiRequest(path, { method, body })
      assert.equal(result.response.status, 401, `unauthenticated ${method} ${path}`)
      result = await apiRequest(path, { method, cookies: associate.cookies, body })
      assert.equal(result.response.status, 403, `associate ${method} ${path}`)
    }
    assert.equal(await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate', status: 'active' }), initialAssignmentCount)
  })

  it('requires valid CSRF tokens on every admin mutation and leaves GET admin routes token-free', async () => {
    const { session, assignment } = await grantAuditReadForTest()
    const employeeKey = session.body.user.employeeKey
    const mutationRequests = [
      ['/api/admin/role-assignments', 'POST', { employeeKey, roleCode: 'associate', scope: { type: 'self', id: employeeKey }, reason: 'CSRF coverage test.' }],
      [`/api/admin/role-assignments/${assignment._id}`, 'DELETE', { reason: 'CSRF coverage test.' }],
      ['/api/admin/roles/ld-admin/training-permissions', 'PUT', { permissions: [], reason: 'CSRF coverage test.' }],
    ]

    for (const [path, method, body] of mutationRequests) {
      const missingToken = await apiRequest(path, { method, body, cookies: session.cookies, csrf: false })
      assert.equal(missingToken.response.status, 403, `missing CSRF token ${method} ${path}`)
      const invalidToken = await apiRequest(path, { method, body, cookies: session.cookies, csrf: 'invalid-csrf-token' })
      assert.equal(invalidToken.response.status, 403, `invalid CSRF token ${method} ${path}`)
    }

    const catalog = await apiRequest('/api/admin/role-catalog', { cookies: session.cookies })
    assert.equal(catalog.response.status, 200)
    const history = await apiRequest(`/api/admin/users/${employeeKey}/role-history`, { cookies: session.cookies })
    assert.equal(history.response.status, 200)
    const audit = await apiRequest('/api/admin/audit-history', { cookies: session.cookies })
    assert.equal(audit.response.status, 200)
  })

  it('valid CSRF tokens reach existing admin authorization checks', async () => {
    const associate = await login('associate-self')
    const employeeKey = associate.body.user.employeeKey
    const mutationRequests = [
      ['/api/admin/role-assignments', 'POST', { employeeKey, roleCode: 'associate', scope: { type: 'self', id: employeeKey }, reason: 'Authorization coverage test.' }],
      ['/api/admin/role-assignments/000000000000000000000001', 'DELETE', { reason: 'Authorization coverage test.' }],
      ['/api/admin/roles/ld-admin/training-permissions', 'PUT', { permissions: [], reason: 'Authorization coverage test.' }],
    ]

    for (const [path, method, body] of mutationRequests) {
      const result = await apiRequest(path, { method, body, cookies: associate.cookies })
      assert.equal(result.response.status, 403)
      assert.ok(await AuditLog.exists({ eventType: 'access_denied', reasonCode: 'permission_missing', route: path.replace('/api/admin', '') }))
    }
  })

  it('bounds audit pagination and rejects invalid page values', async () => {
    const { session } = await grantAuditReadForTest()
    await AuditLog.insertMany(Array.from({ length: 105 }, (_, index) => ({
      eventType: 'access_denied',
      outcome: 'denied',
      reasonCode: `pagination_${index}`,
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
    })))

    let result = await apiRequest('/api/admin/audit-history?limit=999', { cookies: session.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.limit, 100)
    assert.equal(result.body.items.length, 100)
    assert.equal(result.body.page, 1)

    result = await apiRequest('/api/admin/audit-history?page=2&limit=2', { cookies: session.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.page, 2)
    assert.equal(result.body.limit, 2)
    assert.equal(result.body.items.length, 2)
    assert.ok(result.body.total >= 105)

    result = await apiRequest('/api/admin/audit-history?page=1001', { cookies: session.cookies })
    assert.equal(result.response.status, 400)
    result = await apiRequest('/api/admin/audit-history?limit=0', { cookies: session.cookies })
    assert.equal(result.response.status, 400)
  })

  it('projects only approved audit fields and excludes token and credential-like data', async () => {
    const { session } = await grantAuditReadForTest()
    await AuditLog.collection.insertOne({
      actorEmployeeKey: 'TEST-ACTOR',
      eventType: 'access_denied',
      outcome: 'denied',
      reasonCode: 'sensitive_projection_test',
      occurredAt: new Date(),
      sessionToken: 'must-not-return',
      cookie: 'must-not-return',
      credentials: { password: 'must-not-return' },
      secret: 'must-not-return',
    })

    const result = await apiRequest('/api/admin/audit-history', { cookies: session.cookies })
    assert.equal(result.response.status, 200)
    const serialized = JSON.stringify(result.body)
    for (const sensitiveField of ['sessionToken', 'cookie', 'credentials', 'password', 'secret']) {
      assert.equal(serialized.includes(sensitiveField), false)
    }
    assert.deepEqual(Object.keys(result.body.items[0]).sort(), [
      'actorEmployeeKey', 'eventType', 'id', 'occurredAt', 'outcome', 'reasonCode',
      'subjectEmployeeKey', 'route', 'permissionKey', 'roleCode', 'scopeType', 'scopeId',
    ].sort())
  })

  it('provides a protected role catalog and searches only existing application users', async () => {
    for (const role of mockRoleDefinitions) {
      if (role.code !== 'super-admin') assert.equal(role.permissions.some((permission) => permission.startsWith('platform.')), false)
    }
    const associate = await login('associate-self')
    let result = await apiRequest('/api/admin/role-catalog', { cookies: associate.cookies })
    assert.equal(result.response.status, 403)

    const { session } = await grantAuditReadForTest()
    result = await apiRequest('/api/admin/role-catalog', { cookies: session.cookies })
    assert.equal(result.response.status, 200)
    const superAdminRole = result.body.roles.find((role) => role.code === 'super-admin')
    assert.ok(superAdminRole.permissions.includes('training.content.manage'))
    assert.ok(superAdminRole.permissions.includes('platform.role_assignment.manage'))
    assert.deepEqual(result.body.trainingPermissions, ['training.content.manage', 'training.reports.read.organisation'])

    await RoleDefinition.updateOne(
      { code: 'super-admin' },
      { $set: { version: 1, permissions: superAdminRole.permissions.filter((permission) => !permission.startsWith('training.')) } },
    )
    await login('floor-manager-self')
    const migratedSuperAdmin = await RoleDefinition.findOne({ code: 'super-admin' }).lean()
    assert.equal(migratedSuperAdmin.version, 2)
    assert.ok(migratedSuperAdmin.permissions.includes('training.content.manage'))

    result = await apiRequest('/api/admin/users?search=TEST-ASSOCIATE', { cookies: session.cookies })
    assert.equal(result.response.status, 200)
    assert.ok(result.body.items.some((user) => user.employeeKey === 'TEST-ASSOCIATE-001'))
    assert.equal(Object.hasOwn(result.body.items[0], 'identityLinks'), false)
    result = await apiRequest('/api/admin/users?search=x', { cookies: session.cookies })
    assert.equal(result.response.status, 400)
  })

  it('exposes only active role assignment metadata to platform administrators', async () => {
    const target = await login('floor-manager-self')
    const { session: admin } = await grantAuditReadForTest()
    const employeeKey = target.body.user.employeeKey
    let result = await apiRequest(`/api/admin/users/${employeeKey}/role-assignments`)
    assert.equal(result.response.status, 401)

    const associate = await login('associate-store-a')
    result = await apiRequest(`/api/admin/users/${employeeKey}/role-assignments`, { cookies: associate.cookies })
    assert.equal(result.response.status, 403)

    result = await apiRequest(`/api/admin/users/${employeeKey}/role-assignments`, { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.ok(result.body.items.length > 0)
    assert.ok(result.body.items.every((item) => item.id && item.roleCode && item.scope))
    assert.equal(JSON.stringify(result.body).includes('passwordHash'), false)
    assert.equal(JSON.stringify(result.body).includes('identityLinks'), false)
    assert.equal((await apiRequest('/api/admin/users/NO-SUCH-USER/role-assignments', { cookies: admin.cookies })).response.status, 404)
  })

  it('assigns roles only to existing active users, records history and audit, and invalidates sessions on revocation', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const grantBody = {
      employeeKey,
      roleCode: 'associate',
      scope: { type: 'self', id: employeeKey },
      reason: 'Approved test assignment.',
    }

    let result = await apiRequest('/api/admin/role-assignments', { method: 'POST', cookies: admin.cookies, body: grantBody })
    assert.equal(result.response.status, 201)
    const assignmentId = result.body.assignment.id
    result = await apiRequest('/api/admin/role-assignments', { method: 'POST', cookies: admin.cookies, body: grantBody })
    assert.equal(result.response.status, 409)

    result = await apiRequest(`/api/admin/users/${employeeKey}/role-history`, { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.ok(result.body.items.some((event) => event.action === 'granted' && event.roleCode === 'associate'))
    assert.ok(await AuditLog.exists({ eventType: 'role_granted', subjectEmployeeKey: employeeKey, reasonCode: 'explicit_admin_grant' }))

    result = await apiRequest(`/api/admin/role-assignments/${assignmentId}`, {
      method: 'DELETE', cookies: admin.cookies, body: { reason: 'Assignment no longer required.' },
    })
    assert.equal(result.response.status, 200)
    assert.ok(await AuditLog.exists({ eventType: 'role_revoked', subjectEmployeeKey: employeeKey }))
    const afterRevocation = await apiRequest('/api/dev/protected/me', { cookies: target.cookies })
    assert.equal(afterRevocation.response.status, 401)
  })

  it('performs role and permission writes without opening MongoDB sessions', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const existingAssignment = await RoleAssignment.findOne({ employeeKey, roleCode: 'floor-manager', status: 'active' })
    assert.ok(existingAssignment)
    const originalStartSession = mongoose.startSession
    mongoose.startSession = async () => { throw new Error('Role administration must not open MongoDB sessions.') }
    try {
      let result = await apiRequest('/api/admin/role-assignments', {
        method: 'POST', cookies: admin.cookies,
        body: { employeeKey, roleCode: 'associate', scope: { type: 'self', id: employeeKey }, reason: 'Standalone role grant.' },
      })
      assert.equal(result.response.status, 201)
      assert.equal(await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate', status: 'active' }), 1)

      result = await apiRequest(`/api/admin/role-assignments/${existingAssignment._id}`, {
        method: 'DELETE', cookies: admin.cookies, body: { reason: 'Standalone role revocation.' },
      })
      assert.equal(result.response.status, 200)
      assert.equal((await RoleAssignment.findById(existingAssignment._id)).status, 'revoked')
      assert.ok(await AuditLog.exists({ eventType: 'role_revoked', subjectEmployeeKey: employeeKey, reasonCode: 'explicit_admin_revocation' }))
      assert.equal((await apiRequest('/api/dev/protected/me', { cookies: target.cookies })).response.status, 401)

      const before = await RoleDefinition.findOne({ code: 'ld-admin' }).lean()
      result = await apiRequest('/api/admin/roles/ld-admin/training-permissions', {
        method: 'PUT', cookies: admin.cookies,
        body: { permissions: [], reason: 'Standalone permission update.' },
      })
      assert.equal(result.response.status, 200)
      const after = await RoleDefinition.findOne({ code: 'ld-admin' }).lean()
      assert.deepEqual(after.permissions.filter((permission) => permission.startsWith('training.')), [])
      assert.equal(after.permissions.some((permission) => permission.startsWith('platform.')), false)
      assert.equal(after.version, before.version + 1)
      assert.equal(after.permissionHistory.length, before.permissionHistory.length + 1)
      assert.ok(await AuditLog.exists({ eventType: 'role_permissions_updated', roleCode: 'ld-admin' }))
    } finally {
      mongoose.startSession = originalStartSession
    }
  })

  it('serializes simultaneous duplicate grants and revocations with atomic writes', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const body = {
      employeeKey,
      roleCode: 'associate',
      scope: { type: 'self', id: employeeKey },
      reason: 'Concurrent role assignment test.',
    }
    const grants = await Promise.all([
      apiRequest('/api/admin/role-assignments', { method: 'POST', cookies: admin.cookies, body }),
      apiRequest('/api/admin/role-assignments', { method: 'POST', cookies: admin.cookies, body }),
    ])
    assert.deepEqual(grants.map(({ response }) => response.status).sort(), [201, 409])
    assert.equal(await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate', status: 'active' }), 1)
    const assignmentId = grants.find(({ response }) => response.status === 201).body.assignment.id

    const revocations = await Promise.all([
      apiRequest(`/api/admin/role-assignments/${assignmentId}`, {
        method: 'DELETE', cookies: admin.cookies, body: { reason: 'Concurrent revocation test.' },
      }),
      apiRequest(`/api/admin/role-assignments/${assignmentId}`, {
        method: 'DELETE', cookies: admin.cookies, body: { reason: 'Concurrent revocation test.' },
      }),
    ])
    assert.equal(revocations.filter(({ response }) => response.status === 200).length, 1)
    assert.ok(revocations.some(({ response }) => [404, 409].includes(response.status)))
    assert.equal(await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate', status: 'active' }), 0)
    const assignment = await RoleAssignment.findById(assignmentId).lean()
    assert.deepEqual(assignment.history.map(({ action }) => action), ['granted', 'revoked'])
  })

  it('reports session-invalidation failure while current role records still deny revoked access', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const assignment = await RoleAssignment.findOne({ employeeKey, roleCode: 'floor-manager', status: 'active' })
    assert.ok(assignment)
    const originalUpdateMany = AuthSession.updateMany
    AuthSession.updateMany = async () => { throw new Error('Injected session invalidation failure.') }
    let result
    try {
      result = await apiRequest(`/api/admin/role-assignments/${assignment._id}`, {
        method: 'DELETE',
        cookies: admin.cookies,
        body: { reason: 'Session invalidation failure test.' },
      })
    } finally {
      AuthSession.updateMany = originalUpdateMany
    }
    assert.equal(result.response.status, 200)
    assert.equal(result.body.sessionsInvalidated, false)
    assert.equal((await RoleAssignment.findById(assignment._id)).status, 'revoked')
    result = await apiRequest('/api/dev/protected/access', { cookies: target.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.roles.some(({ roleCode, scope }) => (
      roleCode === 'floor-manager' && scope.type === assignment.scope.type && scope.id === assignment.scope.id
    )), false)
  })

  it('serves canonical role history when audit and history projections fail', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const originalAuditUpdateOne = AuditLog.updateOne
    const originalHistoryUpdateOne = RoleAssignmentEvent.updateOne
    AuditLog.updateOne = async () => { throw new Error('Injected audit projection failure.') }
    RoleAssignmentEvent.updateOne = async () => { throw new Error('Injected history projection failure.') }
    let result
    try {
      result = await apiRequest('/api/admin/role-assignments', {
        method: 'POST', cookies: admin.cookies,
        body: {
          employeeKey,
          roleCode: 'associate',
          scope: { type: 'self', id: employeeKey },
          reason: 'Canonical history fallback test.',
        },
      })
    } finally {
      AuditLog.updateOne = originalAuditUpdateOne
      RoleAssignmentEvent.updateOne = originalHistoryUpdateOne
    }
    assert.equal(result.response.status, 201)
    assert.equal(result.body.auditPersisted, false)
    assert.equal(result.body.historyProjectionPersisted, false)

    result = await apiRequest(`/api/admin/users/${employeeKey}/role-history`, { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.ok(result.body.items.some(({ action, reason }) => action === 'granted' && reason === 'Canonical history fallback test.'))
    result = await apiRequest('/api/admin/audit-history', { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    assert.ok(result.body.items.some(({ eventType, reasonCode }) => eventType === 'role_granted' && reasonCode === 'explicit_admin_grant'))
  })

  it('leaves authorization and history unchanged when the atomic role write fails', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const target = await login('floor-manager-self')
    const employeeKey = target.body.user.employeeKey
    const initialHistoryCount = await RoleAssignmentEvent.countDocuments({ employeeKey, roleCode: 'associate' })
    const initialAuditCount = await AuditLog.countDocuments({ eventType: 'role_granted', subjectEmployeeKey: employeeKey })
    const originalCreate = RoleAssignment.create
    RoleAssignment.create = async () => { throw new Error('Injected role assignment write failure.') }
    let result
    try {
      result = await apiRequest('/api/admin/role-assignments', {
        method: 'POST', cookies: admin.cookies,
        body: {
          employeeKey,
          roleCode: 'associate',
          scope: { type: 'self', id: employeeKey },
          reason: 'Failed atomic role write test.',
        },
      })
    } finally {
      RoleAssignment.create = originalCreate
    }
    assert.equal(result.response.status, 503)
    assert.equal(await RoleAssignment.countDocuments({ employeeKey, roleCode: 'associate' }), 0)
    assert.equal(await RoleAssignmentEvent.countDocuments({ employeeKey, roleCode: 'associate' }), initialHistoryCount)
    assert.equal(await AuditLog.countDocuments({ eventType: 'role_granted', subjectEmployeeKey: employeeKey }), initialAuditCount)
  })

  it('leaves L&D permissions and revision history unchanged when the version compare-and-set loses', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const before = await RoleDefinition.findOne({ code: 'ld-admin' }).lean()
    const originalFindOneAndUpdate = RoleDefinition.findOneAndUpdate
    RoleDefinition.findOneAndUpdate = async () => null
    let result
    try {
      result = await apiRequest('/api/admin/roles/ld-admin/training-permissions', {
        method: 'PUT',
        cookies: admin.cookies,
        body: { permissions: [], reason: 'Simulated concurrent permission update.' },
      })
    } finally {
      RoleDefinition.findOneAndUpdate = originalFindOneAndUpdate
    }
    assert.equal(result.response.status, 409)
    const after = await RoleDefinition.findOne({ code: 'ld-admin' }).lean()
    assert.deepEqual(after.permissions, before.permissions)
    assert.equal(after.version, before.version)
    assert.deepEqual(after.permissionHistory, before.permissionHistory)
  })

  it('rejects invalid role/scope assignments and protects the sole Super Admin', async () => {
    const { session: admin, assignment: adminAssignment } = await grantAuditReadForTest()
    const target = await login('associate-store-a')
    const employeeKey = target.body.user.employeeKey
    const baseBody = { employeeKey, scope: { type: 'self', id: employeeKey }, reason: 'Test role assignment.' }

    let result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'not-a-role' },
    })
    assert.equal(result.response.status, 400)
    result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'associate', scope: { type: 'self', id: 'OTHER-EMPLOYEE' } },
    })
    assert.equal(result.response.status, 400)

    await AppUser.updateOne({ employeeKey }, { $set: { status: 'disabled' } })
    result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'associate' },
    })
    assert.equal(result.response.status, 409)
    await AppUser.updateOne({ employeeKey }, { $set: { status: 'active', identityLinks: [] } })
    result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'associate' },
    })
    assert.equal(result.response.status, 409)
    await AppUser.updateOne({ employeeKey }, { $set: { status: 'active', identityLinks: [{ issuer: 'urn:test:linked-identity', subject: 'test-subject' }] } })
    for (const reason of ['password=hunter2', 'Bearer top.secret.value', 'mongodb://user:secret@host/db', 'vmart_dev_session=abc123']) {
      result = await apiRequest('/api/admin/role-assignments', {
        method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'associate', reason },
      })
      assert.equal(result.response.status, 400, 'sensitive reason text must be rejected')
    }
    result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies, body: { ...baseBody, roleCode: 'super-admin' },
    })
    assert.equal(result.response.status, 409)
    for (const roleCode of ['Super-Admin', 'SUPER-ADMIN', ' super-admin ', '\tSuper-Admin\t', 'SuPeR-AdMiN']) {
      result = await apiRequest('/api/admin/role-assignments', {
        method: 'POST', cookies: admin.cookies,
        body: { ...baseBody, roleCode, scope: { type: 'platform', id: 'test-platform' } },
      })
      assert.equal(result.response.status, 409, `normalized ${roleCode} must be denied`)
    }
    assert.equal(await RoleAssignment.countDocuments({ roleCode: 'super-admin', status: 'active' }), 1)

    result = await apiRequest(`/api/admin/role-assignments/${adminAssignment._id}`, {
      method: 'DELETE', cookies: admin.cookies, body: { reason: 'Attempted sole-admin removal.' },
    })
    assert.equal(result.response.status, 409)
    assert.equal((await RoleAssignment.findById(adminAssignment._id)).status, 'active')
    assert.ok(await AuditLog.exists({ eventType: 'role_denied', reasonCode: 'sole_super_admin_protected' }))
    const simultaneousRevocations = await Promise.all([
      apiRequest(`/api/admin/role-assignments/${adminAssignment._id}`, {
        method: 'DELETE', cookies: admin.cookies, body: { reason: 'Concurrent sole-admin protection test.' },
      }),
      apiRequest(`/api/admin/role-assignments/${adminAssignment._id}`, {
        method: 'DELETE', cookies: admin.cookies, body: { reason: 'Concurrent sole-admin protection test.' },
      }),
    ])
    assert.deepEqual(simultaneousRevocations.map(({ response }) => response.status), [409, 409])
    assert.equal(await RoleAssignment.countDocuments({ roleCode: 'super-admin', status: 'active' }), 1)

    result = await apiRequest('/api/admin/role-assignments', {
      method: 'POST', cookies: admin.cookies,
      body: { ...baseBody, roleCode: 'store-manager', scope: { type: 'store', id: 'UNVERIFIED-STORE' } },
    })
    assert.equal(result.response.status, 503)
  })

  it('redacts sensitive text in legacy role-history reasons', async () => {
    const { session: admin } = await grantAuditReadForTest()
    const employeeKey = 'TEST-LEGACY-REASON'
    await RoleAssignmentEvent.collection.insertOne({
      assignmentId: new mongoose.Types.ObjectId(),
      employeeKey,
      roleCode: 'associate',
      action: 'granted',
      actorEmployeeKey: 'TEST-ACTOR',
      reason: 'Approved by IT; password=hunter2; Bearer top.secret.value',
      occurredAt: new Date(),
    })
    const result = await apiRequest(`/api/admin/users/${employeeKey}/role-history`, { cookies: admin.cookies })
    assert.equal(result.response.status, 200)
    const reason = result.body.items[0].reason
    assert.match(reason, /password=\[redacted\]/)
    assert.match(reason, /Bearer \[redacted\]/)
    assert.equal(reason.includes('hunter2'), false)
    assert.equal(reason.includes('top.secret.value'), false)
  })

  it('keeps L&D Admin out of platform administration while allowing Super Admin to control its training permissions', async () => {
    const ldAdmin = await login('ld-admin-org')
    await RoleDefinition.updateOne({ code: 'ld-admin' }, { $addToSet: { permissions: 'platform.settings.manage' }, $inc: { version: 1 } })
    const ldAccess = await apiRequest('/api/dev/protected/access', { cookies: ldAdmin.cookies })
    assert.equal(ldAccess.response.status, 200)
    assert.equal(ldAccess.body.roles[0].permissions.some((permission) => permission.startsWith('platform.')), false)
    let result = await apiRequest('/api/admin/role-catalog', { cookies: ldAdmin.cookies })
    assert.equal(result.response.status, 403)

    const { session: admin } = await grantAuditReadForTest()
    result = await apiRequest('/api/admin/role-catalog', { cookies: admin.cookies })
    assert.equal(result.body.roles.find((role) => role.code === 'ld-admin').permissions.includes('platform.role_assignment.manage'), false)

    result = await apiRequest('/api/admin/roles/ld-admin/training-permissions', {
      method: 'PUT', cookies: admin.cookies,
      body: { permissions: ['training.reports.read.organisation'], reason: 'Limit L&D to approved reports.' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.permissions.includes('training.content.manage'), false)
    assert.equal(result.body.permissions.some((permission) => permission.startsWith('platform.')), false)
    assert.ok(await AuditLog.exists({ eventType: 'role_permissions_updated', roleCode: 'ld-admin', permissionKey: 'training.content.manage' }))
    assert.ok(await AuditLog.exists({ eventType: 'role_permissions_updated', roleCode: 'ld-admin', permissionKey: 'platform.settings.manage', reasonCode: 'platform_permission_removed_from_ld_admin' }))
    result = await apiRequest('/api/dev/protected/me', { cookies: ldAdmin.cookies })
    assert.equal(result.response.status, 401)

    result = await apiRequest('/api/admin/roles/ld-admin/training-permissions', {
      method: 'PUT', cookies: admin.cookies,
      body: { permissions: ['platform.settings.manage'], reason: 'Must reject platform permission delegation.' },
    })
    assert.equal(result.response.status, 400)
  })

  it('authenticates only a predefined synthetic user and returns only that user’s role and permissions', async () => {
    const session = await login('associate-self')
    assert.equal(session.response.status, 200)
    assert.equal(session.body.authenticationMode, 'development-mock')
    assert.equal(session.body.user.employeeKey, 'TEST-ASSOCIATE-001')
    assert.equal(session.body.user.displayName, 'Synthetic Associate 001')
    assert.equal(Object.hasOwn(session.body, 'sessionToken'), false)
    assert.equal(Object.hasOwn(session.body, 'csrfToken'), false)

    const profile = await apiRequest('/api/dev/protected/me', { cookies: session.cookies })
    assert.equal(profile.response.status, 200)
    assert.equal(profile.body.syntheticIdentity, true)
    assert.ok(Number.isFinite(Date.parse(profile.body.expiresAt)))

    const access = await apiRequest('/api/dev/protected/access', { cookies: session.cookies })
    assert.equal(access.response.status, 200)
    assert.deepEqual(access.body.roles.map((role) => role.roleCode), ['associate'])
    assert.ok(access.body.roles[0].permissions.includes('conversion.assignment.submit.self'))
    assert.ok(!access.body.roles[0].permissions.includes('conversion.review.store'))

    const definitions = await RoleDefinition.find().lean()
    assert.ok(definitions.some((role) => role.code === 'super-admin'))
    assert.equal(await RoleAssignment.countDocuments({ roleCode: 'super-admin' }), 0)
    assert.equal(await AppUser.countDocuments({ employeeKey: { $regex: /^(?!TEST-)/ } }), 0)
    assert.equal(await RoleAssignmentEvent.countDocuments({ action: 'granted', actorEmployeeKey: 'SYSTEM:development-mock' }), 1)
  })

  it('provisions and authenticates a local Super Admin only after explicit development bootstrap', async () => {
    const email = 'dev-admin@example.test'
    const identityKey = `development-super-admin:${email}`
    const unprovisioned = await login(identityKey)
    assert.equal(unprovisioned.response.status, 401)

    const created = await provisionDevelopmentSuperAdmin({
      email: ` ${email.toUpperCase()} `,
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })
    assert.match(created.employeeKey, /^DEV-SUPER-ADMIN-[A-F0-9]{12}$/)
    await provisionDevelopmentSuperAdmin({
      email,
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })
    assert.equal(await RoleAssignment.countDocuments({ employeeKey: created.employeeKey, roleCode: 'super-admin', status: 'active' }), 1)

    const session = await login(identityKey)
    assert.equal(session.response.status, 200)
    const profile = await apiRequest('/api/dev/protected/me', { cookies: session.cookies })
    assert.equal(profile.response.status, 200)
    assert.equal(profile.body.designation, 'Super Admin')
    assert.equal(profile.body.displayName, 'Development Super Admin')
    const access = await apiRequest('/api/dev/protected/access', { cookies: session.cookies })
    assert.equal(access.response.status, 200)
    assert.ok(access.body.roles.some((role) => role.roleCode === 'super-admin' && role.permissions.includes('platform.role_assignment.manage')))
    const catalog = await apiRequest('/api/admin/role-catalog', { cookies: session.cookies })
    assert.equal(catalog.response.status, 200)

    await assert.rejects(provisionDevelopmentSuperAdmin({
      email,
      nodeEnv: 'production',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    }))
    await assert.rejects(provisionDevelopmentSuperAdmin({
      email,
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: 'mongodb://example.invalid:27017/vmart_digital_ojt',
    }))
  })

  it('validates the local Super Admin transition target and explicit safeguards', () => {
    const applicationUri = 'mongodb://127.0.0.1:27017/vmart_digital_ojt'
    const validConfig = {
      nodeEnv: 'development',
      mongodbUri: applicationUri,
      standaloneAuthEnabled: true,
      optIn: true,
    }

    assert.equal(validateLocalTransitionConfiguration(validConfig).databaseName, 'vmart_digital_ojt')
    assert.equal(validateLocalTransitionConfiguration({
      ...validConfig,
      mongodbUri: 'mongodb://localhost:27017/vmart_digital_ojt',
    }).hostname, 'localhost')
    assert.equal(validateLocalTransitionConfiguration({
      ...validConfig,
      mongodbUri: 'mongodb://[::1]:27017/vmart_digital_ojt',
    }).hostname, '::1')
    assert.throws(() => validateLocalTransitionConfiguration({
      ...validConfig,
      mongodbUri: defaultTestUri,
    }), /test database/)
    assert.throws(() => validateLocalTransitionConfiguration({
      ...validConfig,
      mongodbUri: 'mongodb://db.example.invalid:27017/vmart_digital_ojt',
    }), /not an approved local host/)
    assert.throws(() => validateLocalTransitionConfiguration({
      ...validConfig,
      nodeEnv: 'production',
    }), /development mode/)
    assert.throws(() => validateLocalTransitionConfiguration({
      ...validConfig,
      standaloneAuthEnabled: false,
    }), /Enable standalone authentication/)
    assert.throws(() => validateLocalTransitionConfiguration({
      ...validConfig,
      optIn: false,
    }), /Explicit opt-in/)
  })

  it('reads a password without echoing it and restores terminal input mode', async () => {
    const input = new PassThrough()
    input.isTTY = true
    let rawMode
    input.setRawMode = (enabled) => { rawMode = enabled }
    let outputText = ''
    const output = new Writable({
      write(chunk, _encoding, callback) {
        outputText += chunk.toString()
        callback()
      },
    })
    output.isTTY = true

    const passwordEntry = promptHiddenSecret('Password: ', { input, output })
    input.write('test-only-secret\r')
    assert.equal(await passwordEntry, 'test-only-secret')
    assert.equal(outputText, 'Password: \n')
    assert.equal(rawMode, false)
    input.destroy()
  })

  it('creates a separate local Super Admin and preserves the development-mock account history and session', async () => {
    const password = 'local-test-password-with-at-least-twelve-characters'
    const mockAdmin = await provisionDevelopmentSuperAdmin({
      email: 'dev-admin@example.test',
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })
    const mockLogin = await login(mockAdmin.identityKey)
    assert.equal(mockLogin.response.status, 200)

    const mockUserBefore = await AppUser.findOne({ employeeKey: mockAdmin.employeeKey }).lean()
    const mockAssignmentBefore = await RoleAssignment.findOne({
      employeeKey: mockAdmin.employeeKey,
      roleCode: 'super-admin',
      status: 'active',
    }).lean()
    const mockEventIdsBefore = (await RoleAssignmentEvent.find({ assignmentId: mockAssignmentBefore._id }).select('_id').lean())
      .map(({ _id }) => _id.toString()).sort()
    const mockAuditIdsBefore = (await AuditLog.find({ subjectEmployeeKey: mockAdmin.employeeKey }).select('_id').lean())
      .map(({ _id }) => _id.toString()).sort()
    const mockSession = await AuthSession.findOne({ employeeKey: mockAdmin.employeeKey })
    assert.ok(mockSession)

    const result = await performLocalSuperAdminTransition({
      username: 'local-operator',
      displayName: 'Local Operator',
      password,
    })
    assert.equal(result.resumed, false)
    assert.equal(result.auditPersisted, true)
    assert.equal(result.historyProjectionPersisted, true)

    const newUser = await AppUser.findOne({ employeeKey: 'LOCAL-OPERATOR' }).select('+passwordHash').lean()
    assert.equal(newUser.displayName, 'Local Operator')
    assert.equal(newUser.designation, 'Local Super Admin')
    assert.notEqual(newUser.passwordHash, password)
    assert.equal(await verifyPassword(password, newUser.passwordHash), true)
    assert.equal(newUser.identityLinks.some((link) => link.issuer === 'urn:vmart:standalone-password'), true)
    const newAssignment = await RoleAssignment.findOne({
      employeeKey: 'LOCAL-OPERATOR',
      roleCode: 'super-admin',
      status: 'active',
    }).lean()
    assert.equal(newAssignment.grantSource, 'initial-bootstrap')
    assert.equal(newAssignment.history[0].actorEmployeeKey, 'SYSTEM:local-super-admin-transition')
    assert.equal(newAssignment.history[0].auditEvent.reasonCode, 'local_super_admin_transition')
    assert.equal(await AuditLog.countDocuments({ eventId: newAssignment.history[0].eventId }), 1)
    assert.equal(await RoleAssignmentEvent.countDocuments({ eventId: newAssignment.history[0].eventId }), 1)
    assert.equal((await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY })).status, 'completed')

    const standalone = await standaloneLogin('local-operator', password)
    assert.equal(standalone.response.status, 200)
    assert.equal(standalone.body.authenticationMode, 'standalone-password')
    const newProfile = await standaloneRequest('/api/auth/me', { cookies: standalone.cookies })
    assert.equal(newProfile.response.status, 200)
    assert.equal(newProfile.body.employeeKey, 'LOCAL-OPERATOR')
    const existingMockSession = await apiRequest('/api/dev/protected/access', { cookies: mockLogin.cookies })
    assert.equal(existingMockSession.response.status, 200)

    const mockUserAfter = await AppUser.findOne({ employeeKey: mockAdmin.employeeKey }).lean()
    const mockAssignmentAfter = await RoleAssignment.findById(mockAssignmentBefore._id).lean()
    assert.deepEqual(mockUserAfter, mockUserBefore)
    assert.deepEqual(mockAssignmentAfter, mockAssignmentBefore)
    assert.deepEqual(
      (await RoleAssignmentEvent.find({ assignmentId: mockAssignmentBefore._id }).select('_id').lean())
        .map(({ _id }) => _id.toString()).sort(),
      mockEventIdsBefore,
    )
    assert.deepEqual(
      (await AuditLog.find({ subjectEmployeeKey: mockAdmin.employeeKey }).select('_id').lean())
        .map(({ _id }) => _id.toString()).sort(),
      mockAuditIdsBefore,
    )
    assert.equal((await AuthSession.findById(mockSession._id)).revokedAt, null)
    await assert.rejects(
      performLocalSuperAdminTransition({ username: 'local-operator', displayName: 'Local Operator', password }),
      /already completed/,
    )
  })

  it('refuses to overwrite a requested username or continue when an unknown Super Admin exists', async () => {
    await provisionDevelopmentSuperAdmin({
      email: 'dev-admin@example.test',
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })
    const existingPassword = 'existing-local-password-with-length'
    const existingUser = await AppUser.create({
      employeeKey: 'LOCAL-OPERATOR',
      identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: 'LOCAL-OPERATOR' }],
      displayName: 'Existing User',
      designation: 'Associate',
      passwordHash: await hashPassword(existingPassword),
      status: 'active',
    })
    await assert.rejects(performLocalSuperAdminTransition({
      username: 'local-operator',
      displayName: 'Local Operator',
      password: 'new-local-password-with-length',
    }), /will not be overwritten/)
    assert.equal((await AppUser.findById(existingUser._id).select('+passwordHash')).displayName, 'Existing User')
    assert.equal(await BootstrapState.countDocuments({ key: LOCAL_TRANSITION_KEY }), 0)

    const unknownUser = await AppUser.create({
      employeeKey: 'UNKNOWN-ADMIN',
      identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: 'UNKNOWN-ADMIN' }],
      displayName: 'Unknown Administrator',
      designation: 'Administrator',
      status: 'active',
    })
    await RoleAssignment.create({
      employeeKey: unknownUser.employeeKey,
      roleCode: 'super-admin',
      scope: { type: 'platform', id: 'vmart-platform' },
      grantSource: 'explicit-admin',
      status: 'active',
      grantedByEmployeeKey: 'TEST-HARNESS',
      reason: 'Unknown Super Admin test fixture.',
    })
    await assert.rejects(performLocalSuperAdminTransition({
      username: 'ANOTHER-LOCAL-OPERATOR',
      displayName: 'Another Local Operator',
      password: 'another-local-password-with-length',
    }), /exactly one recognized development-mock Super Admin/)
    assert.equal(await BootstrapState.countDocuments({ key: LOCAL_TRANSITION_KEY }), 0)
  })

  it('safely resumes after account and role creation when completion is interrupted', async () => {
    const password = 'resume-test-password-with-at-least-twelve-characters'
    await provisionDevelopmentSuperAdmin({
      email: 'dev-admin@example.test',
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })

    const originalFindOneAndUpdate = BootstrapState.findOneAndUpdate
    BootstrapState.findOneAndUpdate = async () => {
      throw new Error('Injected interruption before marker completion.')
    }
    try {
      await assert.rejects(performLocalSuperAdminTransition({
        username: 'retry-operator',
        displayName: 'Retry Operator',
        password,
      }), /transition marker may be in progress/)
    } finally {
      BootstrapState.findOneAndUpdate = originalFindOneAndUpdate
    }

    assert.equal((await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY })).status, 'in_progress')
    assert.equal(await AppUser.countDocuments({ employeeKey: 'RETRY-OPERATOR' }), 1)
    assert.equal(await RoleAssignment.countDocuments({ employeeKey: 'RETRY-OPERATOR', roleCode: 'super-admin', status: 'active' }), 1)

    const resumed = await performLocalSuperAdminTransition({
      username: 'retry-operator',
      displayName: 'Retry Operator',
      password,
    })
    assert.equal(resumed.resumed, true)
    assert.equal((await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY })).status, 'completed')
    assert.equal(await RoleAssignment.countDocuments({ employeeKey: 'RETRY-OPERATOR', roleCode: 'super-admin', status: 'active' }), 1)
  })

  it('refuses an initial bootstrap marker and conflicting transition marker', async () => {
    await provisionDevelopmentSuperAdmin({
      email: 'dev-admin@example.test',
      nodeEnv: 'development',
      mockAuthEnabled: true,
      mongodbUri: testUri,
    })
    const transition = {
      username: 'marker-operator',
      displayName: 'Marker Operator',
      password: 'marker-test-password-with-at-least-twelve-characters',
    }

    await BootstrapState.create({
      key: 'initial-super-admin',
      employeeKey: 'ORIGINAL-BOOTSTRAP',
      status: 'completed',
    })
    await assert.rejects(performLocalSuperAdminTransition(transition), /initial bootstrap marker conflicts/)
    await BootstrapState.deleteMany({})

    await BootstrapState.create({
      key: LOCAL_TRANSITION_KEY,
      employeeKey: 'DIFFERENT-OPERATOR',
      status: 'in_progress',
    })
    await assert.rejects(performLocalSuperAdminTransition(transition), /must be resumed with the same username/)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'MARKER-OPERATOR' }), 0)
  })

  it('grants only the exact store, region, and zone scopes assigned to the synthetic identity', async () => {
    const storeManager = await login('store-manager-north-a')
    let result = await apiRequest('/api/dev/protected/scopes/store/TEST-STORE-NORTH-A', { cookies: storeManager.cookies })
    assert.equal(result.response.status, 200)
    result = await apiRequest('/api/dev/protected/scopes/store/TEST-STORE-SOUTH-B', { cookies: storeManager.cookies })
    assert.equal(result.response.status, 403)

    const regionalManager = await login('regional-manager-north')
    result = await apiRequest('/api/dev/protected/scopes/region/TEST-REGION-NORTH', { cookies: regionalManager.cookies })
    assert.equal(result.response.status, 200)
    result = await apiRequest('/api/dev/protected/scopes/region/TEST-REGION-SOUTH', { cookies: regionalManager.cookies })
    assert.equal(result.response.status, 403)

    const zonalTrainer = await login('zonal-trainer-north')
    result = await apiRequest('/api/dev/protected/scopes/zone/TEST-ZONE-NORTH', { cookies: zonalTrainer.cookies })
    assert.equal(result.response.status, 200)
    result = await apiRequest('/api/dev/protected/scopes/zone/TEST-ZONE-SOUTH', { cookies: zonalTrainer.cookies })
    assert.equal(result.response.status, 403)

    const deniedAudits = await AuditLog.countDocuments({ eventType: 'access_denied', reasonCode: 'scope_outside_grant' })
    assert.equal(deniedAudits, 3)
  })

  it('requires CSRF and denies self-approval while allowing only a same-store authorization simulation', async () => {
    const manager = await login('store-manager-north-a')
    let result = await apiRequest('/api/dev/protected/review-check', {
      method: 'POST', cookies: manager.cookies, body: { ownerIdentityKey: 'associate-store-a' }, csrf: false,
    })
    assert.equal(result.response.status, 403)

    result = await apiRequest('/api/dev/protected/review-check', {
      method: 'POST', cookies: manager.cookies, body: { ownerIdentityKey: 'store-manager-north-a' },
    })
    assert.equal(result.response.status, 403)
    result = await apiRequest('/api/dev/protected/review-check', {
      method: 'POST', cookies: manager.cookies, body: { ownerIdentityKey: 'associate-store-b' },
    })
    assert.equal(result.response.status, 403)
    result = await apiRequest('/api/dev/protected/review-check', {
      method: 'POST', cookies: manager.cookies, body: { ownerIdentityKey: 'associate-store-a' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.reviewPerformed, false)
    assert.equal(await AuditLog.countDocuments({ eventType: 'self_approval_denied' }), 1)
  })

  it('expires a session and logout invalidates a live session', async () => {
    let userSession = await login('floor-manager-self')
    const rawSessionCookie = decodeURIComponent(getCookie(userSession.cookies, 'vmart_dev_session'))
    const session = await AuthSession.findOne({ tokenHash: (await import('../src/security/session.js')).hashValue(rawSessionCookie) })
    assert.ok(session)
    session.idleExpiresAt = new Date(Date.now() - 1000)
    await session.save()

    let result = await apiRequest('/api/dev/protected/me', { cookies: userSession.cookies })
    assert.equal(result.response.status, 401)
    assert.equal(await AuditLog.countDocuments({ eventType: 'session_expired' }), 1)

    userSession = await login('floor-manager-self')
    result = await apiRequest('/api/auth/logout', { method: 'POST', cookies: userSession.cookies })
    assert.equal(result.response.status, 200)
    result = await apiRequest('/api/dev/protected/me', { cookies: userSession.cookies })
    assert.equal(result.response.status, 401)
    assert.equal(await AuditLog.countDocuments({ eventType: 'logout' }), 1)
  })

  it('invalidates all of an employee’s sessions after an access change', async () => {
    const userSession = await login('associate-self')
    assert.equal(await invalidateEmployeeSessions('TEST-ASSOCIATE-001', { reasonCode: 'test_access_change' }), 1)
    const result = await apiRequest('/api/dev/protected/me', { cookies: userSession.cookies })
    assert.equal(result.response.status, 401)
    assert.equal(await AuditLog.countDocuments({ eventType: 'session_invalidated', reasonCode: 'test_access_change' }), 1)
  })

  it('keeps the existing health endpoint behavior', async () => {
    const result = await fetch(`${baseUrl}/api/health`)
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), {
      api: 'running',
      mongodb: { connected: true, status: 'connected' },
      clickhouse: { status: 'not_configured' },
    })
  })

  it('protects the read-only conversion checklist catalog with the existing training permission', async () => {
    await createConversionTemplate('associate')

    const unauthenticated = await apiRequest('/api/conversion/checklists')
    assert.equal(unauthenticated.response.status, 401)

    const associate = await login('associate-self')
    const denied = await apiRequest('/api/conversion/checklists', { cookies: associate.cookies })
    assert.equal(denied.response.status, 403)

    const ldAdmin = await login('ld-admin-org')
    const allowed = await apiRequest('/api/conversion/checklists', { cookies: ldAdmin.cookies })
    assert.equal(allowed.response.status, 200)
    assert.equal(allowed.body.templates.length, 1)
    assert.equal(allowed.body.templates[0].designation, 'associate')
    assert.equal(allowed.body.templates[0].sections[0].items[0].wording, 'Synthetic checklist wording.')
    assert.equal(Object.hasOwn(allowed.body.templates[0], 'createdAt'), false)
    assert.equal(Object.hasOwn(allowed.body.templates[0], 'employeeKey'), false)
  })

  it('returns only the authenticated Associate or Floor Manager checklist without score values', async () => {
    const associateTemplate = await createConversionTemplate('associate')
    const floorManagerTemplate = await createConversionTemplate('floor_manager', [
      { itemKey: 'fm-sample-1', originalSerial: null, order: 1, diloSlot: 'Non-Peak hours', wording: 'Synthetic floor manager checklist wording.' },
    ])
    await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: associateTemplate._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    await ConversionOjtAssignment.create({
      employeeKey: 'TEST-FLOOR-MANAGER-001', designation: 'floor_manager', checklistTemplateId: floorManagerTemplate._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })

    const associate = await login('associate-self')
    const associateResult = await apiRequest('/api/conversion/checklists/mine', { cookies: associate.cookies })
    assert.equal(associateResult.response.status, 200)
    assert.equal(associateResult.body.template.designation, 'associate')
    assert.deepEqual(associateResult.body.template.ratingOptions, ['Always', 'Sometimes', 'Never'])
    assert.equal(JSON.stringify(associateResult.body).includes('"marks"'), false)
    assert.equal(JSON.stringify(associateResult.body).includes('"percentage"'), false)
    assert.equal(associateResult.body.template.sections[0].items[0].wording, 'Synthetic checklist wording.')

    const floorManager = await login('floor-manager-self')
    const floorManagerResult = await apiRequest('/api/conversion/checklists/mine', { cookies: floorManager.cookies })
    assert.equal(floorManagerResult.response.status, 200)
    assert.equal(floorManagerResult.body.template.designation, 'floor_manager')
    assert.equal(floorManagerResult.body.template.items[0].originalSerial, null)

    const storeManager = await login('store-manager-north-a')
    const denied = await apiRequest('/api/conversion/checklists/mine', { cookies: storeManager.cookies })
    assert.equal(denied.response.status, 403)
  })

  it('saves only the authenticated employee checklist draft and validates rating options and CSRF', async () => {
    const template = await createConversionTemplate('associate', [
      { itemKey: 'sample-1', originalSerial: 1, order: 1, wording: 'Synthetic first item.' },
      { itemKey: 'sample-2', originalSerial: 2, order: 2, wording: 'Synthetic second item.' },
    ])
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
      draftResponses: [{
        itemKey: 'sample-1', rating: null, remarks: 'L1 coaching note.',
        remarkedByEmployeeKey: 'TEST-FLOOR-MANAGER-001', remarkedAt: new Date(),
      }],
    })
    const associate = await login('associate-self')

    const noCsrf = await apiRequest('/api/conversion/checklists/mine/draft', {
      cookies: associate.cookies, method: 'PUT', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] }, csrf: false,
    })
    assert.equal(noCsrf.response.status, 403)

    const saved = await apiRequest('/api/conversion/checklists/mine/draft', {
      cookies: associate.cookies,
      method: 'PUT',
      body: { responses: [{ itemKey: 'sample-1', rating: 'Sometimes' }] },
    })
    assert.equal(saved.response.status, 200)
    assert.equal(saved.body.status, 'in_progress')

    const persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.employeeKey, 'TEST-ASSOCIATE-001')
    assert.deepEqual(persisted.draftResponses.map(({ itemKey, rating, remarks, remarkedByEmployeeKey }) => ({ itemKey, rating, remarks, remarkedByEmployeeKey })), [
      { itemKey: 'sample-1', rating: 'Sometimes', remarks: 'L1 coaching note.', remarkedByEmployeeKey: 'TEST-FLOOR-MANAGER-001' },
    ])

    const invalidOption = await apiRequest('/api/conversion/checklists/mine/draft', {
      cookies: associate.cookies, method: 'PUT', body: { responses: [{ itemKey: 'sample-1', rating: '2' }] },
    })
    assert.equal(invalidOption.response.status, 400)
    const employeeRemark = await apiRequest('/api/conversion/checklists/mine/draft', {
      cookies: associate.cookies, method: 'PUT', body: { responses: [{ itemKey: 'sample-1', rating: 'Always', remarks: 'Employee cannot write approver remarks.' }] },
    })
    assert.equal(employeeRemark.response.status, 400)
    const invalidItem = await apiRequest('/api/conversion/checklists/mine/draft', {
      cookies: associate.cookies, method: 'PUT', body: { responses: [{ itemKey: 'another-employee-item', rating: 'Always' }] },
    })
    assert.equal(invalidItem.response.status, 400)
  })

  it('requires a reviewer comment on returned OJT submission attempts', async () => {
    const submission = new ConversionOjtSubmission({
      assignmentId: new mongoose.Types.ObjectId(),
      attemptNumber: 1,
      checklistTemplateId: new mongoose.Types.ObjectId(),
      responseSnapshot: [{ itemKey: 'item-1', rating: 'Always' }],
      reviews: [{ decision: 'returned', reviewerEmployeeKey: 'TEST-REVIEWER', comment: '' }],
    })
    await assert.rejects(submission.validate(), (error) => {
      assert.ok(error.errors['reviews.0.comment'])
      return true
    })
  })

  it('submits a complete own checklist on standalone MongoDB without sessions and snapshots the template version', async () => {
    const template = await createConversionTemplate('associate', [
      { itemKey: 'submit-1', originalSerial: 1, order: 1, wording: 'First observation.' },
      { itemKey: 'submit-2', originalSerial: 2, order: 2, wording: 'Second observation.' },
    ])
    template.version = 3
    await template.save()
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
      draftResponses: [{
        itemKey: 'submit-1', rating: 'Sometimes', remarks: 'L1 coaching note.',
        remarkedByEmployeeKey: 'TEST-FLOOR-MANAGER-001', remarkedAt: new Date(),
      }],
    })
    const associate = await login('associate-self')
    const originalStartSession = mongoose.startSession
    mongoose.startSession = () => { throw new Error('Submission path must not start a MongoDB session.') }
    let result
    try {
      result = await apiRequest('/api/conversion/checklists/mine/submit', {
        cookies: associate.cookies, method: 'POST',
        body: { responses: [
          { itemKey: 'submit-1', rating: 'Always' },
          { itemKey: 'submit-2', rating: 'Never' },
        ] },
      })
    } finally {
      mongoose.startSession = originalStartSession
    }
    assert.equal(result.response.status, 201)
    assert.deepEqual({ submitted: result.body.submitted, status: result.body.status, attemptNumber: result.body.attemptNumber }, {
      submitted: true, status: 'submitted', attemptNumber: 1,
    })
    const submission = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(submission.employeeKey, 'TEST-ASSOCIATE-001')
    assert.equal(submission.submissionHistory[0].templateVersion, 3)
    assert.equal(submission.submissionHistory[0].status, 'submitted')
    assert.equal(submission.submissionHistory[0].attemptNumber, 1)
    assert.deepEqual(submission.submissionHistory[0].responseSnapshot.map(({ itemKey, rating }) => ({ itemKey, rating })), [
      { itemKey: 'submit-1', rating: 'Always' }, { itemKey: 'submit-2', rating: 'Never' },
    ])
    assert.equal(submission.status, 'submitted')
    assert.deepEqual(submission.draftResponses.map(({ itemKey, rating }) => ({ itemKey, rating })), submission.submissionHistory[0].responseSnapshot.map(({ itemKey, rating }) => ({ itemKey, rating })))
    assert.equal(submission.draftResponses[0].remarks, 'L1 coaching note.')
    assert.equal(submission.draftResponses[0].remarkedByEmployeeKey, 'TEST-FLOOR-MANAGER-001')
    assert.equal(await ConversionOjtSubmission.countDocuments({ assignmentId: assignment._id }), 0)
  })

  it('submits a rule-assigned checklist that uses an embedded template snapshot', async () => {
    await initializeOjtConfiguration()
    const employee = await createStandaloneUser({ employeeKey: 'TEST-ASSOCIATE-001' })
    await AppUser.updateOne({ employeeKey: employee.employeeKey }, { $set: { homeStoreKey: 'TEST-STORE-MAPPED' } })
    await seedReviewerDirectory('TEST-STORE-MAPPED')
    const assignment = await createOjtAssignment({
      employeeKey: employee.employeeKey,
      actorEmployeeKey: 'TEST-HARNESS',
    })
    const session = await standaloneLogin(employee.employeeKey, 'correct-horse-battery-staple')
    const checklist = await standaloneRequest('/api/conversion/checklists/mine', { cookies: session.cookies })
    assert.equal(checklist.response.status, 200)
    assert.ok(assignment.checklistSnapshot)

    const items = [
      ...checklist.body.template.sections.flatMap((section) => section.items),
      ...checklist.body.template.items,
    ]
    const submitted = await standaloneRequest('/api/conversion/checklists/mine/submit', {
      cookies: session.cookies,
      method: 'POST',
      body: { responses: items.map(({ itemKey }) => ({ itemKey, rating: 'Always' })) },
    })
    assert.equal(submitted.response.status, 201)
    assert.equal(submitted.body.status, 'submitted')

    const persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.submissionHistory[0].checklistTemplateId.toString(), assignment.checklistTemplateId.toString())
    assert.equal(persisted.submissionHistory[0].responseSnapshot.length, items.length)
  })

  it('rejects incomplete, invalid and unknown checklist observations without mutating assignment state', async () => {
    const template = await createConversionTemplate('associate', [
      { itemKey: 'required-1', originalSerial: 1, order: 1, wording: 'Required one.' },
      { itemKey: 'required-2', originalSerial: 2, order: 2, wording: 'Required two.' },
    ])
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture', status: 'assigned',
    })
    const associate = await login('associate-self')
    const incomplete = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'required-1', rating: 'Always' }] },
    })
    assert.equal(incomplete.response.status, 400)
    assert.deepEqual(incomplete.body.incompleteObservations.map(({ itemKey }) => itemKey), ['required-2'])

    for (const responseEntry of [
      { itemKey: 'required-1', rating: '2' },
      { itemKey: 'unknown-item', rating: 'Always' },
    ]) {
      const invalid = await apiRequest('/api/conversion/checklists/mine/submit', {
        cookies: associate.cookies, method: 'POST', body: { responses: [responseEntry] },
      })
      assert.equal(invalid.response.status, 400)
    }
    assert.equal(await ConversionOjtSubmission.countDocuments({}), 0)
    assert.equal((await ConversionOjtAssignment.findById(assignment._id)).status, 'assigned')
  })

  it('enforces CSRF, permission, own-assignment isolation, one-time submission and database failures', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const completeBody = { responses: [{ itemKey: 'sample-1', rating: 'Sometimes' }] }
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      method: 'POST', body: completeBody,
    })
    assert.equal(result.response.status, 401)
    const associate = await login('associate-self')
    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: completeBody, csrf: false,
    })
    assert.equal(result.response.status, 403)

    const storeManager = await login('store-manager-north-a')
    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: storeManager.cookies, method: 'POST', body: completeBody,
    })
    assert.equal(result.response.status, 403)

    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { ...completeBody, employeeKey: 'TEST-ASSOCIATE-002' },
    })
    assert.equal(result.response.status, 400)

    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: completeBody,
    })
    assert.equal(result.response.status, 201)
    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: completeBody,
    })
    assert.equal(result.response.status, 409)
    assert.equal((await ConversionOjtAssignment.findById(assignment._id)).submissionHistory.length, 1)

    const other = await login('associate-store-a')
    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: other.cookies, method: 'POST', body: completeBody,
    })
    assert.equal(result.response.status, 404)

    await ConversionOjtAssignment.updateOne({ _id: assignment._id }, { $set: { status: 'in_progress' } })
    const originalFindOneAndUpdate = ConversionOjtAssignment.findOneAndUpdate
    ConversionOjtAssignment.findOneAndUpdate = () => { throw new Error('injected assignment write failure') }
    try {
      result = await apiRequest('/api/conversion/checklists/mine/submit', {
        cookies: associate.cookies, method: 'POST', body: completeBody,
      })
    } finally {
      ConversionOjtAssignment.findOneAndUpdate = originalFindOneAndUpdate
    }
    assert.equal(result.response.status, 503)
    assert.equal((await ConversionOjtAssignment.findById(assignment._id)).submissionHistory.length, 1)
    assert.equal((await ConversionOjtAssignment.findById(assignment._id)).status, 'in_progress')
  })

  it('allows only one of two concurrent submissions to update an assignment', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture', status: 'in_progress',
    })
    const associate = await login('associate-self')
    const request = () => apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies,
      method: 'POST',
      body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    const results = await Promise.all([request(), request()])
    assert.deepEqual(results.map(({ response }) => response.status).sort(), [201, 409])
    const updated = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(updated.status, 'submitted')
    assert.equal(updated.submissionHistory.length, 1)
  })

  it('preserves legacy submission records and advances the embedded attempt number', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture', status: 'returned',
    })
    const historical = await ConversionOjtSubmission.create({
      employeeKey: 'TEST-ASSOCIATE-001', assignmentId: assignment._id, attemptNumber: 4,
      checklistTemplateId: template._id, templateVersion: template.version,
      responseSnapshot: [{ itemKey: 'sample-1', rating: 'Sometimes' }], status: 'returned',
      reviews: [{ decision: 'returned', reviewerEmployeeKey: 'TEST-REVIEWER', comment: 'Please repeat coaching.' }],
    })
    const associate = await login('associate-self')
    const result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST',
      body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(result.response.status, 201)
    assert.equal(result.body.attemptNumber, 5)
    const retained = await ConversionOjtSubmission.findById(historical._id).lean()
    assert.equal(retained.status, 'returned')
    assert.equal(retained.reviews[0].comment, 'Please repeat coaching.')
    const updated = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(updated.submissionHistory[0].attemptNumber, 5)
    assert.equal(updated.submissionHistory[0].checklistTemplateId.toString(), template._id.toString())
  })

  it('routes an Associate submission directly to Store Manager/ASM at L1 for one approval only and blocks Floor Manager review', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    const submit = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(submit.response.status, 201)
    let persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.currentReviewLevel, 'L1')
    assert.equal(persisted.currentReviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    assert.deepEqual(persisted.submissionHistory[0].reviewChain.map(({ level, reviewerEmployeeKey }) => ({ level, reviewerEmployeeKey })), [
      { level: 'L1', reviewerEmployeeKey: 'TEST-STORE-MANAGER-NORTH-A' },
    ])

    const floorManager = await login('floor-manager-self')
    const fmPending = await apiRequest('/api/conversion/checklists/reviews/mine', { cookies: floorManager.cookies })
    assert.equal(fmPending.response.status, 403)
    const fmDecision = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: floorManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(fmDecision.response.status, 403)

    const storeManager = await login('store-manager-north-a')
    let pending = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', { cookies: storeManager.cookies })
    assert.equal(pending.response.status, 200)
    assert.equal(pending.body.items.length, 1)
    assert.equal(pending.body.items[0].reviewLevel, 'L1')
    const decision = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(decision.response.status, 200)
    assert.equal(decision.body.status, 'completed')
    assert.equal(decision.body.nextReviewLevel, null)
    persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.status, 'completed')
    assert.equal(persisted.submissionHistory[0].status, 'approved')
    assert.deepEqual(persisted.submissionHistory[0].reviews.map(({ reviewerEmployeeKey, decision: reviewDecision }) => ({ reviewerEmployeeKey, decision: reviewDecision })), [
      { reviewerEmployeeKey: 'TEST-STORE-MANAGER-NORTH-A', decision: 'approved' },
    ])
  })

  it('routes Floor Manager submissions to Store Manager/ASM for one approval only', async () => {
    const template = await createConversionTemplate('floor_manager')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-FLOOR-MANAGER-001', designation: 'floor_manager', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const floorManager = await login('floor-manager-self')
    const submit = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: floorManager.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Sometimes' }] },
    })
    assert.equal(submit.response.status, 201)
    let persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.currentReviewLevel, 'L1')
    assert.equal(persisted.currentReviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    assert.equal(persisted.submissionHistory[0].reviewChain.length, 1)

    const storeManager = await login('store-manager-north-a')
    const pending = await apiRequest('/api/conversion/checklists/reviews/mine', { cookies: storeManager.cookies })
    assert.equal(pending.body.items.length, 1)
    assert.equal(pending.body.items[0].reviewLevel, 'L1')
    const decision = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(decision.response.status, 200)
    assert.equal(decision.body.status, 'completed')
    persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.submissionHistory[0].reviews.length, 1)
    assert.equal(persisted.currentReviewerEmployeeKey, null)
  })

  it('scores only after the final approval, preserves per-item remarks, and exposes Pass/Fail without marks', async () => {
    const checklistItems = Array.from({ length: 5 }, (_, index) => ({
      itemKey: `score-${index + 1}`, originalSerial: index + 1, order: index + 1, wording: `Scored observation ${index + 1}`,
    }))
    const template = await createConversionTemplate('associate', checklistItems)
    const associateA = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associateB = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-STORE-A', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const passResponses = checklistItems.map((item, index) => ({ itemKey: item.itemKey, rating: index < 4 ? 'Always' : 'Never' }))
    const failResponses = checklistItems.map((item) => ({ itemKey: item.itemKey, rating: 'Never' }))
    for (const [identity, responses] of [['associate-self', passResponses], ['associate-store-a', failResponses]]) {
      const associate = await login(identity)
      const submitted = await apiRequest('/api/conversion/checklists/mine/submit', {
        cookies: associate.cookies, method: 'POST', body: { responses },
      })
      assert.equal(submitted.response.status, 201)
    }

    const storeManager = await login('store-manager-north-a')
    const pending = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', { cookies: storeManager.cookies })
    assert.equal(pending.response.status, 200)
    assert.equal(pending.body.items.length, 2)
    assert.equal(pending.body.items[0].sections[0].items[0].wording, 'Scored observation 1')
    assert.equal(pending.body.items[0].sections[0].items[0].rating, 'Always')
    assert.equal(Object.hasOwn(pending.body.items[0], 'assessmentResult'), false)

    for (const assignment of [associateA, associateB]) {
      const reviewed = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
        cookies: storeManager.cookies, method: 'POST',
        body: { decision: 'approved', remarks: [{ itemKey: 'score-1', comment: 'Observed and reviewed by L1.' }] },
      })
      assert.equal(reviewed.response.status, 200)
      assert.equal(reviewed.body.status, 'completed')
      assert.equal(Object.hasOwn(reviewed.body, 'totalMarks'), false)
      assert.equal(Object.hasOwn(reviewed.body, 'percentage'), false)
      const persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
      assert.equal(persisted.submissionHistory[0].responseSnapshot[0].reviewerRemarks[0].reviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    }

    const passed = await ConversionOjtAssignment.findById(associateA._id).lean()
    const failed = await ConversionOjtAssignment.findById(associateB._id).lean()
    assert.deepEqual(passed.submissionHistory[0].assessmentResult, {
      totalMarks: 8,
      maxMarks: 10,
      percentage: 80,
      outcome: 'Pass',
      calculatedAt: passed.submissionHistory[0].assessmentResult.calculatedAt,
    })
    assert.equal(failed.submissionHistory[0].assessmentResult.outcome, 'Fail')

    const employee = await login('associate-self')
    const mine = await apiRequest('/api/conversion/checklists/mine', { cookies: employee.cookies })
    assert.equal(mine.response.status, 200)
    assert.equal(mine.body.assignment.result, 'Pass')
    assert.equal(Object.hasOwn(mine.body.assignment, 'totalMarks'), false)
    assert.match(mine.body.assignment.responses[0].remarks, /Observed and reviewed by L1\./)

    const storeReport = await apiRequest('/api/conversion/checklists/reports/store', { cookies: storeManager.cookies })
    assert.equal(storeReport.response.status, 200)
    assert.deepEqual(storeReport.body.items.map((item) => item.outcome).sort(), ['Fail', 'Pass'])
    assert.equal(Object.hasOwn(storeReport.body.items[0], 'percentage'), false)
    const floorManager = await login('floor-manager-self')
    const observationReport = await apiRequest('/api/conversion/checklists/observations/mine', { cookies: floorManager.cookies })
    assert.equal(observationReport.response.status, 403)
    const associateStoreReport = await apiRequest('/api/conversion/checklists/reports/store', { cookies: employee.cookies })
    assert.equal(associateStoreReport.response.status, 403)
    const floorManagerOrganisationReport = await apiRequest('/api/conversion/checklists/reports/organisation', { cookies: floorManager.cookies })
    assert.equal(floorManagerOrganisationReport.response.status, 403)
    const organisationReport = await apiRequest('/api/conversion/checklists/reports/organisation', {
      cookies: (await login('ld-admin-org')).cookies,
    })
    assert.equal(organisationReport.response.status, 200)
    assert.equal(organisationReport.body.items.length, 2)
  })

  it('keeps L1 and L2 queues separate, enforces the review-chain reviewer, and preserves state after re-login', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(result.response.status, 201)

    // A Floor Manager cannot access the review queue or act on the submission.
    const unassignedFloorManager = await login('floor-manager-store-b')
    result = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', {
      cookies: unassignedFloorManager.cookies,
    })
    assert.equal(result.response.status, 403)
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: unassignedFloorManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(result.response.status, 403)

    // A wrong-store Store Manager sees nothing and cannot act on the submission.
    const wrongStoreManager = await login('store-manager-south-b')
    result = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', { cookies: wrongStoreManager.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.items.length, 0)
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: wrongStoreManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(result.response.status, 404)
    assert.equal((await ConversionOjtAssignment.findById(assignment._id).lean()).currentReviewLevel, 'L1')

    // The assigned Store Manager/ASM L1 reviewer sees one submission and completes it in one step.
    const storeManager = await login('store-manager-north-a')
    result = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', { cookies: storeManager.cookies })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.items.length, 1)
    assert.equal(result.body.items[0].employeeKey, 'TEST-ASSOCIATE-001')
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'approved', comment: 'L1 approval confirmed.' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.status, 'completed')
    assert.equal(result.body.nextReviewLevel, null)

    // A fresh sign-in keeps the terminal state and exposes the final result.
    const refreshedAssociate = await login('associate-self')
    const mine = await apiRequest('/api/conversion/checklists/mine', { cookies: refreshedAssociate.cookies })
    assert.equal(mine.response.status, 200)
    assert.equal(mine.body.assignment.status, 'completed')
    assert.equal(mine.body.assignment.result, 'Pass')
    assert.equal(mine.body.assignment.assessmentResult.percentage, 100)
    assert.deepEqual(mine.body.assignment.reviewHistory.map(({ decision }) => decision), ['approved'])
    const refreshedStoreManager = await login('store-manager-north-a')
    result = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', {
      cookies: refreshedStoreManager.cookies,
    })
    assert.equal(result.body.items.length, 0)
  })

  it('carries all 17 Associate observations into the L1 reviewer workspace', async () => {
    const items = Array.from({ length: 17 }, (_, index) => ({
      itemKey: `observation-${index + 1}`,
      originalSerial: index + 1,
      order: index + 1,
      wording: `Associate observation ${index + 1}`,
    }))
    const template = await createConversionTemplate('associate', items)
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    const submitted = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies,
      method: 'POST',
      body: { responses: items.map(({ itemKey }) => ({ itemKey, rating: 'Always' })) },
    })
    assert.equal(submitted.response.status, 201)

    const storeManager = await login('store-manager-north-a')
    const pending = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', {
      cookies: storeManager.cookies,
    })
    assert.equal(pending.response.status, 200)
    assert.equal(pending.body.items.length, 1)
    assert.equal(pending.body.items[0].sections.flatMap((section) => section.items).length, 17)
    const approved = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(approved.response.status, 200)
    assert.equal(approved.body.status, 'completed')
    assert.equal(approved.body.nextReviewLevel, null)
  })

  it('records L1 return feedback, notifies the employee, and does not advance to L2', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Never' }] },
    })
    assert.equal(result.response.status, 201)

    const storeManager = await login('store-manager-north-a')
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'returned' },
    })
    assert.equal(result.response.status, 400)
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST',
      body: { decision: 'returned', comment: 'Repeat the greeting observation.' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.status, 'returned')

    const notification = await EmployeeNotification.findOne({
      employeeKey: 'TEST-ASSOCIATE-001',
      type: 'submission_returned',
    }).lean()
    assert.ok(notification)
    assert.equal(notification.relatedAssignmentId.toString(), assignment._id.toString())

    result = await apiRequest('/api/conversion/checklists/reviews/mine?queue=associate-observations', { cookies: storeManager.cookies })
    assert.equal(result.body.items.length, 0)

    const refreshedAssociate = await login('associate-self')
    const mine = await apiRequest('/api/conversion/checklists/mine', { cookies: refreshedAssociate.cookies })
    assert.equal(mine.body.assignment.status, 'returned')
    assert.equal(mine.body.assignment.reviewHistory[0].comment, 'Repeat the greeting observation.')
  })

  it('requires feedback when returning at L1 and lets the employee correct and resubmit', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Sometimes' }] },
    })
    assert.equal(result.response.status, 201)

    const storeManager = await login('store-manager-north-a')
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'returned' },
    })
    assert.equal(result.response.status, 400)
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST',
      body: { decision: 'returned', comment: 'Approval needs one more coaching round.' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.status, 'returned')

    const returned = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(returned.currentReviewerEmployeeKey, null)
    assert.equal(returned.submissionHistory[0].status, 'returned')
    assert.deepEqual(
      returned.submissionHistory[0].reviews.map(({ reviewerEmployeeKey, decision }) => ({ reviewerEmployeeKey, decision })),
      [
        { reviewerEmployeeKey: 'TEST-STORE-MANAGER-NORTH-A', decision: 'returned' },
      ],
    )
    assert.equal(await EmployeeNotification.countDocuments({
      employeeKey: 'TEST-ASSOCIATE-001', type: 'submission_returned',
    }), 1)

    const employeeView = await login('associate-self')
    const mine = await apiRequest('/api/conversion/checklists/mine', { cookies: employeeView.cookies })
    assert.equal(mine.body.assignment.status, 'returned')
    assert.deepEqual(mine.body.assignment.reviewHistory.map(({ decision }) => decision), ['returned'])

    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: employeeView.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(result.response.status, 201)
    assert.equal(result.body.attemptNumber, 2)
    const resubmitted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(resubmitted.status, 'submitted')
    assert.equal(resubmitted.currentReviewLevel, 'L1')
    assert.equal(resubmitted.currentReviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    assert.equal(resubmitted.submissionHistory.length, 2)
  })

  it('rejects self-approval even when the acting employee holds the reviewer permission', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(result.response.status, 201)

    // Test-only fixture: give the employee a store-scoped review role and a
    // chain step naming them, then confirm the self-approval guard still wins.
    await RoleAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001',
      roleCode: 'store-manager',
      scope: { type: 'store', id: 'TEST-STORE-NORTH-A' },
      grantSource: 'explicit-admin',
      status: 'active',
      grantedByEmployeeKey: 'TEST-HARNESS',
      reason: 'Self-approval guard test fixture.',
    })
    await ConversionOjtAssignment.updateOne({ _id: assignment._id }, {
      $set: {
        currentReviewerEmployeeKey: 'TEST-ASSOCIATE-001',
        'submissionHistory.0.reviewChain.0.reviewerEmployeeKey': 'TEST-ASSOCIATE-001',
      },
    })

    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: associate.cookies, method: 'POST', body: { decision: 'approved' },
    })
    assert.equal(result.response.status, 403)
    assert.match(result.body.error, /cannot review your own checklist/)
    const deniedAudit = await AuditLog.findOne({
      eventType: 'self_approval_denied',
      actorEmployeeKey: 'TEST-ASSOCIATE-001',
    }).lean()
    assert.ok(deniedAudit)
  })

  it('resolves reviewer chains from store-scoped role assignments and supports multiple active store reviewers', async () => {
    await createStandaloneUser({ employeeKey: 'EMP-MAPPED-ASSOC' })
    await AppUser.updateOne({ employeeKey: 'EMP-MAPPED-ASSOC' }, { $set: { homeStoreKey: 'STORE-MAPPED' } })
    await seedReviewerDirectory('STORE-MAPPED')

    let chain = await resolveReviewChain({
      employeeKey: 'EMP-MAPPED-ASSOC', designation: 'associate', mockAuthEnabled: false,
    })
    assert.deepEqual(chain, [
      { level: 'L1', reviewerEmployeeKey: 'REVIEW-STORE-MANAGER-001', storeKey: 'STORE-MAPPED' },
    ])

    await AppUser.create({
      employeeKey: 'REVIEW-STORE-MANAGER-002',
      identityLinks: [{ issuer: 'urn:vmart:test-directory', subject: 'REVIEW-STORE-MANAGER-002' }],
      displayName: 'Second Directory Store Manager',
      designation: 'Store Manager / ASM',
      status: 'active',
    })
    await RoleAssignment.create({
      employeeKey: 'REVIEW-STORE-MANAGER-002',
      roleCode: 'store-manager',
      scope: { type: 'store', id: 'STORE-MAPPED' },
      grantSource: 'explicit-admin',
      status: 'active',
      grantedByEmployeeKey: 'TEST-HARNESS',
      reason: 'Second same-store Store Manager/ASM fixture.',
    })
    const routing = await resolveReviewRouting({
      employeeKey: 'EMP-MAPPED-ASSOC', designation: 'associate', mockAuthEnabled: false,
    })
    assert.equal(routing.status, 'resolved')
    assert.equal(routing.storeKey, 'STORE-MAPPED')
    assert.deepEqual(routing.eligibleReviewers, ['REVIEW-STORE-MANAGER-001', 'REVIEW-STORE-MANAGER-002'])
    assert.deepEqual(routing.chain, [
      { level: 'L1', reviewerEmployeeKey: 'REVIEW-STORE-MANAGER-001', storeKey: 'STORE-MAPPED' },
    ])

    await AppUser.updateOne({ employeeKey: 'EMP-MAPPED-ASSOC' }, { $set: { homeStoreKey: null } })
    chain = await resolveReviewChain({
      employeeKey: 'EMP-MAPPED-ASSOC', designation: 'associate', mockAuthEnabled: false,
    })
    assert.equal(chain, null)
  })

  it('blocks final approval when a template has not confirmed its scored observation count', async () => {
    const template = await createConversionTemplate('associate')
    await ConversionChecklistTemplate.updateOne(
      { _id: template._id },
      { $set: { scoredObservationCountConfirmed: false } },
    )
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001',
      designation: 'associate',
      checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })

    const associate = await login('associate-self')
    const submitted = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies,
      method: 'POST',
      body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(submitted.response.status, 201)

    const storeManager = await login('store-manager-north-a')
    const l1Decision = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies,
      method: 'POST',
      body: { decision: 'approved' },
    })
    assert.equal(l1Decision.response.status, 409)
    assert.match(l1Decision.body.error, /complete checklist could not be scored/)

    const persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.status, 'submitted')
    assert.equal(persisted.currentReviewLevel, 'L1')
    assert.equal(persisted.submissionHistory[0].status, 'submitted')
    assert.equal(persisted.submissionHistory[0].assessmentResult, null)
  })

  it('routes a legacy submitted demo attempt into the pending reviewer queue without changing its old record', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture', status: 'submitted',
    })
    const legacy = await ConversionOjtSubmission.create({
      employeeKey: 'TEST-ASSOCIATE-001', assignmentId: assignment._id, attemptNumber: 1,
      checklistTemplateId: template._id, templateVersion: template.version,
      responseSnapshot: [{ itemKey: 'sample-1', rating: 'Always' }], status: 'submitted',
    })
    const storeManager = await login('store-manager-north-a')
    const pending = await apiRequest('/api/conversion/checklists/reviews/mine', { cookies: storeManager.cookies })
    assert.equal(pending.response.status, 200)
    assert.equal(pending.body.items.length, 1)
    assert.equal(pending.body.items[0].attemptNumber, 1)
    const routed = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(routed.currentReviewLevel, 'L1')
    assert.equal(routed.currentReviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    assert.equal(routed.submissionHistory[0].reviewChain[0].reviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
    const retained = await ConversionOjtSubmission.findById(legacy._id).lean()
    assert.equal(retained.status, 'submitted')
    assert.equal(retained.responseSnapshot[0].rating, 'Always')
  })

  it('preserves MongoDB ObjectIds while routing an embedded attempt created before review-chain fields', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture', status: 'submitted',
      submissionHistory: [{
        attemptNumber: 1,
        checklistTemplateId: template._id,
        templateVersion: template.version,
        responseSnapshot: [{ itemKey: 'sample-1', rating: 'Always' }],
        status: 'submitted',
        submittedAt: new Date(),
      }],
    })
    const storeManager = await login('store-manager-north-a')
    const pending = await apiRequest('/api/conversion/checklists/reviews/mine', { cookies: storeManager.cookies })
    assert.equal(pending.response.status, 200)
    assert.equal(pending.body.items.length, 1)
    const routed = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(routed.submissionHistory[0].checklistTemplateId.toString(), template._id.toString())
    assert.equal(routed.submissionHistory[0].reviewChain.length, 1)
    assert.equal(routed.currentReviewLevel, 'L1')
  })

  it('returns submissions with a required comment and preserves history on resubmission', async () => {
    const template = await createConversionTemplate('associate')
    const assignment = await ConversionOjtAssignment.create({
      employeeKey: 'TEST-ASSOCIATE-001', designation: 'associate', checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const associate = await login('associate-self')
    let result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Never' }] },
    })
    assert.equal(result.response.status, 201)
    const storeManager = await login('store-manager-north-a')
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'returned' },
    })
    assert.equal(result.response.status, 400)
    result = await apiRequest(`/api/conversion/checklists/reviews/${assignment._id}`, {
      cookies: storeManager.cookies, method: 'POST', body: { decision: 'returned', comment: 'Please repeat the customer greeting observation.' },
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.status, 'returned')
    const learnerView = await apiRequest('/api/conversion/checklists/mine', { cookies: associate.cookies })
    assert.equal(learnerView.body.assignment.status, 'returned')
    assert.equal(learnerView.body.assignment.reviewHistory[0].comment, 'Please repeat the customer greeting observation.')

    result = await apiRequest('/api/conversion/checklists/mine/submit', {
      cookies: associate.cookies, method: 'POST', body: { responses: [{ itemKey: 'sample-1', rating: 'Always' }] },
    })
    assert.equal(result.response.status, 201)
    assert.equal(result.body.attemptNumber, 2)
    const persisted = await ConversionOjtAssignment.findById(assignment._id).lean()
    assert.equal(persisted.submissionHistory.length, 2)
    assert.equal(persisted.submissionHistory[0].reviews[0].comment, 'Please repeat the customer greeting observation.')
    assert.equal(persisted.currentReviewLevel, 'L1')
    assert.equal(persisted.currentReviewerEmployeeKey, 'TEST-STORE-MANAGER-NORTH-A')
  })

  it('refuses mock startup in a production environment before attempting any connection', () => {
    const result = spawnSync(process.execPath, ['src/server.js'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, NODE_ENV: 'production', MOCK_AUTH_ENABLED: 'true' },
      encoding: 'utf8',
      timeout: 5000,
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /only be enabled when NODE_ENV is development/)
    assert.doesNotMatch(result.stdout + result.stderr, /mongodb:\/\/127\.0\.0\.1/)
  })

  it('allows only a Super Admin to create searchable employee accounts and returns a one-time token only once', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    assert.equal(adminSession.response.status, 200)

    const unsupported = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-UNMAPPED-001', displayName: 'Unmapped Employee', designation: 'Security Guard' },
    })
    assert.equal(unsupported.response.status, 400)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'EMP-UNMAPPED-001' }), 0)

    const csrfDenied = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-CSRF-DENIED', displayName: 'No CSRF', designation: 'Associate' },
      csrf: false,
    })
    assert.equal(csrfDenied.response.status, 403)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'EMP-CSRF-DENIED' }), 0)

    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: ' emp-onboard-001 ', displayName: 'New Employee', designation: 'Associate' },
    })
    assert.equal(created.response.status, 201)
    assert.equal(created.body.employee.employeeKey, 'EMP-ONBOARD-001')
    assert.equal(created.body.employee.hasPassword, false)
    assert.equal(created.body.employee.hasLinkedIdentity, true)
    assert.deepEqual(created.body.roleAssignment, {
      roleCode: 'associate',
      label: 'Associate',
      scope: { type: 'self', id: 'EMP-ONBOARD-001' },
    })
    assert.match(created.body.setupToken, /^[A-Za-z0-9_-]{43}$/)
    const employeeRole = await RoleAssignment.findOne({ employeeKey: 'EMP-ONBOARD-001' }).lean()
    assert.equal(employeeRole.roleCode, 'associate')
    assert.equal(employeeRole.grantSource, 'designation-mapping')
    assert.deepEqual(employeeRole.scope, { type: 'self', id: 'EMP-ONBOARD-001' })

    const stored = await AppUser.findOne({ employeeKey: 'EMP-ONBOARD-001' })
      .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
      .lean()
    assert.equal(stored.passwordHash, undefined)
    assert.notEqual(stored.setupTokenHash, created.body.setupToken)
    assert.equal(stored.setupTokenHash, (await import('../src/security/session.js')).hashValue(created.body.setupToken))
    assert.ok(stored.setupTokenExpiresAt > new Date())

    const byName = await standaloneRequest('/api/admin/users?search=New%20Employee&designation=Associate&status=active', {
      cookies: adminSession.cookies,
    })
    assert.equal(byName.response.status, 200)
    assert.equal(byName.body.total, 1)
    assert.equal(byName.body.items[0].employeeKey, 'EMP-ONBOARD-001')

    const audit = await AuditLog.find({ subjectEmployeeKey: 'EMP-ONBOARD-001' }).lean()
    assert.deepEqual(new Set(audit.map((event) => event.eventType)), new Set([
      'employee_account_created',
      'employee_setup_link_issued',
      'role_granted',
    ]))
    assert.doesNotMatch(JSON.stringify(audit), new RegExp(created.body.setupToken))
    assert.doesNotMatch(JSON.stringify(audit), /passwordHash|password\s*:/i)

    const reissued = await standaloneRequest('/api/admin/users/EMP-ONBOARD-001/setup-link', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: {},
    })
    assert.equal(reissued.response.status, 200)
    assert.notEqual(reissued.body.setupToken, created.body.setupToken)
    assert.equal((await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: created.body.setupToken },
    })).response.status, 400)
    assert.equal((await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: reissued.body.setupToken },
    })).response.status, 200)
    const accountHistory = await standaloneRequest('/api/admin/users/EMP-ONBOARD-001/account-history', {
      cookies: adminSession.cookies,
    })
    assert.equal(accountHistory.response.status, 200)
    assert.ok(accountHistory.body.items.some((event) => event.eventType === 'employee_setup_link_issued'))

    const associate = await createStandaloneUser({ employeeKey: 'EMP-NONADMIN-001' })
    const associateSession = await standaloneLogin(associate.employeeKey, 'correct-horse-battery-staple')
    const denied = await standaloneRequest('/api/admin/users', {
      cookies: associateSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-NONADMIN-TARGET', displayName: 'Not Allowed', designation: 'Associate' },
    })
    assert.equal(denied.response.status, 403)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'EMP-NONADMIN-TARGET' }), 0)
  })

  it('rejects duplicate employee identifiers and does not let edits change login identity or protected fields', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-EDIT-001', displayName: 'Before Edit', designation: 'Associate' },
    })
    assert.equal(created.response.status, 201)

    const duplicate = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'emp-edit-001', displayName: 'Duplicate', designation: 'Associate' },
    })
    assert.equal(duplicate.response.status, 409)
    assert.equal(await AppUser.countDocuments({ employeeKey: 'EMP-EDIT-001' }), 1)

    const mismatchedDesignation = await standaloneRequest('/api/admin/users/EMP-EDIT-001', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { displayName: 'Updated Employee', designation: 'Floor Manager' },
    })
    assert.equal(mismatchedDesignation.response.status, 409)

    const edited = await standaloneRequest('/api/admin/users/EMP-EDIT-001', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { displayName: 'Updated Employee', designation: 'Associate' },
    })
    assert.equal(edited.response.status, 200)
    assert.equal(edited.body.employee.employeeKey, 'EMP-EDIT-001')
    assert.equal(edited.body.employee.displayName, 'Updated Employee')
    assert.equal(edited.body.employee.designation, 'Associate')

    const protectedEdit = await standaloneRequest('/api/admin/users/EMP-EDIT-001', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { employeeKey: 'SUPER-ADMIN', displayName: 'Changed', designation: 'Associate', status: 'active' },
    })
    assert.equal(protectedEdit.response.status, 400)
    const associate = await createStandaloneUser({ employeeKey: 'EMP-EDIT-ASSOCIATE' })
    const associateSession = await standaloneLogin(associate.employeeKey, 'correct-horse-battery-staple')
    const deniedEdit = await standaloneRequest('/api/admin/users/EMP-EDIT-001', {
      cookies: associateSession.cookies,
      method: 'PUT',
      body: { displayName: 'Unauthorized Edit', designation: 'Associate' },
    })
    assert.equal(deniedEdit.response.status, 403)
    assert.equal((await AppUser.findOne({ employeeKey: 'EMP-EDIT-001' })).displayName, 'Updated Employee')
    assert.ok(await AuditLog.exists({ subjectEmployeeKey: 'EMP-EDIT-001', eventType: 'employee_details_updated' }))
  })

  it('sets passwords through a valid single-use setup link and then permits standalone login', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-SETUP-001', displayName: 'Setup Employee', designation: 'Associate' },
    })
    const token = created.body.setupToken

    const verified = await standaloneRequest('/api/auth/setup/verify', { method: 'POST', body: { token } })
    assert.equal(verified.response.status, 200)
    assert.deepEqual(verified.body, { valid: true })

    const shortPassword = await standaloneRequest('/api/auth/setup/password', {
      method: 'POST',
      body: { token, password: 'too-short' },
    })
    assert.equal(shortPassword.response.status, 400)
    assert.match(shortPassword.body.error, /12 and 1024/)

    const password = 'employee-initial-password-2026'
    const configured = await standaloneRequest('/api/auth/setup/password', {
      method: 'POST',
      body: { token, password },
    })
    assert.equal(configured.response.status, 200)
    assert.deepEqual(configured.body, { configured: true })

    const stored = await AppUser.findOne({ employeeKey: 'EMP-SETUP-001' })
      .select('+passwordHash +setupTokenHash +setupTokenExpiresAt')
      .lean()
    assert.notEqual(stored.passwordHash, password)
    assert.equal(await verifyPassword(password, stored.passwordHash), true)
    assert.equal(stored.setupTokenHash, undefined)
    assert.equal(stored.setupTokenExpiresAt, undefined)

    const template = await createConversionTemplate('associate')
    await ConversionOjtAssignment.create({
      employeeKey: 'EMP-SETUP-001',
      designation: 'associate',
      checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })
    const otherEmployee = await createStandaloneUser({ employeeKey: 'EMP-OTHER-001' })
    await ConversionOjtAssignment.create({
      employeeKey: otherEmployee.employeeKey,
      designation: 'associate',
      checklistTemplateId: template._id,
      status: 'in_progress',
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })

    const employeeSession = await standaloneLogin('EMP-SETUP-001', password)
    assert.equal(employeeSession.response.status, 200)
    const profile = await standaloneRequest('/api/auth/me', { cookies: employeeSession.cookies })
    assert.equal(profile.response.status, 200)
    assert.equal(profile.body.employeeKey, 'EMP-SETUP-001')
    const restoredProfile = await standaloneRequest('/api/auth/me', { cookies: employeeSession.cookies })
    assert.equal(restoredProfile.response.status, 200)
    const access = await standaloneRequest('/api/auth/access', { cookies: employeeSession.cookies })
    assert.equal(access.response.status, 200)
    assert.deepEqual(access.body.roles.map(({ roleCode, scope }) => ({ roleCode, scope })), [{
      roleCode: 'associate',
      scope: { type: 'self', id: 'EMP-SETUP-001' },
    }])
    assert.ok(access.body.roles[0].permissions.includes('conversion.assignment.submit.self'))
    assert.equal(access.body.roles[0].permissions.includes('conversion.review.store'), false)

    const ownChecklist = await standaloneRequest('/api/conversion/checklists/mine', { cookies: employeeSession.cookies })
    assert.equal(ownChecklist.response.status, 200)
    assert.equal(ownChecklist.body.template.designation, 'associate')
    assert.equal(ownChecklist.body.assignment.status, 'assigned')

    const adminDenied = await standaloneRequest('/api/admin/users', { cookies: employeeSession.cookies })
    assert.equal(adminDenied.response.status, 403)
    const reviewDenied = await standaloneRequest('/api/conversion/checklists/reviews/mine', { cookies: employeeSession.cookies })
    assert.equal(reviewDenied.response.status, 403)

    const adminProfile = await standaloneRequest('/api/auth/me', { cookies: adminSession.cookies })
    assert.equal(adminProfile.response.status, 200)
    const adminAccess = await standaloneRequest('/api/admin/users', { cookies: adminSession.cookies })
    assert.equal(adminAccess.response.status, 200)

    const reusedVerification = await standaloneRequest('/api/auth/setup/verify', { method: 'POST', body: { token } })
    const reusedSetup = await standaloneRequest('/api/auth/setup/password', {
      method: 'POST',
      body: { token, password: 'another-initial-password-2026' },
    })
    assert.equal(reusedVerification.response.status, 400)
    assert.equal(reusedSetup.response.status, 400)
    const resetLink = await standaloneRequest('/api/admin/users/EMP-SETUP-001/setup-link', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: {},
    })
    assert.equal(resetLink.response.status, 409)

    const events = await AuditLog.find({ subjectEmployeeKey: 'EMP-SETUP-001' }).lean()
    assert.ok(events.some((event) => event.eventType === 'employee_initial_password_configured'))
    assert.doesNotMatch(JSON.stringify(events), new RegExp(token))
    assert.doesNotMatch(JSON.stringify(events), new RegExp(password))
    assert.equal(events.some((event) => Object.hasOwn(event, 'passwordHash')), false)
  })

  it('rejects employee sign-in access clearly until a legacy account receives a self-scoped role, then restores its session', async () => {
    const admin = await createStandaloneAdmin('TEST-ROLE-REPAIR-ADMIN')
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const employee = await AppUser.create({
      employeeKey: 'EMP-LEGACY-ROLE-001',
      identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: 'EMP-LEGACY-ROLE-001' }],
      displayName: 'Legacy Employee',
      designation: 'Associate',
      passwordHash: await hashPassword('correct-horse-battery-staple'),
      status: 'active',
    })

    const employeeSession = await standaloneLogin(employee.employeeKey, 'correct-horse-battery-staple')
    assert.equal(employeeSession.response.status, 200)
    const deniedProfile = await standaloneRequest('/api/auth/me', { cookies: employeeSession.cookies })
    assert.equal(deniedProfile.response.status, 403)
    assert.match(deniedProfile.body.error, /sign-in succeeded.*missing the access/i)
    assert.equal(await AuthSession.countDocuments({ employeeKey: employee.employeeKey, revokedAt: null }), 1)

    const grant = await standaloneRequest('/api/admin/role-assignments', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: {
        employeeKey: employee.employeeKey,
        roleCode: 'associate',
        scope: { type: 'self', id: employee.employeeKey },
        reason: 'Restore the required self-scoped employee workspace access.',
      },
    })
    assert.equal(grant.response.status, 201)

    const restored = await standaloneRequest('/api/auth/me', { cookies: employeeSession.cookies })
    assert.equal(restored.response.status, 200)
    assert.equal(restored.body.employeeKey, employee.employeeKey)
    const access = await standaloneRequest('/api/auth/access', { cookies: employeeSession.cookies })
    assert.equal(access.response.status, 200)
    assert.equal(access.body.roles[0].roleCode, 'associate')

    const revokeLastWorkspaceRole = await standaloneRequest(`/api/admin/role-assignments/${grant.body.assignment.id}`, {
      cookies: adminSession.cookies,
      method: 'DELETE',
      body: { reason: 'Test last-workspace-role protection.' },
    })
    assert.equal(revokeLastWorkspaceRole.response.status, 409)
    assert.equal(await RoleAssignment.countDocuments({
      employeeKey: employee.employeeKey,
      roleCode: 'associate',
      status: 'active',
    }), 1)

    const adminProfile = await standaloneRequest('/api/auth/me', { cookies: adminSession.cookies })
    assert.equal(adminProfile.response.status, 200)
    const adminApi = await standaloneRequest('/api/admin/users', { cookies: adminSession.cookies })
    assert.equal(adminApi.response.status, 200)
  })

  it('assigns Floor Managers only self-scoped workspace access, not reviewer permissions', async () => {
    const admin = await createStandaloneAdmin('TEST-FM-ONBOARD-ADMIN')
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-FM-ONBOARD-001', displayName: 'Floor Manager Employee', designation: 'Floor Manager' },
    })
    assert.equal(created.response.status, 201)
    assert.equal(created.body.employee.designation, 'Floor Manager')
    assert.equal(created.body.roleAssignment.roleCode, 'floor-manager')
    assert.deepEqual(created.body.roleAssignment.scope, { type: 'self', id: 'EMP-FM-ONBOARD-001' })

    const token = created.body.setupToken
    const configured = await standaloneRequest('/api/auth/setup/password', {
      method: 'POST',
      body: { token, password: 'floor-manager-initial-password-2026' },
    })
    assert.equal(configured.response.status, 200)
    const template = await createConversionTemplate('floor_manager')
    await ConversionOjtAssignment.create({
      employeeKey: 'EMP-FM-ONBOARD-001',
      designation: 'floor_manager',
      checklistTemplateId: template._id,
      assignedByEmployeeKey: 'SYSTEM:test-fixture',
    })

    const employeeSession = await standaloneLogin('EMP-FM-ONBOARD-001', 'floor-manager-initial-password-2026')
    assert.equal(employeeSession.response.status, 200)
    const access = await standaloneRequest('/api/auth/access', { cookies: employeeSession.cookies })
    assert.equal(access.response.status, 200)
    assert.equal(access.body.roles[0].roleCode, 'floor-manager')
    assert.deepEqual(access.body.roles[0].scope, { type: 'self', id: 'EMP-FM-ONBOARD-001' })
    assert.equal(access.body.roles[0].permissions.includes('conversion.review.store'), false)
    assert.equal(access.body.roles[0].permissions.includes('scope.read.store'), false)
    const checklist = await standaloneRequest('/api/conversion/checklists/mine', { cookies: employeeSession.cookies })
    assert.equal(checklist.response.status, 200)
    assert.equal(checklist.body.template.designation, 'floor_manager')
    const reviews = await standaloneRequest('/api/conversion/checklists/reviews/mine', { cookies: employeeSession.cookies })
    assert.equal(reviews.response.status, 403)
  })

  it('rejects expired and invalid setup links without creating or changing an account password', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-EXPIRED-001', displayName: 'Expired Link User', designation: 'Associate' },
    })
    await AppUser.updateOne(
      { employeeKey: 'EMP-EXPIRED-001' },
      { $set: { setupTokenExpiresAt: new Date(Date.now() - 1000) } },
    )
    const expired = await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: created.body.setupToken },
    })
    const expiredPassword = await standaloneRequest('/api/auth/setup/password', {
      method: 'POST',
      body: { token: created.body.setupToken, password: 'employee-initial-password-2026' },
    })
    assert.equal(expired.response.status, 400)
    assert.equal(expiredPassword.response.status, 400)
    assert.equal(await AppUser.findOne({ employeeKey: 'EMP-EXPIRED-001' }).select('+passwordHash').then((user) => user.passwordHash), undefined)

    const invalid = await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: 'A'.repeat(43) },
    })
    assert.equal(invalid.response.status, 400)
    assert.match(invalid.body.error, /invalid, expired, or already used/i)

    const untrustedOrigin = await fetch(`${standaloneBaseUrl}/api/auth/setup/verify`, {
      method: 'POST',
      headers: { origin: 'https://untrusted.example', 'content-type': 'application/json' },
      body: JSON.stringify({ token: created.body.setupToken }),
    })
    assert.equal(untrustedOrigin.status, 403)
  })

  it('rate limits setup-link verification attempts', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const created = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-RATE-001', displayName: 'Rate Limited User', designation: 'Associate' },
    })
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const verified = await standaloneRequest('/api/auth/setup/verify', {
        method: 'POST',
        body: { token: created.body.setupToken },
      })
      assert.equal(verified.response.status, 200)
    }
    const limited = await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: created.body.setupToken },
    })
    assert.equal(limited.response.status, 429)
  })

  it('deactivates accounts, invalidates sessions, blocks login, and protects self and Super Admin accounts', async () => {
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const employee = await createStandaloneUser({ employeeKey: 'EMP-DISABLE-001' })
    const employeeSession = await standaloneLogin(employee.employeeKey, 'correct-horse-battery-staple')
    assert.equal(employeeSession.response.status, 200)

    const deactivated = await standaloneRequest('/api/admin/users/EMP-DISABLE-001/status', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { status: 'disabled' },
    })
    assert.equal(deactivated.response.status, 200)
    assert.equal(deactivated.body.employee.status, 'disabled')
    assert.equal(deactivated.body.sessionsInvalidated, true)
    assert.ok((await AuthSession.findOne({ employeeKey: employee.employeeKey })).revokedAt)
    assert.equal((await standaloneLogin(employee.employeeKey, 'correct-horse-battery-staple')).response.status, 401)
    assert.equal((await standaloneRequest('/api/auth/me', { cookies: employeeSession.cookies })).response.status, 401)

    const activated = await standaloneRequest('/api/admin/users/EMP-DISABLE-001/status', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { status: 'active' },
    })
    assert.equal(activated.response.status, 200)
    assert.equal(activated.body.employee.status, 'active')
    assert.ok(await AuditLog.exists({ subjectEmployeeKey: employee.employeeKey, eventType: 'employee_account_deactivated' }))
    assert.ok(await AuditLog.exists({ subjectEmployeeKey: employee.employeeKey, eventType: 'employee_account_activated' }))

    const selfDeactivation = await standaloneRequest(`/api/admin/users/${admin.employeeKey}/status`, {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { status: 'disabled' },
    })
    assert.equal(selfDeactivation.response.status, 409)
    const otherAdmin = await createStandaloneAdmin('TEST-ADMIN-002')
    const protectedAdmin = await standaloneRequest(`/api/admin/users/${admin.employeeKey}/status`, {
      cookies: (await standaloneLogin(otherAdmin.employeeKey, 'test-super-admin-password')).cookies,
      method: 'PUT',
      body: { status: 'disabled' },
    })
    assert.equal(protectedAdmin.response.status, 409)
    assert.equal((await AppUser.findOne({ employeeKey: admin.employeeKey })).status, 'active')

    const pending = await standaloneRequest('/api/admin/users', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: 'EMP-PENDING-DISABLE', displayName: 'Pending Setup', designation: 'Associate' },
    })
    const pendingDeactivation = await standaloneRequest('/api/admin/users/EMP-PENDING-DISABLE/status', {
      cookies: adminSession.cookies,
      method: 'PUT',
      body: { status: 'disabled' },
    })
    assert.equal(pendingDeactivation.response.status, 200)
    const revokedSetupLink = await standaloneRequest('/api/auth/setup/verify', {
      method: 'POST',
      body: { token: pending.body.setupToken },
    })
    assert.equal(revokedSetupLink.response.status, 400)
  })

  it('initializes OJT checklists and rules idempotently without overwriting administrator edits', async () => {
    const initializedAt = new Date('2026-01-01T00:00:00.000Z')
    const first = await initializeOjtConfiguration({ now: initializedAt })
    assert.deepEqual(first.checklists.created.sort(), ['conversion-associate-v1', 'conversion-floor-manager-v1'])
    assert.deepEqual(first.rules.created.sort(), ['conversion-associate', 'conversion-floor-manager'])

    await ConversionOjtRuleTemplate.updateOne(
      { ruleCode: 'conversion-associate', version: 1 },
      { $set: { active: false, assignmentDurationValue: 9, updatedBy: 'TEST-ADMIN' } },
    )
    const second = await initializeOjtConfiguration({ now: new Date('2026-02-01T00:00:00.000Z') })
    assert.deepEqual(second.checklists.alreadyExisting.sort(), ['conversion-associate-v1', 'conversion-floor-manager-v1'])
    assert.deepEqual(second.rules.alreadyExisting.sort(), ['conversion-associate', 'conversion-floor-manager'])
    assert.equal(await ConversionChecklistTemplate.countDocuments({}), 2)
    assert.equal(await ConversionOjtRuleTemplate.countDocuments({}), 2)

    const editedRule = await ConversionOjtRuleTemplate.findOne({ ruleCode: 'conversion-associate' }).lean()
    assert.equal(editedRule.active, false)
    assert.equal(editedRule.assignmentDurationValue, 9)
  })

  it('calculates calendar deadlines and month-end refresher dates without fixed-day approximations', () => {
    assert.equal(addCalendarDays(new Date('2026-01-09T12:00:00.000Z'), 7).toISOString(), '2026-01-16T12:00:00.000Z')
    assert.equal(addCalendarMonths(new Date('2025-01-31T12:00:00.000Z'), 3).toISOString(), '2025-04-30T12:00:00.000Z')
    assert.equal(addCalendarMonths(new Date('2024-11-30T12:00:00.000Z'), 3).toISOString(), '2025-02-28T12:00:00.000Z')
  })

  it('assigns the rule-selected checklist, exposes own workspace data, and prevents duplicate or cross-employee access', async () => {
    await initializeOjtConfiguration()
    const admin = await createStandaloneAdmin()
    const adminSession = await standaloneLogin(admin.employeeKey, 'test-super-admin-password')
    const employee = await createStandaloneUser({ employeeKey: 'EMP-OJT-ASSOC-001' })

    const created = await standaloneRequest('/api/admin/ojt/assignments', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: employee.employeeKey, assignmentType: 'initial' },
    })
    assert.equal(created.response.status, 201)
    assert.equal(created.body.assignment.designation, 'associate')
    assert.equal(created.body.assignment.assignmentType, 'initial')
    assert.equal(new Date(created.body.assignment.dueAt).getTime() - new Date(created.body.assignment.assignedAt).getTime(), 7 * 86400000)
    assert.ok(created.body.assignment.checklist.title)
    assert.ok(await AuditLog.exists({ subjectEmployeeKey: employee.employeeKey, eventType: 'ojt_assignment_created' }))
    assert.ok(await EmployeeNotification.exists({ employeeKey: employee.employeeKey, type: 'ojt_assigned' }))

    const employeeSession = await standaloneLogin(employee.employeeKey, 'correct-horse-battery-staple')
    const dashboard = await standaloneRequest('/api/conversion/workspace/dashboard', { cookies: employeeSession.cookies })
    assert.equal(dashboard.response.status, 200)
    assert.equal(dashboard.body.currentAssignment.status, 'assigned')
    assert.equal(dashboard.body.currentAssignment.completionPercentage, 0)
    assert.equal(dashboard.body.pendingAssignments, 1)

    const checklist = await standaloneRequest('/api/conversion/checklists/mine', { cookies: employeeSession.cookies })
    assert.equal(checklist.response.status, 200)
    assert.equal(checklist.body.template.code, 'conversion-associate-v1')
    assert.equal(checklist.body.template.sections[0].items.length, 5)

    await ConversionChecklistTemplate.updateOne(
      { code: 'conversion-associate-v1' },
      { $set: { 'sections.0.items.0.wording': 'Changed master template wording.' } },
    )
    const immutableChecklist = await standaloneRequest('/api/conversion/checklists/mine', { cookies: employeeSession.cookies })
    assert.equal(immutableChecklist.body.template.sections[0].items[0].wording, 'Always be in best of grooming. (Uniform-1, Presentable-2, Hygiene-2)')

    const history = await standaloneRequest('/api/conversion/workspace/history', { cookies: employeeSession.cookies })
    assert.equal(history.response.status, 200)
    assert.equal(history.body.assignments.length, 1)
    assert.equal(history.body.assignments[0].id, created.body.assignment.id)

    const notifications = await standaloneRequest('/api/conversion/workspace/notifications', { cookies: employeeSession.cookies })
    assert.equal(notifications.response.status, 200)
    assert.equal(notifications.body.unreadCount, 1)
    assert.equal(notifications.body.notifications[0].type, 'ojt_assigned')
    const markedRead = await standaloneRequest(`/api/conversion/workspace/notifications/${notifications.body.notifications[0]._id}/read`, {
      cookies: employeeSession.cookies,
      method: 'PUT',
      body: {},
    })
    assert.equal(markedRead.response.status, 200)

    await EmployeeNotification.insertMany(Array.from({ length: 25 }, (_, index) => ({
      employeeKey: employee.employeeKey,
      eventKey: `pagination-test:${index}`,
      type: 'ojt_assigned',
      title: `Assignment notification ${index + 1}`,
      message: 'Test notification.',
    })))
    const notificationsPageTwo = await standaloneRequest('/api/conversion/workspace/notifications?page=2', {
      cookies: employeeSession.cookies,
    })
    assert.equal(notificationsPageTwo.response.status, 200)
    assert.equal(notificationsPageTwo.body.page, 2)
    assert.equal(notificationsPageTwo.body.total, 26)
    assert.equal(notificationsPageTwo.body.totalPages, 2)
    assert.equal(notificationsPageTwo.body.notifications.length, 1)

    const duplicate = await standaloneRequest('/api/admin/ojt/assignments', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: employee.employeeKey, assignmentType: 'initial' },
    })
    assert.equal(duplicate.response.status, 409)

    const massAssignmentAttempt = await standaloneRequest('/api/admin/ojt/assignments', {
      cookies: adminSession.cookies,
      method: 'POST',
      body: { employeeKey: employee.employeeKey, designation: 'floor_manager', checklistTemplateId: '000000000000000000000000', dueAt: '2026-01-01' },
    })
    assert.equal(massAssignmentAttempt.response.status, 400)

    const forbiddenAdminView = await standaloneRequest('/api/admin/ojt/rules', { cookies: employeeSession.cookies })
    assert.equal(forbiddenAdminView.response.status, 403)

    const otherEmployee = await createStandaloneUser({ employeeKey: 'EMP-OJT-OTHER-001' })
    const otherAssignment = await createOjtAssignment({
      employeeKey: otherEmployee.employeeKey,
      actorEmployeeKey: admin.employeeKey,
    })
    const otherSession = await standaloneLogin(otherEmployee.employeeKey, 'correct-horse-battery-staple')
    const otherHistory = await standaloneRequest('/api/conversion/workspace/history', { cookies: otherSession.cookies })
    assert.equal(otherHistory.body.assignments.length, 1)
    assert.equal(otherHistory.body.assignments[0].id, otherAssignment._id.toString())
    assert.notEqual(otherHistory.body.assignments[0].id, created.body.assignment.id)
    const crossEmployeeRead = await standaloneRequest(`/api/conversion/workspace/notifications/${notifications.body.notifications[0]._id}/read`, {
      cookies: otherSession.cookies,
      method: 'PUT',
      body: {},
    })
    assert.equal(crossEmployeeRead.response.status, 404)
  })

  it('maps Floor Managers only to the Floor Manager rule and rejects unsupported employee designations', async () => {
    await initializeOjtConfiguration()
    const floorManager = await createStandaloneUser({ employeeKey: 'EMP-OJT-FM-001' })
    await AppUser.updateOne({ employeeKey: floorManager.employeeKey }, { $set: { designation: 'Floor Manager' } })
    const assignment = await createOjtAssignment({
      employeeKey: floorManager.employeeKey,
      actorEmployeeKey: 'TEST-ADMIN',
      now: new Date(),
    })
    assert.equal(assignment.designation, 'floor_manager')
    assert.equal(assignment.checklistSnapshot.code, 'conversion-floor-manager-v1')

    const unsupported = await createStandaloneUser({ employeeKey: 'EMP-OJT-UNSUPPORTED-001' })
    await AppUser.updateOne({ employeeKey: unsupported.employeeKey }, { $set: { designation: 'Store Manager' } })
    await assert.rejects(
      createOjtAssignment({ employeeKey: unsupported.employeeKey, actorEmployeeKey: 'TEST-ADMIN' }),
      (error) => error.code === 'unsupported_designation',
    )
  })

  it('creates one refresher only after the successful approval interval and retains the prior cycle', async () => {
    const initializedAt = new Date('2025-01-01T00:00:00.000Z')
    await initializeOjtConfiguration({ now: initializedAt })
    const employee = await createStandaloneUser({ employeeKey: 'EMP-OJT-REFRESH-001' })
    const assignedAt = new Date('2025-01-31T12:00:00.000Z')
    const initial = await createOjtAssignment({
      employeeKey: employee.employeeKey,
      actorEmployeeKey: 'TEST-ADMIN',
      now: assignedAt,
    })
    const approvedAt = new Date('2025-01-31T15:00:00.000Z')
    const eligibleAt = addCalendarMonths(approvedAt, 3)
    const checklistItems = [
      ...initial.checklistSnapshot.sections.flatMap((section) => section.items),
      ...initial.checklistSnapshot.items,
    ]
    const maxMarks = checklistItems.length * 2
    await ConversionOjtAssignment.updateOne({ _id: initial._id }, {
      $set: {
        status: 'completed',
        completedAt: approvedAt,
        nextRefresherEligibleAt: eligibleAt,
        submissionHistory: [{
          attemptNumber: 1,
          checklistTemplateId: initial.checklistTemplateId,
          templateVersion: initial.checklistSnapshot.version,
          responseSnapshot: checklistItems.map((item) => ({ itemKey: item.itemKey, rating: 'Always', remarks: '' })),
          status: 'approved',
          submittedAt: approvedAt,
          reviews: [],
          reviewChain: [],
          assessmentResult: { totalMarks: maxMarks, maxMarks, percentage: 100, outcome: 'Pass', calculatedAt: approvedAt },
        }],
      },
    }, { runValidators: true })

    const beforeEligible = await processDueRefreshers({ now: new Date(eligibleAt.getTime() - 1) })
    assert.equal(beforeEligible.created.length, 0)
    const atEligible = await processDueRefreshers({ now: eligibleAt })
    assert.equal(atEligible.created.length, 1)
    assert.equal(atEligible.created[0].assignmentType, 'refresher')
    assert.equal(atEligible.created[0].previousAssignmentId.toString(), initial._id.toString())
    assert.equal(atEligible.created[0].cycleId, `refresher:${initial._id.toString()}`)
    assert.equal(atEligible.created[0].dueAt.getTime() - eligibleAt.getTime(), 7 * 86400000)

    const repeated = await processDueRefreshers({ now: eligibleAt })
    assert.equal(repeated.created.length, 0)
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: employee.employeeKey }), 2)
  })

  it('creates idempotent due reminders only for the employee who owns each assignment', async () => {
    await initializeOjtConfiguration()
    const employee = await createStandaloneUser({ employeeKey: 'EMP-OJT-REMINDER-001' })
    const assignment = await createOjtAssignment({
      employeeKey: employee.employeeKey,
      actorEmployeeKey: 'TEST-ADMIN',
      now: new Date(),
    })
    const reminderRun = await processDueAssignmentNotifications({ now: new Date(assignment.dueAt.getTime() - 60 * 60 * 1000) })
    assert.equal(reminderRun.length, 1)
    await processDueAssignmentNotifications({ now: new Date(assignment.dueAt.getTime() - 30 * 60 * 1000) })
    assert.equal(await EmployeeNotification.countDocuments({ employeeKey: employee.employeeKey, type: 'due_soon' }), 1)
  })
})
