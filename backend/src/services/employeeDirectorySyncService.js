import AppUser from '../models/AppUser.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import RoleAssignment from '../models/RoleAssignment.js'
import RoleDefinition from '../models/RoleDefinition.js'
import { mockRoleDefinitions } from '../dev/roleCatalog.js'
import { writeAudit } from '../security/audit.js'
import { createRoleAuditEvent, persistRoleAuditProjection, persistRoleHistoryProjection } from '../security/roleAudit.js'
import { invalidateEmployeeSessions } from '../security/sessionInvalidation.js'
import { reconcilePendingReviewerExceptionsForStore } from './conversionReviewService.js'
import {
  createEmployeeNotification,
  createOjtAssignment,
  OjtConfigurationError,
  supportedDesignation,
} from './ojtAssignmentService.js'

export const AUTO_PROVISIONED_ROLE_CODES = new Set([
  'associate',
  'floor-manager',
  'store-manager',
  'regional-manager',
])

export function mapDirectoryDesignation(designationName, designationAbbreviation = '') {
  const candidates = [designationName, designationAbbreviation]
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim().replace(/\s+/gu, ' ').toLowerCase())

  for (const normalized of candidates) {
    if (['associate', 'store associate', 'sales associate', 'customer associate', 'retail associate'].includes(normalized)) {
      return {
        roleCode: 'associate',
        designation: 'Associate',
        ojtDesignation: 'associate',
        scopeType: 'self',
        autoProvisionable: true,
        requiresExplicitAdminGrant: false,
      }
    }
    if (['floor manager', 'fm'].includes(normalized)) {
      return {
        roleCode: 'floor-manager',
        designation: 'Floor Manager',
        ojtDesignation: 'floor_manager',
        scopeType: 'self',
        autoProvisionable: true,
        requiresExplicitAdminGrant: false,
      }
    }
    if (['store manager', 'store manager / asm', 'store manager/asm', 'asm', 'assistant store manager', 'sm'].includes(normalized)) {
      return {
        roleCode: 'store-manager',
        designation: 'Store Manager / ASM',
        ojtDesignation: null,
        scopeType: 'store',
        autoProvisionable: true,
        requiresExplicitAdminGrant: false,
      }
    }
    if (['regional manager', 'rm'].includes(normalized)) {
      return {
        roleCode: 'regional-manager',
        designation: 'Regional Manager',
        ojtDesignation: null,
        scopeType: 'region',
        autoProvisionable: true,
        requiresExplicitAdminGrant: false,
      }
    }
    if (['zonal trainer', 'zonal manager'].includes(normalized)) {
      return {
        roleCode: 'zonal-trainer',
        designation: 'Zonal Trainer',
        ojtDesignation: null,
        scopeType: 'zone',
        autoProvisionable: false,
        requiresExplicitAdminGrant: true,
      }
    }
    if (['ld admin', 'l&d admin'].includes(normalized)) {
      return {
        roleCode: 'ld-admin',
        designation: 'L&D Admin',
        ojtDesignation: null,
        scopeType: 'organisation',
        autoProvisionable: false,
        requiresExplicitAdminGrant: true,
      }
    }
  }
  return null
}

export async function ensureRoleDefinition(roleCode) {
  const def = mockRoleDefinitions.find((role) => role.code === roleCode)
  if (def) {
    await RoleDefinition.updateOne({ code: roleCode }, { $setOnInsert: def }, { upsert: true })
  }
  return RoleDefinition.findOne({ code: roleCode, active: true }).lean()
}

