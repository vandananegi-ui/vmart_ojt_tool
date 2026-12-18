import assert from 'node:assert/strict'
import { after, afterEach, before, beforeEach, describe, it } from 'node:test'
import mongoose from 'mongoose'
import { createApp } from '../src/app.js'
import AppUser from '../src/models/AppUser.js'
import AuditLog from '../src/models/AuditLog.js'
import AuthSession from '../src/models/AuthSession.js'
import ConversionOjtAssignment from '../src/models/ConversionOjtAssignment.js'
import ConversionChecklistTemplate from '../src/models/ConversionChecklistTemplate.js'
import ConversionOjtRuleTemplate from '../src/models/ConversionOjtRuleTemplate.js'
import EmployeeNotification from '../src/models/EmployeeNotification.js'
import LoginAttempt from '../src/models/LoginAttempt.js'
import RoleAssignment from '../src/models/RoleAssignment.js'
import RoleAssignmentEvent from '../src/models/RoleAssignmentEvent.js'
import RoleDefinition from '../src/models/RoleDefinition.js'
import { mockRoleDefinitions } from '../src/dev/roleCatalog.js'
import { hashPassword } from '../src/security/passwords.js'
import { initializeOjtConfiguration } from '../src/services/ojtAssignmentService.js'
import { evaluateEligibility, projectEmployee } from '../src/services/clickHouseEmployeeLookupService.js'

const defaultTestUri = 'mongodb://127.0.0.1:27017/vmart_digital_ojt_stage17b13_test'
const testUri = process.env.TEST_MONGODB_URI || defaultTestUri
const testUriParts = new URL(testUri)
if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(testUriParts.hostname)
  || testUriParts.pathname === '/vmart_digital_ojt') {
  throw new Error(`Refusing to run Stage 1.7B.13 tests against unsafe database URI: ${testUri}`)
}

function createFakeClickHouseService(directoryRef) {
  const rows = () => directoryRef.current
  return {
    config: { enabled: true },
    employeeLookup: {
      async lookupByEmployeeCode(codeInput) {
        const code = String(codeInput || '').trim().toUpperCase()
        const matches = rows().filter((row) => String(row.EMP_CODE || '').trim().toUpperCase() === code)
        if (!matches.length) return { status: 'not_found', employee: null, eligibility: null }
        if (matches.length > 1) return { status: 'duplicate_records', employee: null, eligibility: null }
        const emp = projectEmployee(matches[0])
        return {
          status: 'found',
          employee: emp,
          eligibility: evaluateEligibility(emp.EMPLOYMENT_STATUS),
        }
      },
    },
    employeeDirectory: {
      async listZones() {
        const zones = [...new Set(rows().map((row) => (row.ZONE || '').trim()).filter(Boolean))].sort()
        return { status: 'ok', zones }
      },
      async listRegions(zone = '') {
        const z = zone.trim().toLowerCase()
        const regions = [...new Set(rows()
          .filter((row) => !z || (row.ZONE || '').trim().toLowerCase() === z)
          .map((row) => (row.REGION || '').trim())
          .filter(Boolean))].sort()
        return { status: 'ok', regions }
      },
      async listStores({ zone = '', region = '' } = {}) {
        const z = zone.trim().toLowerCase()
        const r = region.trim().toLowerCase()
        const map = new Map()
        for (const row of rows()) {
          if (z && (row.ZONE || '').trim().toLowerCase() !== z) continue
          if (r && (row.REGION || '').trim().toLowerCase() !== r) continue
          const storeCode = (row.STORE_CODE || '').trim()
          if (storeCode && !map.has(storeCode)) {
            map.set(storeCode, { storeCode, storeName: (row.STORE_NAME || '').trim() })
          }
        }
        return { status: 'ok', stores: [...map.values()].sort((a, b) => a.storeCode.localeCompare(b.storeCode)) }
      },
      async listEmployees({ zone = '', region = '', storeCode = '', search = '', designation = '', employmentStatus = '', page = 1, limit = 25 } = {}) {
        let filtered = rows().map(projectEmployee)
        if (zone) filtered = filtered.filter((e) => (e.ZONE || '').toLowerCase() === zone.toLowerCase())
        if (region) filtered = filtered.filter((e) => (e.REGION || '').toLowerCase() === region.toLowerCase())
        if (storeCode) filtered = filtered.filter((e) => (e.STORE_CODE || '').toLowerCase() === storeCode.toLowerCase())
        if (designation) filtered = filtered.filter((e) => (e.DESIGNATION_NAME || '').toLowerCase() === designation.toLowerCase())
        if (employmentStatus) filtered = filtered.filter((e) => (e.EMPLOYMENT_STATUS || '').toLowerCase() === employmentStatus.toLowerCase())
        if (search) {
          const s = search.toLowerCase()
          filtered = filtered.filter((e) => e.EMP_CODE.toLowerCase().includes(s) || e.EMPLOYEE_NAME.toLowerCase().includes(s))
        }
        const total = filtered.length
        const p = Math.max(1, Number(page) || 1)
        const l = Math.max(1, Number(limit) || 25)
        const slice = filtered.slice((p - 1) * l, p * l).map((e) => ({ ...e, eligibility: evaluateEligibility(e.EMPLOYMENT_STATUS) }))
        return {
          status: 'ok',
          employees: slice,
          pagination: { page: p, limit: l, total, totalPages: Math.ceil(total / l) },
        }
      },
    },
  }
}

