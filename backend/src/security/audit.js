import AuditLog from '../models/AuditLog.js'

export async function writeAudit({
  actorEmployeeKey = null,
  subjectEmployeeKey = null,
  eventType,
  outcome,
  reasonCode,
  route,
  permissionKey,
  roleCode,
  scopeType,
  scopeId,
}, { session } = {}) {
  try {
    const event = {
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
    }
    if (session) {
      const [created] = await AuditLog.create([event], { session })
      return created
    }
    return await AuditLog.create(event)
  } catch {
    console.error('Audit event could not be stored.')
    throw new Error('Audit storage unavailable.')
  }
}