export async function ensureInitialOjtAssignmentForEmployee({
  employeeKey,
  actorEmployeeKey = 'SYSTEM:auth-ojt-provisioner',
  now = new Date(),
} = {}) {
  if (!employeeKey) return { created: false, reason: 'missing_employee_key' }
  const employee = await AppUser.findOne({ employeeKey, status: 'active' })
    .select('employeeKey designation status')
    .lean()
  if (!employee) return { created: false, reason: 'employee_unavailable' }

  const ojtDesignation = supportedDesignation(employee.designation)
  if (!ojtDesignation) return { created: false, reason: 'not_ojt_designation' }

  const existing = await ConversionOjtAssignment.findOne({ employeeKey }).select('_id').lean()
  if (existing) return { created: false, reason: 'assignment_exists', assignmentId: existing._id }

  try {
    const assignment = await createOjtAssignment({
      employeeKey: employee.employeeKey,
      actorEmployeeKey,
      assignmentType: 'initial',
      now,
    })
    try {
      await writeAudit({
        actorEmployeeKey,
        subjectEmployeeKey: employee.employeeKey,
        eventType: 'ojt_auto_assigned',
        outcome: 'success',
        reasonCode: 'first_login_initial_ojt',
        metadata: {
          designation: assignment.designation,
          assignmentId: assignment._id.toString(),
          dueAt: assignment.dueAt,
        },
      })
    } catch {
      // Initial assignment creation stands even if secondary audit logging fails.
    }
    try {
      await createEmployeeNotification({
        employeeKey: employee.employeeKey,
        eventKey: `assignment:${assignment._id}:assigned`,
        type: 'ojt_assigned',
        title: 'Conversion OJT assigned',
        message: 'Your Conversion OJT checklist is ready. Complete it before the 7-day due date.',
        relatedAssignmentId: assignment._id,
      })
    } catch {
      // Non-blocking notification failure.
    }
    return { created: true, assignment }
  } catch (error) {
    if (error instanceof OjtConfigurationError) {
      return { created: false, reason: error.code }
    }
    throw error
  }
}

async function revokeAssignment({
  assignment,
  actorEmployeeKey,
  reason,
  reasonCode,
  route,
  now,
}) {
  const auditEvent = createRoleAuditEvent({
    actorEmployeeKey,
    subjectEmployeeKey: assignment.employeeKey,
    eventType: 'role_revoked',
    reasonCode,
    route,
    roleCode: assignment.roleCode,
    scopeType: assignment.scope?.type,
    scopeId: assignment.scope?.id,
    occurredAt: now,
  })
  const historyEvent = {
    eventId: auditEvent.eventId,
    action: 'revoked',
    previousScope: assignment.scope,
    actorEmployeeKey,
    reason,
    occurredAt: now,
    auditEvent,
  }
  const updated = await RoleAssignment.findOneAndUpdate(
    { _id: assignment._id, status: 'active' },
    { $set: { status: 'revoked', revokedAt: now }, $push: { history: historyEvent } },
    { returnDocument: 'after', runValidators: true },
  )
  if (!updated) return false
  await Promise.all([
    persistRoleAuditProjection(auditEvent),
    persistRoleHistoryProjection({
      ...historyEvent,
      assignmentId: updated._id,
      employeeKey: updated.employeeKey,
      roleCode: updated.roleCode,
    }),
  ])
  return true
}

