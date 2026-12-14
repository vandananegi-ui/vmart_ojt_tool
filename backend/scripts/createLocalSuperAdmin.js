import { StringDecoder } from 'node:string_decoder'
import { stdin, stdout } from 'node:process'
import readline from 'node:readline/promises'
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import AppUser from '../src/models/AppUser.js'
import AuditLog from '../src/models/AuditLog.js'
import AuthSession from '../src/models/AuthSession.js'
import BootstrapState from '../src/models/BootstrapState.js'
import RoleAssignment from '../src/models/RoleAssignment.js'
import RoleAssignmentEvent from '../src/models/RoleAssignmentEvent.js'
import RoleDefinition from '../src/models/RoleDefinition.js'
import { config } from '../src/config/env.js'
import { connectDatabase, disconnectDatabase } from '../src/config/database.js'
import { createRoleAuditEvent, persistRoleAuditProjection, persistRoleHistoryProjection } from '../src/security/roleAudit.js'
import { hashPassword, verifyPassword } from '../src/security/passwords.js'

export const LOCAL_TRANSITION_OPT_IN = '--confirm-local-super-admin-transition'
export const LOCAL_TRANSITION_KEY = 'local-super-admin-transition'

const INITIAL_BOOTSTRAP_KEY = 'initial-super-admin'
const LOCAL_DATABASE_NAME = 'vmart_digital_ojt'
const TEST_DATABASE_NAME = 'vmart_digital_ojt_auth_test'
const DEVELOPMENT_MOCK_ISSUER = 'urn:vmart:development-mock'
const STANDALONE_PASSWORD_ISSUER = 'urn:vmart:standalone-password'
const DEVELOPMENT_MOCK_SUBJECT_PREFIX = 'development-super-admin:'
const DEVELOPMENT_BOOTSTRAP_ACTOR = 'SYSTEM:development-bootstrap'
const LOCAL_TRANSITION_ACTOR = 'SYSTEM:local-super-admin-transition'
const PLATFORM_SCOPE = { type: 'platform', id: 'vmart-platform' }
const TRANSITION_REASON = 'Local standalone Super Admin account; not a verified V-Mart employee.'

export class LocalSuperAdminTransitionError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LocalSuperAdminTransitionError'
  }
}

function transitionError(message) {
  return new LocalSuperAdminTransitionError(message)
}

function parseMongoTarget(mongodbUri) {
  if (typeof mongodbUri !== 'string') throw transitionError('MongoDB configuration is unavailable.')
  const uriMatch = mongodbUri.match(/^mongodb:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?.*)?$/i)
  if (!uriMatch) throw transitionError('Only a standard MongoDB URI for a single local host is accepted.')

  const authority = uriMatch[1]
  const hostList = authority.slice(authority.lastIndexOf('@') + 1)
  if (hostList.includes(',')) throw transitionError('Multi-host MongoDB configurations are not allowed for this local-only operation.')

  let parsed
  let databaseName
  try {
    parsed = new URL(mongodbUri)
    databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''))
  } catch {
    throw transitionError('MongoDB configuration could not be safely validated.')
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!new Set(['localhost', '127.0.0.1', '::1']).has(hostname)) {
    throw transitionError('The configured MongoDB host is not an approved local host.')
  }
  if (databaseName === TEST_DATABASE_NAME) {
    throw transitionError('The isolated authentication test database cannot be used for this operation.')
  }
  if (databaseName !== LOCAL_DATABASE_NAME) {
    throw transitionError('This operation is restricted to the configured local application database.')
  }
  return { databaseName, hostname }
}

export function validateLocalTransitionConfiguration({
  nodeEnv,
  mongodbUri,
  standaloneAuthEnabled,
  optIn,
}) {
  if (!optIn) throw transitionError(`Explicit opt-in is required: pass ${LOCAL_TRANSITION_OPT_IN}.`)
  if (nodeEnv !== 'development') throw transitionError('This local account transition is allowed only in development mode.')
  if (!standaloneAuthEnabled) throw transitionError('Enable standalone authentication locally before creating this account.')
  return parseMongoTarget(mongodbUri)
}

export function normalizeLocalUsername(value) {
  if (typeof value !== 'string') throw transitionError('Username must contain 1 to 120 letters, digits, dots, underscores or hyphens.')
  const username = value.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9._-]{0,119}$/.test(username)) {
    throw transitionError('Username must contain 1 to 120 letters, digits, dots, underscores or hyphens.')
  }
  return username
}

