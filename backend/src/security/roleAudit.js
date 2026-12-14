import { randomUUID } from 'node:crypto'
import AuditLog from '../models/AuditLog.js'
import RoleAssignmentEvent from '../models/RoleAssignmentEvent.js'

export function createRoleAuditEvent({
  actorEmployeeKey,
  subjectEmployeeKey = null,
  eventType,
  outcome = 'success',
  reasonCode,
  route,
  permissionKey,
  roleCode,
  scopeType,
  scopeId,
  occurredAt = new Date(),
}) {
  return {
    eventId: randomUUID(),
    actorEmployeeKey,
    subjectEmployeeKey,
    eventType,
    outcome,
    reasonCode,
    route,
    permissionKey,
    roleCode,
    scopeType,
    scopeId,
    occurredAt,
  }
}

export async function persistRoleAuditProjection(event) {
  try {
    await AuditLog.updateOne({ eventId: event.eventId }, { $setOnInsert: event }, { upsert: true })
    return true
  } catch {
    console.error('Role audit projection could not be stored; the canonical event remains in its source document.')
    return false
  }
}

export async function persistRoleHistoryProjection(event) {
  try {
    const { eventId, auditEvent, ...history } = event
    await RoleAssignmentEvent.updateOne(
      { eventId },
      { $setOnInsert: { ...history, eventId } },
      { upsert: true },
    )
    return true
  } catch {
    console.error('Role history projection could not be stored; the canonical event remains in its source document.')
    return false
  }
}