export async function syncEmployeeFromClickHouse(employeeKeyInput, {
  clickHouseService,
  actorEmployeeKey = null,
  route = null,
  allowProvision = false,
  standaloneIssuer = 'urn:vmart:standalone-password',
  now = new Date(),
} = {}) {
  const employeeKey = typeof employeeKeyInput === 'string' ? employeeKeyInput.trim().toUpperCase() : ''
  if (!employeeKey) return { status: 'invalid_employee_code', eligible: false, synced: false }
  if (!clickHouseService?.employeeLookup) {
    return { status: 'skipped', reason: 'clickhouse_not_configured', synced: false }
  }

  const lookup = await clickHouseService.employeeLookup.lookupByEmployeeCode(employeeKey)
  if (lookup.status === 'not_configured') {
    return { status: 'skipped', reason: 'clickhouse_not_configured', synced: false }
  }
  if (lookup.status !== 'found' && lookup.status !== 'not_found') {
    return { status: lookup.status, eligible: null, synced: false }
  }

  const existingUser = await AppUser.findOne({ employeeKey }).lean()
  if (lookup.status === 'not_found') {
    return {
      status: 'not_found',
      eligible: Boolean(existingUser && existingUser.status === 'active'),
      synced: false,
      user: existingUser,
    }
  }

  const emp = lookup.employee
  const storeKey = (emp.STORE_CODE || '').trim() || (emp.STORE_NAME || '').trim() || null
  const storeName = (emp.STORE_NAME || '').trim() || null
  const regionKey = (emp.REGION || '').trim() || null
  const zoneKey = (emp.ZONE || '').trim() || null
  const employmentStatus = (emp.EMPLOYMENT_STATUS || '').trim() || null
  const displayName = (emp.EMPLOYEE_NAME || '').trim() || existingUser?.displayName || employeeKey
  const mapping = mapDirectoryDesignation(emp.DESIGNATION_NAME, emp.DESIGNATION_ABBREVIATION)
  const targetDesignation = mapping?.designation || (emp.DESIGNATION_NAME || '').trim() || existingUser?.designation || ''
  const systemActor = actorEmployeeKey || 'SYSTEM:clickhouse-sync'

  // Ineligible status in ClickHouse (EXITED / INACTIVE / unknown)
  if (!lookup.eligibility?.eligible) {
    if (existingUser) {
      const hasSuperAdmin = await RoleAssignment.exists({
        employeeKey,
        roleCode: 'super-admin',
        status: 'active',
        revokedAt: null,
      })
      if (!hasSuperAdmin) {
        const affectedStores = new Set()
        if (existingUser.status === 'active') {
          await AppUser.updateOne(
            { _id: existingUser._id },
            {
              $set: {
                status: 'disabled',
                displayName,
                designation: targetDesignation,
                homeStoreKey: storeKey,
                homeStoreName: storeName,
                regionKey,
                zoneKey,
                employmentStatus,
                directorySyncedAt: now,
              },
              $inc: { authorizationVersion: 1 },
              $unset: { setupTokenHash: '', setupTokenExpiresAt: '' },
            },
          )
        } else {
          await AppUser.updateOne(
            { _id: existingUser._id },
            {
              $set: {
                homeStoreKey: storeKey,
                homeStoreName: storeName,
                regionKey,
                zoneKey,
                employmentStatus,
                directorySyncedAt: now,
              },
            },
          )
        }

        const activeGrants = await RoleAssignment.find({
          employeeKey,
          status: 'active',
          revokedAt: null,
          roleCode: { $ne: 'super-admin' },
        }).lean()
        for (const grant of activeGrants) {
          const revoked = await revokeAssignment({
            assignment: grant,
            actorEmployeeKey: systemActor,
            reason: `Employment status changed to ${employmentStatus || 'ineligible'} in ClickHouse directory.`,
            reasonCode: 'clickhouse_ineligible_status',
            route,
            now,
          })
          if (revoked && grant.roleCode === 'store-manager' && grant.scope?.type === 'store' && grant.scope?.id) {
            affectedStores.add(grant.scope.id)
          }
        }

        await invalidateEmployeeSessions(employeeKey, {
          actorEmployeeKey: systemActor,
          reasonCode: 'clickhouse_ineligible_status',
        })

        for (const affectedStore of affectedStores) {
          await reconcilePendingReviewerExceptionsForStore(affectedStore)
        }

        try {
          await writeAudit({
            actorEmployeeKey: systemActor,
            subjectEmployeeKey: employeeKey,
            eventType: 'employee_account_deactivated',
            outcome: 'success',
            reasonCode: `clickhouse_${lookup.eligibility?.reasonCode || 'ineligible'}`,
            route,
            metadata: { employmentStatus, storeKey, regionKey, zoneKey },
          })
        } catch {
          // Deactivation stands even if audit fails.
        }
      }
    }
    return {
      status: 'ineligible',
      eligible: false,
      synced: Boolean(existingUser),
      reasonCode: lookup.eligibility?.reasonCode || 'ineligible',
      employee: emp,
    }
  }

  // Eligible status (ACTIVE or ON NOTICE PERIOD)
  let user = existingUser
  if (!user) {
    if (!allowProvision) {
      return {
        status: 'found_no_account',
        eligible: true,
        synced: false,
        employee: emp,
        mapping,
      }
    }
    user = (await AppUser.create({
      employeeKey,
      identityLinks: [{ issuer: standaloneIssuer, subject: employeeKey }],
      displayName,
      designation: targetDesignation,
      homeStoreKey: storeKey,
      homeStoreName: storeName,
      regionKey,
      zoneKey,
      employmentStatus,
      directorySyncedAt: now,
      status: 'active',
      authorizationVersion: 1,
    })).toObject()
  } else {
    const profileChanged = user.displayName !== displayName
      || user.designation !== targetDesignation
      || user.homeStoreKey !== storeKey
      || user.homeStoreName !== storeName
      || user.regionKey !== regionKey
      || user.zoneKey !== zoneKey
      || user.employmentStatus !== employmentStatus

    const previousZone = user.zoneKey
    user = await AppUser.findOneAndUpdate(
      { _id: user._id },
      {
        $set: {
          displayName,
          designation: targetDesignation,
          homeStoreKey: storeKey,
          homeStoreName: storeName,
          regionKey,
          zoneKey,
          employmentStatus,
          directorySyncedAt: now,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean()

    if (profileChanged) {
      try {
        await writeAudit({
          actorEmployeeKey: systemActor,
          subjectEmployeeKey: employeeKey,
          eventType: 'employee_directory_synced',
          outcome: 'success',
          reasonCode: previousZone && zoneKey && previousZone !== zoneKey
            ? 'directory_profile_and_zone_updated'
            : 'directory_profile_updated',
          route,
          metadata: {
            previousDesignation: existingUser.designation,
            nextDesignation: targetDesignation,
            previousStoreKey: existingUser.homeStoreKey,
            nextStoreKey: storeKey,
            previousRegionKey: existingUser.regionKey,
            nextRegionKey: regionKey,
            previousZoneKey: previousZone,
            nextZoneKey: zoneKey,
            employmentStatus,
          },
        })
      } catch {
        // Sync continues cleanly.
      }
    }
  }

  // If account was deactivated by an admin, never auto-reconcile active roles onto a disabled account.
  if (user.status !== 'active') {
    return {
      status: 'account_disabled',
      eligible: false,
      synced: true,
      user,
      employee: emp,
      mapping,
    }
  }

  let desiredGrant = null
  if (mapping?.autoProvisionable) {
    if (mapping.roleCode === 'associate' || mapping.roleCode === 'floor-manager') {
      desiredGrant = { roleCode: mapping.roleCode, scope: { type: 'self', id: employeeKey } }
    } else if (mapping.roleCode === 'store-manager' && storeKey) {
      desiredGrant = { roleCode: 'store-manager', scope: { type: 'store', id: storeKey } }
    } else if (mapping.roleCode === 'regional-manager' && regionKey) {
      desiredGrant = { roleCode: 'regional-manager', scope: { type: 'region', id: regionKey } }
    }
  }

  const activeAssignments = await RoleAssignment.find({
    employeeKey,
    status: 'active',
    revokedAt: null,
  }).lean()

  const affectedStores = new Set()
  let rolesChanged = false

  for (const assignment of activeAssignments) {
    if (assignment.grantSource !== 'designation-mapping') continue
    const matchesDesired = Boolean(desiredGrant)
      && assignment.roleCode === desiredGrant.roleCode
      && assignment.scope?.type === desiredGrant.scope.type
      && assignment.scope?.id === desiredGrant.scope.id

    if (!matchesDesired) {
      const revoked = await revokeAssignment({
        assignment,
        actorEmployeeKey: systemActor,
        reason: 'Role or scope updated in ClickHouse employee_master directory.',
        reasonCode: 'clickhouse_role_reconciled',
        route,
        now,
      })
      if (revoked) {
        rolesChanged = true
        if (assignment.roleCode === 'store-manager' && assignment.scope?.type === 'store' && assignment.scope?.id) {
          affectedStores.add(assignment.scope.id)
        }
      }
    }
  }

  if (desiredGrant) {
    const alreadyActive = activeAssignments.some((assignment) => (
      assignment.roleCode === desiredGrant.roleCode
      && assignment.scope?.type === desiredGrant.scope.type
      && assignment.scope?.id === desiredGrant.scope.id
      && (assignment.grantSource === 'designation-mapping' || assignment.grantSource === 'explicit-admin')
    ))
    if (!alreadyActive) {
      const roleDef = await ensureRoleDefinition(desiredGrant.roleCode)
      if (roleDef) {
        const auditEvent = createRoleAuditEvent({
          actorEmployeeKey: systemActor,
          subjectEmployeeKey: employeeKey,
          eventType: 'role_granted',
          reasonCode: 'clickhouse_designation_access',
          route,
          roleCode: desiredGrant.roleCode,
          scopeType: desiredGrant.scope.type,
          scopeId: desiredGrant.scope.id,
          occurredAt: now,
        })
        const historyEvent = {
          eventId: auditEvent.eventId,
          action: 'granted',
          newScope: desiredGrant.scope,
          actorEmployeeKey: systemActor,
          reason: `Auto-provisioned ${desiredGrant.roleCode} access from ClickHouse employee_master.`,
          occurredAt: now,
          auditEvent,
        }
        try {
          const created = await RoleAssignment.create({
            employeeKey,
            roleCode: desiredGrant.roleCode,
            scope: desiredGrant.scope,
            grantSource: 'designation-mapping',
            status: 'active',
            grantedByEmployeeKey: systemActor,
            reason: historyEvent.reason,
            assignedAt: now,
            history: [historyEvent],
          })
          await Promise.all([
            persistRoleAuditProjection(auditEvent),
            persistRoleHistoryProjection({
              ...historyEvent,
              assignmentId: created._id,
              employeeKey,
              roleCode: created.roleCode,
            }),
          ])
          rolesChanged = true
          if (desiredGrant.roleCode === 'store-manager') {
            affectedStores.add(desiredGrant.scope.id)
          }
        } catch (error) {
          if (error?.code !== 11000) throw error
        }
      }
    } else if (desiredGrant.roleCode === 'store-manager') {
      const hasPendingAtStore = await ConversionOjtAssignment.exists({
        status: 'submitted',
        reviewerConfigurationPending: true,
        reviewStoreKey: desiredGrant.scope.id,
      })
      if (hasPendingAtStore) affectedStores.add(desiredGrant.scope.id)
    }
  }

  if (rolesChanged) {
    try {
      await writeAudit({
        actorEmployeeKey: systemActor,
        subjectEmployeeKey: employeeKey,
        eventType: 'employee_role_reconciled',
        outcome: 'success',
        reasonCode: 'clickhouse_role_sync',
        route,
        roleCode: desiredGrant?.roleCode ?? null,
        scopeType: desiredGrant?.scope?.type ?? null,
        scopeId: desiredGrant?.scope?.id ?? null,
      })
    } catch {
      // Non-blocking.
    }
  }

  for (const affectedStore of affectedStores) {
    await reconcilePendingReviewerExceptionsForStore(affectedStore)
  }

  return {
    status: 'synced',
    eligible: true,
    synced: true,
    user,
    employee: emp,
    mapping,
    desiredGrant,
    rolesChanged,
  }
}