function validateDisplayName(value) {
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 120) {
    throw transitionError('Display name must contain between 1 and 120 characters.')
  }
  return value.trim()
}

function isExpectedDevelopmentMockAssignment(assignment, user) {
  return assignment.grantSource === 'development-mock'
    && assignment.scope?.type === 'platform'
    && assignment.scope?.id === 'development-platform'
    && assignment.grantedByEmployeeKey === DEVELOPMENT_BOOTSTRAP_ACTOR
    && user?.status === 'active'
    && user.identityLinks?.some((link) => (
      link.issuer === DEVELOPMENT_MOCK_ISSUER
      && link.subject.startsWith(DEVELOPMENT_MOCK_SUBJECT_PREFIX)
    ))
}

function isExpectedTransitionAssignment(assignment, username) {
  return assignment.employeeKey === username
    && assignment.grantSource === 'initial-bootstrap'
    && assignment.scope?.type === PLATFORM_SCOPE.type
    && assignment.scope?.id === PLATFORM_SCOPE.id
    && assignment.status === 'active'
}

function hasCanonicalTransitionGrant(assignment, username) {
  return assignment.history?.some((event) => (
    event.action === 'granted'
    && event.actorEmployeeKey === LOCAL_TRANSITION_ACTOR
    && event.auditEvent?.eventType === 'role_granted'
    && event.auditEvent?.reasonCode === 'local_super_admin_transition'
    && event.auditEvent?.subjectEmployeeKey === username
    && event.auditEvent?.scopeType === PLATFORM_SCOPE.type
    && event.auditEvent?.scopeId === PLATFORM_SCOPE.id
  )) ?? false
}

async function validateSuperAdminAssignments(username, markerExists) {
  const assignments = await RoleAssignment.find({ roleCode: 'super-admin', status: 'active' })
    .select('employeeKey grantSource scope status grantedByEmployeeKey history')
    .lean()
  const transitionAssignments = assignments.filter((assignment) => assignment.employeeKey === username)
  const developmentAssignments = assignments.filter((assignment) => assignment.employeeKey !== username)

  if (transitionAssignments.some((assignment) => (
    !isExpectedTransitionAssignment(assignment, username)
    || !hasCanonicalTransitionGrant(assignment, username)
  ))) {
    throw transitionError('An unexpected Super Admin assignment exists for the requested account.')
  }
  if (transitionAssignments.length > 1 || (transitionAssignments.length > 0 && !markerExists)) {
    throw transitionError('A conflicting Super Admin assignment exists; no changes were made.')
  }

  if (developmentAssignments.length !== 1) {
    throw transitionError('The database does not contain exactly one recognized development-mock Super Admin.')
  }
  const mockAssignment = developmentAssignments[0]
  const mockUser = await AppUser.findOne({ employeeKey: mockAssignment.employeeKey })
    .select('employeeKey identityLinks status')
    .lean()
  if (!isExpectedDevelopmentMockAssignment(mockAssignment, mockUser)) {
    throw transitionError('An unknown or non-mock Super Admin assignment exists; no changes were made.')
  }
}

async function claimTransition(username) {
  try {
    return {
      marker: await BootstrapState.create({
        key: LOCAL_TRANSITION_KEY,
        employeeKey: username,
        status: 'in_progress',
      }),
      resumed: false,
    }
  } catch (error) {
    if (error?.code !== 11000) throw error
    const marker = await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY })
    if (!marker || marker.employeeKey !== username || marker.status !== 'in_progress') {
      throw transitionError('A completed or conflicting local transition marker exists.')
    }
    return { marker, resumed: true }
  }
}

