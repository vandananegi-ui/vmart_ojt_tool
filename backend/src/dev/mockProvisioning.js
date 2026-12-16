import { createHash } from 'node:crypto'
import AppUser from '../models/AppUser.js'
import AuditLog from '../models/AuditLog.js'
import RoleAssignment from '../models/RoleAssignment.js'
import RoleAssignmentEvent from '../models/RoleAssignmentEvent.js'
import RoleDefinition from '../models/RoleDefinition.js'
import { writeAudit } from '../security/audit.js'
import { invalidateEmployeeSessions } from '../security/sessionInvalidation.js'
import { getMockIdentityFixture, mockRoleDefinitions } from './roleCatalog.js'

const mockIssuer = 'urn:vmart:development-mock'
const developmentSuperAdminIdentityPrefix = 'development-super-admin:'

function normalizedEmail(value) {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

function isLoopbackMongoUri(uri) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(uri).hostname)
  } catch {
    return false
  }
}

export async function provisionDevelopmentSuperAdmin({ email: rawEmail, nodeEnv, mockAuthEnabled, mongodbUri }) {
  const email = normalizedEmail(rawEmail)
  if (nodeEnv !== 'development' || !mockAuthEnabled || !isLoopbackMongoUri(mongodbUri)) {
    throw new Error('Development Super Admin provisioning is restricted to explicitly enabled local development.')
  }
  if (!email) throw new Error('A valid email address is required.')

  const identityKey = `${developmentSuperAdminIdentityPrefix}${email}`
  const employeeKey = `DEV-SUPER-ADMIN-${createHash('sha256').update(email).digest('hex').slice(0, 12).toUpperCase()}`
  const superAdminRole = mockRoleDefinitions.find((role) => role.code === 'super-admin')
  await RoleDefinition.updateOne({ code: superAdminRole.code }, { $setOnInsert: superAdminRole }, { upsert: true })
  const roleDefinition = await RoleDefinition.findOne({ code: 'super-admin', active: true })
  if (!roleDefinition?.permissions.includes('platform.role_assignment.manage')) {
    throw new Error('Development Super Admin role is unavailable.')
  }

  const user = await AppUser.findOneAndUpdate(
    { employeeKey },
    { $setOnInsert: {
      employeeKey,
      identityLinks: [{ issuer: mockIssuer, subject: identityKey }],
      status: 'active',
      authorizationVersion: 1,
    } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
  if (user.status !== 'active' || !user.identityLinks.some((link) => link.issuer === mockIssuer && link.subject === identityKey)) {
    throw new Error('Development Super Admin account is unavailable.')
  }

  const scope = { type: 'platform', id: 'development-platform' }
  let assignment = await RoleAssignment.findOne({
    employeeKey, roleCode: 'super-admin', 'scope.type': scope.type, 'scope.id': scope.id, status: 'active',
  })
  if (!assignment) {
    assignment = await RoleAssignment.create({
      employeeKey,
      roleCode: 'super-admin',
      scope,
      grantSource: 'development-mock',
      status: 'active',
      grantedByEmployeeKey: 'SYSTEM:development-bootstrap',
      reason: 'Local development test identity; not a production account.',
    })
  }

  const hasEvent = await RoleAssignmentEvent.exists({ assignmentId: assignment._id, action: 'granted' })
  if (!hasEvent) {
    await RoleAssignmentEvent.create({
      assignmentId: assignment._id,
      employeeKey,
      roleCode: 'super-admin',
      action: 'granted',
      newScope: scope,
      actorEmployeeKey: 'SYSTEM:development-bootstrap',
      reason: 'Local development test identity; not a production account.',
    })
  }
  const hasAudit = await AuditLog.exists({
    eventType: 'role_granted', subjectEmployeeKey: employeeKey, reasonCode: 'development_super_admin_bootstrap',
  })
  if (!hasAudit) {
    await writeAudit({
      actorEmployeeKey: 'SYSTEM:development-bootstrap',
      subjectEmployeeKey: employeeKey,
      eventType: 'role_granted',
      outcome: 'success',
      reasonCode: 'development_super_admin_bootstrap',
      roleCode: 'super-admin',
      scopeType: scope.type,
      scopeId: scope.id,
    })
  }

  return { identityKey, employeeKey }
}

export async function getDevelopmentSuperAdminFixture(employeeKey) {
  const user = await AppUser.findOne({ employeeKey, status: 'active' })
  if (!user) return null
  const identityLink = user.identityLinks.find((link) => link.issuer === mockIssuer
    && link.subject.startsWith(developmentSuperAdminIdentityPrefix))
  if (!identityLink) return null
  const email = normalizedEmail(identityLink.subject.slice(developmentSuperAdminIdentityPrefix.length))
  if (!email || identityLink.subject !== `${developmentSuperAdminIdentityPrefix}${email}`) return null
  const scope = { type: 'platform', id: 'development-platform' }
  const assignment = await RoleAssignment.findOne({
    employeeKey: user.employeeKey,
    roleCode: 'super-admin',
    'scope.type': scope.type,
    'scope.id': scope.id,
    grantSource: 'development-mock',
    status: 'active',
  })
  if (!assignment) return null
  return {
    user,
    fixture: {
      employeeKey: user.employeeKey,
      displayName: 'Development Super Admin',
      designation: 'Super Admin',
      roleCode: 'super-admin',
      scope,
    },
    roleDefinition: await RoleDefinition.findOne({ code: 'super-admin', active: true }),
  }
}

async function provisionSeededDevelopmentSuperAdmin(identityKey) {
  if (typeof identityKey !== 'string' || !identityKey.startsWith(developmentSuperAdminIdentityPrefix)) return null
  const email = normalizedEmail(identityKey.slice(developmentSuperAdminIdentityPrefix.length))
  if (!email || identityKey !== `${developmentSuperAdminIdentityPrefix}${email}`) return null
  const user = await AppUser.findOne({
    status: 'active',
    identityLinks: { $elemMatch: { issuer: mockIssuer, subject: identityKey } },
  })
  if (!user) return null
  return getDevelopmentSuperAdminFixture(user.employeeKey)
}

export async function provisionMockIdentity(identityKey) {
  const fixture = getMockIdentityFixture(identityKey)
  if (!fixture) return provisionSeededDevelopmentSuperAdmin(identityKey)

  for (const role of mockRoleDefinitions) {
    await RoleDefinition.updateOne({ code: role.code }, { $setOnInsert: role }, { upsert: true })
    // Apply additive catalog revisions without overwriting later Super Admin
    // changes to the L&D training permission set (which advance its version).
    await RoleDefinition.updateOne(
      { code: role.code, version: { $lt: role.version } },
      { $set: role },
    )
  }

  const user = await AppUser.findOneAndUpdate(
    { employeeKey: fixture.employeeKey },
    {
      $setOnInsert: {
        employeeKey: fixture.employeeKey,
        identityLinks: [{ issuer: mockIssuer, subject: identityKey }],
        status: 'active',
        authorizationVersion: 1,
      },
      ...(fixture.homeStoreKey ? { $set: { homeStoreKey: fixture.homeStoreKey } } : {}),
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )

  if (user.status !== 'active') return null

  const roleDefinition = await RoleDefinition.findOne({ code: fixture.roleCode, active: true })
  if (!roleDefinition) throw new Error('Mock role definition unavailable.')

  const scopes = [fixture.scope]
  if (fixture.roleCode === 'floor-manager' && fixture.homeStoreKey) {
    scopes.push({ type: 'store', id: fixture.homeStoreKey })
  }
  let addedAssignment = false
  for (const scope of scopes) {
    const existing = await RoleAssignment.findOne({
      employeeKey: fixture.employeeKey,
      roleCode: fixture.roleCode,
      'scope.type': scope.type,
      'scope.id': scope.id,
      status: 'active',
    })
    if (existing) continue

    const assignment = await RoleAssignment.create({
      employeeKey: fixture.employeeKey,
      roleCode: fixture.roleCode,
      scope,
      grantSource: 'development-mock',
      status: 'active',
      grantedByEmployeeKey: 'SYSTEM:development-mock',
      reason: 'Predefined synthetic identity fixture; development only.',
    })
    await RoleAssignmentEvent.create({
      assignmentId: assignment._id,
      employeeKey: fixture.employeeKey,
      roleCode: fixture.roleCode,
      action: 'granted',
      newScope: scope,
      actorEmployeeKey: 'SYSTEM:development-mock',
      reason: 'Predefined synthetic identity fixture; development only.',
    })
    await writeAudit({
      actorEmployeeKey: 'SYSTEM:development-mock',
      subjectEmployeeKey: fixture.employeeKey,
      eventType: 'role_granted',
      outcome: 'success',
      reasonCode: 'development_mock_fixture',
      roleCode: fixture.roleCode,
      scopeType: scope.type,
      scopeId: scope.id,
    })
    addedAssignment = true
  }

  if (addedAssignment) {
    user.authorizationVersion += 1
    await user.save()
    await invalidateEmployeeSessions(fixture.employeeKey, { reasonCode: 'development_role_granted' })
  }

  return { user, fixture, roleDefinition }
}

export { mockIssuer }