describe('Stage 1.7B.13 automatic access, reviewer routing, and scoped dashboards', () => {
  let server
  let baseUrl
  const directoryRef = { current: [] }

  async function api(path, { method = 'GET', body, cookies = {}, csrf = true } = {}) {
    const headers = { Origin: 'http://127.0.0.1:5173' }
    const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ')
    if (cookieHeader) headers.Cookie = cookieHeader
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (method !== 'GET' && csrf && cookies.vmart_dev_csrf) {
      headers['X-CSRF-Token'] = decodeURIComponent(cookies.vmart_dev_csrf)
    }
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
    const nextCookies = { ...cookies }
    for (const cookie of setCookies) {
      const [pair] = cookie.split(';')
      const eq = pair.indexOf('=')
      if (eq > 0) nextCookies[pair.slice(0, eq)] = pair.slice(eq + 1)
    }
    const text = await response.text()
    let parsed = {}
    try { parsed = text ? JSON.parse(text) : {} } catch { parsed = { raw: text } }
    return { response, body: parsed, cookies: nextCookies }
  }

  async function loginAs(username, password = 'correct-horse-battery-staple') {
    const res = await api('/api/auth/login', { method: 'POST', body: { username, password }, csrf: false })
    return res
  }

  async function seedUser({
    employeeKey,
    displayName = employeeKey,
    designation = 'Associate',
    homeStoreKey = null,
    regionKey = null,
    zoneKey = null,
    roleCode = null,
    scope = null,
    grantSource = 'designation-mapping',
    password = 'correct-horse-battery-staple',
  }) {
    const user = await AppUser.create({
      employeeKey,
      identityLinks: [{ issuer: 'urn:vmart:standalone-password', subject: employeeKey }],
      displayName,
      designation,
      homeStoreKey,
      regionKey,
      zoneKey,
      passwordHash: await hashPassword(password),
      status: 'active',
      authorizationVersion: 1,
    })
    if (roleCode) {
      await RoleAssignment.create({
        employeeKey,
        roleCode,
        scope: scope || { type: 'self', id: employeeKey },
        grantSource,
        status: 'active',
        grantedByEmployeeKey: 'TEST-SEED',
        reason: 'Test seed',
      })
    }
    return user
  }

  before(async () => {
    await mongoose.connect(testUri)
    const app = createApp({
      mockAuthEnabled: false,
      standaloneAuthEnabled: true,
      frontendOrigin: 'http://127.0.0.1:5173',
      clickHouseService: createFakeClickHouseService(directoryRef),
    })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve))
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
  })

  beforeEach(async () => {
    directoryRef.current = [
      { EMP_CODE: 'EMP-ASSOC-1', EMPLOYEE_NAME: 'Asha Associate', DESIGNATION_NAME: 'Associate', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-FM-1', EMPLOYEE_NAME: 'Farhan Floor Mgr', DESIGNATION_NAME: 'Floor Manager', EMPLOYMENT_STATUS: 'ON NOTICE PERIOD', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-SM-1', EMPLOYEE_NAME: 'Suman Store Mgr', DESIGNATION_NAME: 'Store Manager', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-ASM-2', EMPLOYEE_NAME: 'Arjun ASM', DESIGNATION_NAME: 'ASM', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-SM-SOUTH', EMPLOYEE_NAME: 'Sneha South SM', DESIGNATION_NAME: 'Store Manager', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-S1', STORE_NAME: 'Store South 1', REGION: 'REG-S1', ZONE: 'ZONE-SOUTH' },
      { EMP_CODE: 'EMP-ASSOC-SOUTH', EMPLOYEE_NAME: 'Vikram South Assoc', DESIGNATION_NAME: 'Associate', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-S1', STORE_NAME: 'Store South 1', REGION: 'REG-S1', ZONE: 'ZONE-SOUTH' },
      { EMP_CODE: 'EMP-RM-N1', EMPLOYEE_NAME: 'Rakesh Regional Mgr', DESIGNATION_NAME: 'Regional Manager', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-ZT-NORTH', EMPLOYEE_NAME: 'Zoya Zonal Trainer', DESIGNATION_NAME: 'Zonal Trainer', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N1', STORE_NAME: 'Store North 1', REGION: 'REG-N1', ZONE: 'ZONE-NORTH' },
      { EMP_CODE: 'EMP-ASSOC-NO-SM', EMPLOYEE_NAME: 'Neha No-Reviewer Assoc', DESIGNATION_NAME: 'Associate', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-N2', STORE_NAME: 'Store North 2', REGION: 'REG-N2', ZONE: 'ZONE-NORTH' },
    ]
    await Promise.all([
      AppUser.deleteMany({}),
      AuditLog.deleteMany({}),
      AuthSession.deleteMany({}),
      ConversionOjtAssignment.deleteMany({}),
      ConversionChecklistTemplate.deleteMany({}),
      ConversionOjtRuleTemplate.deleteMany({}),
      EmployeeNotification.deleteMany({}),
      LoginAttempt.deleteMany({}),
      RoleAssignment.deleteMany({}),
      RoleAssignmentEvent.deleteMany({}),
      RoleDefinition.deleteMany({}),
    ])
    await RoleDefinition.insertMany(mockRoleDefinitions)
    await initializeOjtConfiguration()
  })

  afterEach(async () => {
    await AuthSession.deleteMany({})
  })

  it('syncs role/scope from ClickHouse on login, auto-provisions initial OJT once, and blocks Zonal Trainer auto-grant', async () => {
    // Seed users with stale/empty scopes to verify ClickHouse sync derives authoritative scope and role
    await seedUser({ employeeKey: 'EMP-ASSOC-1', designation: 'Associate' })
    await seedUser({ employeeKey: 'EMP-FM-1', designation: 'Floor Manager' })
    await seedUser({ employeeKey: 'EMP-SM-1', designation: 'Store Manager / ASM' })
    await seedUser({ employeeKey: 'EMP-RM-N1', designation: 'Regional Manager' })
    await seedUser({ employeeKey: 'EMP-ZT-NORTH', designation: 'Zonal Trainer' })

    const assocLogin = await loginAs('EMP-ASSOC-1')
    assert.equal(assocLogin.response.status, 200)
    const assocMe = await api('/api/auth/me', { cookies: assocLogin.cookies })
    assert.equal(assocMe.body.homeStoreKey, 'ST-N1')
    assert.equal(assocMe.body.regionKey, 'REG-N1')
    assert.equal(assocMe.body.zoneKey, 'ZONE-NORTH')
    const assocAccess = await api('/api/auth/access', { cookies: assocLogin.cookies })
    assert.deepEqual(assocAccess.body.roles.map((r) => r.roleCode), ['associate'])
    // Initial 7-day OJT assignment created automatically on first login without duplicates on repeat login
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'EMP-ASSOC-1' }), 1)
    await loginAs('EMP-ASSOC-1')
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'EMP-ASSOC-1' }), 1)

    // Floor Manager on notice period is eligible, gets own Floor Manager OJT, never gets store review permission
    const fmLogin = await loginAs('EMP-FM-1')
    assert.equal(fmLogin.response.status, 200)
    const fmAccess = await api('/api/auth/access', { cookies: fmLogin.cookies })
    assert.deepEqual(fmAccess.body.roles.map((r) => r.roleCode), ['floor-manager'])
    assert.equal(fmAccess.body.roles[0].permissions.includes('conversion.review.store'), false)
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'EMP-FM-1', designation: 'floor_manager' }), 1)

    // Store Manager auto-scoped to ST-N1
    const smLogin = await loginAs('EMP-SM-1')
    assert.equal(smLogin.response.status, 200)
    const smAccess = await api('/api/auth/access', { cookies: smLogin.cookies })
    assert.equal(smAccess.body.roles[0].roleCode, 'store-manager')
    assert.deepEqual(smAccess.body.roles[0].scope, { type: 'store', id: 'ST-N1' })
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'EMP-SM-1' }), 0)

    // Regional Manager auto-scoped to REG-N1
    const rmLogin = await loginAs('EMP-RM-N1')
    assert.equal(rmLogin.response.status, 200)
    const rmAccess = await api('/api/auth/access', { cookies: rmLogin.cookies })
    assert.equal(rmAccess.body.roles[0].roleCode, 'regional-manager')
    assert.deepEqual(rmAccess.body.roles[0].scope, { type: 'region', id: 'REG-N1' })

    // Zonal Trainer NEVER auto-granted by designation without explicit Super Admin authorization
    const ztLogin = await loginAs('EMP-ZT-NORTH')
    assert.equal(ztLogin.response.status, 200)
    const ztAccess = await api('/api/auth/access', { cookies: ztLogin.cookies })
    assert.equal(ztAccess.response.status, 403)
    assert.equal(await RoleAssignment.countDocuments({ employeeKey: 'EMP-ZT-NORTH', status: 'active' }), 0)
  })

  it('supports multiple active Store Managers/ASMs per store, blocks cross-store review, and reconciles missing-reviewer exceptions', async () => {
    await seedUser({ employeeKey: 'EMP-ADMIN', displayName: 'Super Admin', designation: 'Super Admin', roleCode: 'super-admin', scope: { type: 'platform', id: 'VMART' }, grantSource: 'explicit-admin' })
    await seedUser({ employeeKey: 'EMP-ASSOC-1', designation: 'Associate' })
    await seedUser({ employeeKey: 'EMP-SM-1', designation: 'Store Manager / ASM' })
    await seedUser({ employeeKey: 'EMP-ASM-2', designation: 'Store Manager / ASM' })
    await seedUser({ employeeKey: 'EMP-SM-SOUTH', designation: 'Store Manager / ASM' })
    await seedUser({ employeeKey: 'EMP-ASSOC-NO-SM', designation: 'Associate' })

    const assoc = await loginAs('EMP-ASSOC-1')
    const sm1 = await loginAs('EMP-SM-1')
    const asm2 = await loginAs('EMP-ASM-2')
    const smSouth = await loginAs('EMP-SM-SOUTH')
    const assocNoSm = await loginAs('EMP-ASSOC-NO-SM')
    const admin = await loginAs('EMP-ADMIN')

    // Associate at ST-N1 submits checklist -> both SM-1 and ASM-2 receive it
    const assocChecklist = await api('/api/conversion/checklists/mine', { cookies: assoc.cookies })
    const assocItems = [
      ...assocChecklist.body.template.sections.flatMap((s) => s.items),
      ...assocChecklist.body.template.items,
    ]
    const submitAssoc = await api('/api/conversion/checklists/mine/submit', {
      method: 'POST',
      cookies: assoc.cookies,
      body: { responses: assocItems.map(({ itemKey }) => ({ itemKey, rating: 'Always' })) },
    })
    assert.equal(submitAssoc.response.status, 201)
    assert.equal(submitAssoc.body.reviewerConfigurationPending, false)

    const sm1Queue = await api('/api/conversion/checklists/reviews/mine', { cookies: sm1.cookies })
    const asm2Queue = await api('/api/conversion/checklists/reviews/mine', { cookies: asm2.cookies })
    const southQueue = await api('/api/conversion/checklists/reviews/mine', { cookies: smSouth.cookies })
    assert.equal(sm1Queue.body.items.length, 1)
    assert.equal(asm2Queue.body.items.length, 1)
    assert.equal(southQueue.body.items.length, 0)

    const assignmentId = sm1Queue.body.items[0].assignmentId
    // Cross-store review is blocked
    const crossReview = await api(`/api/conversion/checklists/reviews/${assignmentId}`, {
      method: 'POST',
      cookies: smSouth.cookies,
      body: { decision: 'approved', comment: 'Cross store attempt' },
    })
    assert.equal(crossReview.response.status, 404)

    // Second eligible Store Manager / ASM (ASM-2) can complete the review; SM-1 can no longer act on it
    const asmApprove = await api(`/api/conversion/checklists/reviews/${assignmentId}`, {
      method: 'POST',
      cookies: asm2.cookies,
      body: { decision: 'approved', comment: 'Verified at ST-N1' },
    })
    assert.equal(asmApprove.response.status, 200)
    assert.equal(asmApprove.body.reviewed, true)
    assert.equal(asmApprove.body.status, 'completed')

    const storeReport = await api('/api/conversion/checklists/reports/store', { cookies: sm1.cookies })
    assert.equal(storeReport.response.status, 200)
    assert.equal(storeReport.body.items[0].outcome, 'Pass')

    const sm1Retry = await api(`/api/conversion/checklists/reviews/${assignmentId}`, {
      method: 'POST',
      cookies: sm1.cookies,
      body: { decision: 'approved', comment: 'Duplicate approval attempt' },
    })
    assert.equal(sm1Retry.response.status, 404)

    // Store ST-N2 has no Store Manager yet -> submission is preserved with reviewerConfigurationPending: true
    const noSmChecklist = await api('/api/conversion/checklists/mine', { cookies: assocNoSm.cookies })
    const noSmItems = [
      ...noSmChecklist.body.template.sections.flatMap((s) => s.items),
      ...noSmChecklist.body.template.items,
    ]
    const submitNoSm = await api('/api/conversion/checklists/mine/submit', {
      method: 'POST',
      cookies: assocNoSm.cookies,
      body: { responses: noSmItems.map(({ itemKey }) => ({ itemKey, rating: 'Always' })) },
    })
    assert.equal(submitNoSm.response.status, 201)
    assert.equal(submitNoSm.body.reviewerConfigurationPending, true)

    // Admin sees the pending reviewer configuration exception
    const exceptionsRes = await api('/api/admin/reviewer-exceptions', { cookies: admin.cookies })
    assert.equal(exceptionsRes.response.status, 200)
    assert.equal(exceptionsRes.body.items.length, 1)
    assert.equal(exceptionsRes.body.items[0].employeeKey, 'EMP-ASSOC-NO-SM')
    assert.equal(exceptionsRes.body.items[0].storeKey, 'ST-N2')

    // Appoint a Store Manager in ClickHouse for ST-N2 and provision them via Admin API -> auto-reconciles exception!
    directoryRef.current.push({
      EMP_CODE: 'EMP-SM-N2',
      EMPLOYEE_NAME: 'Nikhil N2 SM',
      DESIGNATION_NAME: 'Store Manager',
      EMPLOYMENT_STATUS: 'ACTIVE',
      STORE_CODE: 'ST-N2',
      STORE_NAME: 'Store North 2',
      REGION: 'REG-N2',
      ZONE: 'ZONE-NORTH',
    })
    const createdSmN2 = await api('/api/admin/users', {
      method: 'POST',
      cookies: admin.cookies,
      body: {
        employeeKey: 'EMP-SM-N2',
        displayName: 'Nikhil N2 SM',
        designation: 'Store Manager',
        homeStoreKey: 'ST-N2',
        regionKey: 'REG-N2',
        zoneKey: 'ZONE-NORTH',
      },
    })
    assert.equal(createdSmN2.response.status, 201)
    assert.ok(createdSmN2.body.setupToken)

    // Pending exception is now resolved and routed to EMP-SM-N2
    const exceptionsAfter = await api('/api/admin/reviewer-exceptions', { cookies: admin.cookies })
    assert.equal(exceptionsAfter.body.items.length, 0)
    const pendingAssign = await ConversionOjtAssignment.findOne({ employeeKey: 'EMP-ASSOC-NO-SM' }).lean()
    assert.equal(pendingAssign.reviewerConfigurationPending, false)
    assert.deepEqual(pendingAssign.eligibleReviewerEmployeeKeys, ['EMP-SM-N2'])
  })

  it('enforces backend cascading Zone -> Region -> Store scopes and handles zone transfer & exit status safely', async () => {
    await seedUser({ employeeKey: 'EMP-ADMIN', displayName: 'Super Admin', designation: 'Super Admin', roleCode: 'super-admin', scope: { type: 'platform', id: 'VMART' }, grantSource: 'explicit-admin' })
    await seedUser({ employeeKey: 'EMP-ASSOC-1', designation: 'Associate' })
    await seedUser({ employeeKey: 'EMP-ASSOC-SOUTH', designation: 'Associate' })
    await seedUser({ employeeKey: 'EMP-RM-N1', designation: 'Regional Manager' })
    await seedUser({ employeeKey: 'EMP-ZT-NORTH', designation: 'Zonal Trainer', roleCode: 'zonal-trainer', scope: { type: 'zone', id: 'ZONE-NORTH' }, grantSource: 'explicit-admin' })

    await loginAs('EMP-ASSOC-1')
    await loginAs('EMP-ASSOC-SOUTH')
    const rm = await loginAs('EMP-RM-N1')
    const zt = await loginAs('EMP-ZT-NORTH')
    const admin = await loginAs('EMP-ADMIN')

    // Regional Manager: locked to REG-N1, blocked from ZONE-SOUTH or ST-S1
    const rmKpis = await api('/api/conversion/dashboard/kpis', { cookies: rm.cookies })
    assert.equal(rmKpis.response.status, 200)
    assert.equal(rmKpis.body.scopeLevel, 'region')
    assert.equal(rmKpis.body.totalAssigned, 1)
    assert.equal(rmKpis.body.recentAssignments[0].employeeKey, 'EMP-ASSOC-1')

    const rmOutOfScope = await api('/api/conversion/dashboard/kpis?store=ST-S1', { cookies: rm.cookies })
    assert.equal(rmOutOfScope.response.status, 403)

    // Zonal Trainer: locked to ZONE-NORTH, blocked from ZONE-SOUTH
    const ztKpis = await api('/api/conversion/dashboard/kpis', { cookies: zt.cookies })
    assert.equal(ztKpis.response.status, 200)
    assert.equal(ztKpis.body.scopeLevel, 'zone')
    assert.equal(ztKpis.body.totalAssigned, 1)

    const ztOutOfScope = await api('/api/conversion/dashboard/kpis?zone=ZONE-SOUTH', { cookies: zt.cookies })
    assert.equal(ztOutOfScope.response.status, 403)

    // Zonal Trainer zone transfer in ClickHouse NEVER silently expands Zonal Trainer's scope to ZONE-SOUTH
    directoryRef.current = directoryRef.current.map((row) => (
      row.EMP_CODE === 'EMP-ZT-NORTH'
        ? { ...row, ZONE: 'ZONE-SOUTH', REGION: 'REG-S1', STORE_CODE: 'ST-S1' }
        : row
    ))
    const ztAccessAfterMove = await api('/api/auth/access', { cookies: zt.cookies })
    assert.equal(ztAccessAfterMove.response.status, 200)
    assert.deepEqual(ztAccessAfterMove.body.roles.map((r) => r.scope), [{ type: 'zone', id: 'ZONE-NORTH' }])
    const ztSouthAfterMove = await api('/api/conversion/dashboard/kpis?zone=ZONE-SOUTH', { cookies: zt.cookies })
    assert.equal(ztSouthAfterMove.response.status, 403)

    // Super Admin sees all zones/regions/stores
    const adminKpis = await api('/api/conversion/dashboard/kpis', { cookies: admin.cookies })
    assert.equal(adminKpis.response.status, 200)
    assert.equal(adminKpis.body.scopeLevel, 'organisation')
    assert.equal(adminKpis.body.totalAssigned, 2)

    // When Associate is marked EXITED in ClickHouse, login is blocked with generic 401 and account/roles are deactivated while history stays intact
    directoryRef.current = directoryRef.current.map((row) => (
      row.EMP_CODE === 'EMP-ASSOC-1' ? { ...row, EMPLOYMENT_STATUS: 'EXITED' } : row
    ))
    const exitedLogin = await loginAs('EMP-ASSOC-1')
    assert.equal(exitedLogin.response.status, 401)
    const deactivatedUser = await AppUser.findOne({ employeeKey: 'EMP-ASSOC-1' }).lean()
    assert.equal(deactivatedUser.status, 'disabled')
    assert.equal(await RoleAssignment.countDocuments({ employeeKey: 'EMP-ASSOC-1', status: 'active' }), 0)
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'EMP-ASSOC-1' }), 1)
  })

  it('auto-provisions Associate, Floor Manager, and Store Manager on passwordless Employee Code login', async () => {
    // None of these employees have pre-created MongoDB accounts
    directoryRef.current.push(
      { EMP_CODE: 'AUTO-ASSOC-1', EMPLOYEE_NAME: 'Auto Assoc', DESIGNATION_NAME: 'Associate', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-AUTO', STORE_NAME: 'Auto Store', REGION: 'REG-AUTO', ZONE: 'ZONE-AUTO' },
      { EMP_CODE: 'AUTO-FM-1', EMPLOYEE_NAME: 'Auto FM', DESIGNATION_NAME: 'Floor Manager', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-AUTO', STORE_NAME: 'Auto Store', REGION: 'REG-AUTO', ZONE: 'ZONE-AUTO' },
      { EMP_CODE: 'AUTO-SM-1', EMPLOYEE_NAME: 'Auto SM', DESIGNATION_NAME: 'Store Manager', EMPLOYMENT_STATUS: 'ACTIVE', STORE_CODE: 'ST-AUTO', STORE_NAME: 'Auto Store', REGION: 'REG-AUTO', ZONE: 'ZONE-AUTO' },
    )

    const assocRes = await loginAs('AUTO-ASSOC-1', '')
    assert.equal(assocRes.response.status, 200)
    const assocAccess = await api('/api/auth/access', { cookies: assocRes.cookies })
    assert.deepEqual(assocAccess.body.roles.map((r) => r.roleCode), ['associate'])
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'AUTO-ASSOC-1', designation: 'associate' }), 1)

    const fmRes = await loginAs('AUTO-FM-1', '')
    assert.equal(fmRes.response.status, 200)
    const fmAccess = await api('/api/auth/access', { cookies: fmRes.cookies })
    assert.deepEqual(fmAccess.body.roles.map((r) => r.roleCode), ['floor-manager'])
    assert.equal(await ConversionOjtAssignment.countDocuments({ employeeKey: 'AUTO-FM-1', designation: 'floor_manager' }), 1)

    const smRes = await loginAs('AUTO-SM-1', '')
    assert.equal(smRes.response.status, 200)
    const smAccess = await api('/api/auth/access', { cookies: smRes.cookies })
    assert.deepEqual(smAccess.body.roles.map((r) => r.roleCode), ['store-manager'])
    assert.deepEqual(smAccess.body.roles[0].scope, { type: 'store', id: 'ST-AUTO' })

    // Zonal Trainer cannot use passwordless Employee Code login without explicit Super Admin assignment
    const ztRes = await loginAs('EMP-ZT-NORTH', '')
    assert.equal(ztRes.response.status, 401)

    // Super Admin assigns Zonal Trainer via leadership-assignments -> now they can sign in and see their zone dashboard
    await seedUser({ employeeKey: 'EMP-ADMIN', displayName: 'Super Admin', designation: 'Super Admin', roleCode: 'super-admin', scope: { type: 'platform', id: 'VMART' }, grantSource: 'explicit-admin' })
    const admin = await loginAs('EMP-ADMIN')
    const bulkRes = await api('/api/admin/leadership-assignments', {
      method: 'POST',
      cookies: admin.cookies,
      body: {
        roleCode: 'zonal-trainer',
        scopeId: 'ZONE-NORTH',
        employeeKeys: ['EMP-ZT-NORTH'],
        reason: 'Assigned via Leadership tab',
      },
    })
    assert.equal(bulkRes.response.status, 201)
    assert.equal(bulkRes.body.summary.assigned, 1)

    // Clear passwordHash on EMP-ZT-NORTH to simulate a fresh leadership-assigned user logging in with Employee Code
    await AppUser.updateOne({ employeeKey: 'EMP-ZT-NORTH' }, { $unset: { passwordHash: '' } })
    const ztAllowed = await loginAs('EMP-ZT-NORTH', '')
    assert.equal(ztAllowed.response.status, 200)
    const ztAccess = await api('/api/auth/access', { cookies: ztAllowed.cookies })
    assert.deepEqual(ztAccess.body.roles.map((r) => r.roleCode), ['zonal-trainer'])
  })
})