async function loadOrCreateTransitionUser({ username, displayName, passwordHash, password }) {
  let user = await AppUser.findOne({ employeeKey: username }).select('+passwordHash')
  if (!user) {
    try {
      user = await AppUser.create({
        employeeKey: username,
        identityLinks: [{ issuer: STANDALONE_PASSWORD_ISSUER, subject: username }],
        displayName,
        designation: 'Local Super Admin',
        passwordHash,
        status: 'active',
      })
    } catch (error) {
      if (error?.code !== 11000) throw error
      user = await AppUser.findOne({ employeeKey: username }).select('+passwordHash')
    }
  }

  const expectedIdentity = user?.identityLinks?.some((link) => (
    link.issuer === STANDALONE_PASSWORD_ISSUER && link.subject === username
  ))
  if (!user || user.status !== 'active' || !expectedIdentity
    || user.displayName !== displayName || user.designation !== 'Local Super Admin'
    || !user.passwordHash || !await verifyPassword(password, user.passwordHash)) {
    throw transitionError('The in-progress account does not match this username, display name and password. No existing account was overwritten.')
  }
  return user
}

async function loadOrCreateTransitionAssignment(username) {
  const existingAssignments = await RoleAssignment.find({ employeeKey: username, roleCode: 'super-admin' })
    .select('employeeKey roleCode scope grantSource status history')
    .lean()
  if (existingAssignments.length > 1
    || existingAssignments.some((assignment) => (
      !isExpectedTransitionAssignment(assignment, username)
      || !hasCanonicalTransitionGrant(assignment, username)
    ))) {
    throw transitionError('A conflicting role assignment exists for the requested account.')
  }
  if (existingAssignments.length === 1) return existingAssignments[0]

  const occurredAt = new Date()
  const auditEvent = createRoleAuditEvent({
    actorEmployeeKey: LOCAL_TRANSITION_ACTOR,
    subjectEmployeeKey: username,
    eventType: 'role_granted',
    reasonCode: 'local_super_admin_transition',
    roleCode: 'super-admin',
    scopeType: PLATFORM_SCOPE.type,
    scopeId: PLATFORM_SCOPE.id,
    occurredAt,
  })
  const historyEvent = {
    eventId: auditEvent.eventId,
    action: 'granted',
    newScope: PLATFORM_SCOPE,
    actorEmployeeKey: LOCAL_TRANSITION_ACTOR,
    reason: TRANSITION_REASON,
    occurredAt,
    auditEvent,
  }

  try {
    return await RoleAssignment.create({
      employeeKey: username,
      roleCode: 'super-admin',
      scope: PLATFORM_SCOPE,
      grantSource: 'initial-bootstrap',
      status: 'active',
      grantedByEmployeeKey: LOCAL_TRANSITION_ACTOR,
      reason: TRANSITION_REASON,
      assignedAt: occurredAt,
      history: [historyEvent],
    })
  } catch (error) {
    if (error?.code !== 11000) throw error
    const assignment = await RoleAssignment.findOne({
      employeeKey: username,
      roleCode: 'super-admin',
      'scope.type': PLATFORM_SCOPE.type,
      'scope.id': PLATFORM_SCOPE.id,
      status: 'active',
    }).lean()
    if (!assignment || !hasCanonicalTransitionGrant(assignment, username)) throw error
    return assignment
  }
}

