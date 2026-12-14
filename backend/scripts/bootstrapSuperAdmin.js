import mongoose from 'mongoose'
import AppUser from '../src/models/AppUser.js'
import BootstrapState from '../src/models/BootstrapState.js'
import RoleAssignment from '../src/models/RoleAssignment.js'
import RoleDefinition from '../src/models/RoleDefinition.js'
import { config } from '../src/config/env.js'
import { connectDatabase, disconnectDatabase } from '../src/config/database.js'
import { mockRoleDefinitions } from '../src/dev/roleCatalog.js'
import { hashPassword, verifyPassword } from '../src/security/passwords.js'
import { createRoleAuditEvent, persistRoleAuditProjection, persistRoleHistoryProjection } from '../src/security/roleAudit.js'

const BOOTSTRAP_KEY = 'initial-super-admin'
const BOOTSTRAP_ISSUER = 'urn:vmart:standalone-password'
const PLATFORM_SCOPE = { type: 'platform', id: 'vmart-platform' }

const employeeKey = process.env.INITIAL_SUPER_ADMIN_USERNAME?.trim().toUpperCase()
const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD
const displayName = process.env.INITIAL_SUPER_ADMIN_DISPLAY_NAME?.trim()
delete process.env.INITIAL_SUPER_ADMIN_USERNAME
delete process.env.INITIAL_SUPER_ADMIN_PASSWORD
delete process.env.INITIAL_SUPER_ADMIN_DISPLAY_NAME

async function bootstrap() {
  if (!config.standaloneAuth.enabled) {
    throw new Error('Enable STANDALONE_AUTH_ENABLED before provisioning the initial account.')
  }
  if (!employeeKey || employeeKey.length > 120 || !password || password.length < 12 || password.length > 1024
    || !displayName || displayName.length > 120) {
    throw new Error('Supply a username, a password of at least 12 characters, and a display name through the documented environment variables.')
  }

  await connectDatabase(config.mongodbUri)
  await Promise.all([BootstrapState.init(), AppUser.init(), RoleAssignment.init(), RoleDefinition.init()])

  let state = await BootstrapState.findOne({ key: BOOTSTRAP_KEY })
  if (state?.status === 'completed') throw new Error('Initial Super Admin provisioning has already completed.')
  if (state && state.employeeKey !== employeeKey) throw new Error('An interrupted bootstrap must be resumed with the same username.')

  if (!state) {
    if (await RoleAssignment.exists({ roleCode: 'super-admin', status: 'active' })) {
      throw new Error('A Super Admin already exists; the bootstrap command is one-time only.')
    }
    try {
      state = await BootstrapState.create({ key: BOOTSTRAP_KEY, employeeKey, status: 'in_progress' })
    } catch (error) {
      if (error?.code !== 11000) throw error
      state = await BootstrapState.findOne({ key: BOOTSTRAP_KEY })
      if (!state || state.employeeKey !== employeeKey || state.status !== 'in_progress') {
        throw new Error('Initial Super Admin bootstrap is already claimed.')
      }
    }
  }

  let user = await AppUser.findOne({ employeeKey }).select('+passwordHash')
  if (user) {
    if (!user.passwordHash || !await verifyPassword(password, user.passwordHash)) {
      throw new Error('The account exists but does not match the incomplete bootstrap credentials.')
    }
  } else {
    user = await AppUser.create({
      employeeKey,
      displayName,
      designation: 'Super Admin',
      identityLinks: [{ issuer: BOOTSTRAP_ISSUER, subject: employeeKey }],
      passwordHash: await hashPassword(password),
      status: 'active',
    })
  }
  if (user.status !== 'active') throw new Error('The initial account is not active.')

  const definition = mockRoleDefinitions.find((role) => role.code === 'super-admin')
  await RoleDefinition.updateOne({ code: definition.code }, { $setOnInsert: definition }, { upsert: true })
  const activeDefinition = await RoleDefinition.findOne({ code: definition.code, active: true })
  if (!activeDefinition?.permissions.includes('platform.role_assignment.manage')) {
    throw new Error('The Super Admin permission definition is unavailable.')
  }

  let assignment = await RoleAssignment.findOne({
    employeeKey,
    roleCode: 'super-admin',
    'scope.type': PLATFORM_SCOPE.type,
    'scope.id': PLATFORM_SCOPE.id,
    status: 'active',
  })
  const occurredAt = new Date()
  const auditEvent = createRoleAuditEvent({
    actorEmployeeKey: 'SYSTEM:initial-bootstrap',
    subjectEmployeeKey: employeeKey,
    eventType: 'role_granted',
    reasonCode: 'initial_super_admin_bootstrap',
    roleCode: 'super-admin',
    scopeType: PLATFORM_SCOPE.type,
    scopeId: PLATFORM_SCOPE.id,
    occurredAt,
  })
  const historyEvent = {
    eventId: auditEvent.eventId,
    action: 'granted',
    newScope: PLATFORM_SCOPE,
    actorEmployeeKey: 'SYSTEM:initial-bootstrap',
    reason: 'One-time initial standalone Super Admin provisioning.',
    occurredAt,
    auditEvent,
  }
  if (!assignment) {
    assignment = await RoleAssignment.create({
      employeeKey,
      roleCode: 'super-admin',
      scope: PLATFORM_SCOPE,
      grantSource: 'initial-bootstrap',
      status: 'active',
      grantedByEmployeeKey: 'SYSTEM:initial-bootstrap',
      reason: 'One-time initial standalone Super Admin provisioning.',
      assignedAt: occurredAt,
      history: [historyEvent],
    })
  } else if (!assignment.history.some((event) => event.action === 'granted' && event.actorEmployeeKey === 'SYSTEM:initial-bootstrap')) {
    assignment = await RoleAssignment.findOneAndUpdate(
      { _id: assignment._id, status: 'active' },
      { $push: { history: historyEvent } },
      { returnDocument: 'after', runValidators: true },
    )
  }
  if (!assignment) throw new Error('The initial Super Admin grant could not be completed.')
  const canonicalHistory = assignment.history.find((event) => event.action === 'granted' && event.actorEmployeeKey === 'SYSTEM:initial-bootstrap')
  await Promise.all([
    persistRoleAuditProjection(canonicalHistory.auditEvent),
    persistRoleHistoryProjection({
      ...canonicalHistory.toObject(),
      assignmentId: assignment._id,
      employeeKey,
      roleCode: 'super-admin',
    }),
  ])

  state.status = 'completed'
  state.completedAt = new Date()
  await state.save()
  console.log('Initial Super Admin account provisioned. Remove bootstrap values from the deployment environment.')
}

try {
  await bootstrap()
} catch {
  console.error('Super Admin bootstrap failed. Check the documented configuration and database state; credential values were not logged.')
  process.exitCode = 1
} finally {
  if (mongoose.connection.readyState !== 0) await disconnectDatabase()
}