export async function performLocalSuperAdminTransition({
  username: rawUsername,
  displayName: rawDisplayName,
  password,
}) {
  const username = normalizeLocalUsername(rawUsername)
  const displayName = validateDisplayName(rawDisplayName)
  if (typeof password !== 'string' || password.length < 12 || password.length > 1024) {
    throw transitionError('Password must be between 12 and 1024 characters.')
  }

  let stage = 'checking bootstrap records'
  let markerClaimed = false
  try {
    const [initialBootstrap, existingMarker] = await Promise.all([
      BootstrapState.findOne({ key: INITIAL_BOOTSTRAP_KEY }).lean(),
      BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY }),
    ])
    if (initialBootstrap) throw transitionError('An existing initial bootstrap marker conflicts with this local transition.')
    if (existingMarker?.status === 'completed') throw transitionError('This local Super Admin transition has already completed.')
    if (existingMarker && existingMarker.employeeKey !== username) {
      throw transitionError('An interrupted transition must be resumed with the same username.')
    }
    if (existingMarker && existingMarker.status !== 'in_progress') {
      throw transitionError('A conflicting local transition marker exists.')
    }

    stage = 'validating the existing Super Admin'
    await validateSuperAdminAssignments(username, Boolean(existingMarker))

    stage = 'checking the requested account'
    const [existingUser, existingAssignments, roleDefinition] = await Promise.all([
      AppUser.findOne({ employeeKey: username }).select('employeeKey').lean(),
      RoleAssignment.find({ employeeKey: username }).select('employeeKey roleCode').lean(),
      RoleDefinition.findOne({ code: 'super-admin', active: true }).select('permissions').lean(),
    ])
    if (!existingMarker && existingUser) throw transitionError('An account already uses that username; it will not be overwritten.')
    if (!existingMarker && existingAssignments.length) throw transitionError('Role records already use that username; no changes were made.')
    if (existingAssignments.some(({ roleCode }) => roleCode !== 'super-admin')) {
      throw transitionError('Unexpected role records exist for the requested account.')
    }
    if (!roleDefinition?.permissions.includes('platform.role_assignment.manage')) {
      throw transitionError('The active Super Admin role definition is unavailable.')
    }

    const passwordHash = await hashPassword(password)

    stage = 'claiming the one-time transition'
    let marker
    let resumed
    if (existingMarker) {
      marker = existingMarker
      resumed = true
      markerClaimed = true
    } else {
      markerClaimed = true
      const claim = await claimTransition(username)
      marker = claim.marker
      resumed = claim.resumed
    }
    if (marker.employeeKey !== username || marker.status !== 'in_progress') {
      throw transitionError('The local transition marker is conflicting or already complete.')
    }

    stage = 'rechecking Super Admin assignments'
    await validateSuperAdminAssignments(username, true)

    stage = 'creating or verifying the local account'
    await loadOrCreateTransitionUser({ username, displayName, passwordHash, password })

    stage = 'creating or verifying the Super Admin assignment'
    const assignment = await loadOrCreateTransitionAssignment(username)

    stage = 'writing searchable history projections'
    const canonicalHistory = assignment.history?.find((event) => (
      event.action === 'granted' && event.actorEmployeeKey === LOCAL_TRANSITION_ACTOR
    ))
    if (!canonicalHistory?.auditEvent) {
      throw transitionError('The canonical role history is missing; the transition was not marked complete.')
    }
    const historyRecord = typeof canonicalHistory.toObject === 'function'
      ? canonicalHistory.toObject()
      : canonicalHistory
    const [auditPersisted, historyProjectionPersisted] = await Promise.all([
      persistRoleAuditProjection(canonicalHistory.auditEvent),
      persistRoleHistoryProjection({
        ...historyRecord,
        assignmentId: assignment._id,
        employeeKey: username,
        roleCode: 'super-admin',
      }),
    ])

    stage = 'completing the one-time transition marker'
    const completedMarker = await BootstrapState.findOneAndUpdate(
      { key: LOCAL_TRANSITION_KEY, employeeKey: username, status: 'in_progress' },
      { $set: { status: 'completed', completedAt: new Date() } },
      { returnDocument: 'after', runValidators: true },
    )
    if (!completedMarker) {
      const currentMarker = await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY }).lean()
      if (currentMarker?.employeeKey !== username || currentMarker.status !== 'completed') {
        throw transitionError('The completion marker could not be confirmed; retry with the same account details.')
      }
    }

    return { resumed, auditPersisted, historyProjectionPersisted }
  } catch (error) {
    if (markerClaimed) {
      try {
        const currentMarker = await BootstrapState.findOne({ key: LOCAL_TRANSITION_KEY }).select('status').lean()
        if (currentMarker?.status === 'completed') {
          throw transitionError('The transition marker is complete. Do not rerun the command; verify the new account by signing in.')
        }
      } catch (markerError) {
        if (markerError instanceof LocalSuperAdminTransitionError) throw markerError
      }
    }
    if (error instanceof LocalSuperAdminTransitionError) {
      if (markerClaimed) {
        throw transitionError(`${error.message} The transition marker remains in progress; do not delete it. Retry only with the same username, display name and password, or ask for help if the retry is refused. The existing mock account, assignments, sessions and history were not modified.`)
      }
      throw error
    }
    const recovery = markerClaimed
      ? 'The transition marker may be in progress. Do not delete it; retry only with the same username, display name and password after the database is available.'
      : 'No transition marker was confirmed.'
    throw transitionError(`The transition stopped during ${stage}. ${recovery} The existing mock account, assignments, sessions and history were not modified.`)
  }
}

async function promptText(question) {
  const interfaceInstance = readline.createInterface({ input: stdin, output: stdout })
  try {
    return await interfaceInstance.question(question)
  } finally {
    interfaceInstance.close()
  }
}

export function promptHiddenSecret(prompt, { input = stdin, output = stdout } = {}) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    throw transitionError('Run this command in an interactive terminal that supports hidden password entry.')
  }

  return new Promise((resolveSecret, rejectSecret) => {
    const decoder = new StringDecoder('utf8')
    const originalRawMode = input.isRaw === true
    let secret = ''
    let finished = false
    output.write(prompt)

    const finish = (error) => {
      if (finished) return
      finished = true
      input.off('data', onData)
      input.setRawMode(originalRawMode)
      input.pause()
      output.write('\n')
      if (error) rejectSecret(error)
      else resolveSecret(secret)
    }

    const onData = (chunk) => {
      for (const character of decoder.write(chunk)) {
        if (character === '\u0003' || character === '\u0004') {
          finish(transitionError('Hidden password entry was cancelled.'))
          return
        }
        if (character === '\r' || character === '\n') {
          finish()
          return
        }
        if (character === '\u0008' || character === '\u007f') {
          const characters = Array.from(secret)
          characters.pop()
          secret = characters.join('')
          continue
        }
        if (character >= ' ' && character !== '\u007f') secret += character
      }
    }

    input.setRawMode(true)
    input.resume()
    input.on('data', onData)
  })
}

async function verifyConnectedMongoTarget(expectedDatabaseName) {
  if (mongoose.connection.name !== expectedDatabaseName) {
    throw transitionError('The connected MongoDB database did not match the approved local database.')
  }
  const hello = await mongoose.connection.db.admin().command({ hello: 1 })
  if (hello.setName || hello.msg === 'isdbgrid') {
    throw transitionError('This operation requires standalone MongoDB, not a replica set or sharded cluster.')
  }
}

async function runOperatorCommand() {
  const args = process.argv.slice(2)
  if (args.length !== 1 || args[0] !== LOCAL_TRANSITION_OPT_IN) {
    throw transitionError(`Explicit opt-in is required. Run with ${LOCAL_TRANSITION_OPT_IN}.`)
  }
  const target = validateLocalTransitionConfiguration({
    nodeEnv: config.nodeEnv,
    mongodbUri: config.mongodbUri,
    standaloneAuthEnabled: config.standaloneAuth.enabled,
    optIn: true,
  })

  const username = normalizeLocalUsername(await promptText('Choose a local administrator username: '))
  const displayName = validateDisplayName(await promptText('Choose a display name: '))
  let password
  let confirmation
  try {
    password = await promptHiddenSecret('Enter a password (hidden): ')
    confirmation = await promptHiddenSecret('Re-enter the password (hidden): ')
    if (password !== confirmation) throw transitionError('The passwords did not match. No database changes were made.')
    if (password.length < 12 || password.length > 1024) {
      throw transitionError('Password must be between 12 and 1024 characters. No database changes were made.')
    }

    await connectDatabase(config.mongodbUri)
    await verifyConnectedMongoTarget(target.databaseName)
    await Promise.all([
      AppUser.init(),
      AuditLog.init(),
      AuthSession.init(),
      BootstrapState.init(),
      RoleAssignment.init(),
      RoleAssignmentEvent.init(),
      RoleDefinition.init(),
    ])
    const result = await performLocalSuperAdminTransition({ username, displayName, password })

    console.log(result.resumed
      ? 'Local Super Admin transition completed by safely resuming its in-progress state.'
      : 'Local Super Admin account and separate role assignment were created.')
    console.log('The existing development-mock account, role assignment, sessions and history were left unchanged.')
    if (!result.auditPersisted || !result.historyProjectionPersisted) {
      console.error('Canonical audit/history is stored with the role assignment, but one or more searchable projections could not be confirmed.')
    }
    console.log('Account creation is not a V-Mart employee identity verification. Verify standalone login before changing mock-auth settings.')
  } finally {
    password = ''
    confirmation = ''
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null
if (invokedPath === import.meta.url) {
  try {
    await runOperatorCommand()
  } catch (error) {
    const message = error instanceof LocalSuperAdminTransitionError
      ? error.message
      : 'The local Super Admin transition could not be completed. Sensitive configuration and credentials were not displayed.'
    console.error(message)
    process.exitCode = 1
  } finally {
    if (mongoose.connection.readyState !== 0) await disconnectDatabase()
  }
}
