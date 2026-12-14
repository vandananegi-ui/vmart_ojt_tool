import AuthSession from '../models/AuthSession.js'
import { writeAudit } from './audit.js'

export async function invalidateEmployeeSessions(employeeKey, { actorEmployeeKey = null, reasonCode = 'authorization_changed', session } = {}) {
  const now = new Date()
  const result = await AuthSession.updateMany(
    { employeeKey, revokedAt: null },
    { $set: { revokedAt: now } },
    session ? { session } : {},
  )
  if (result.modifiedCount > 0) {
    await writeAudit({
      actorEmployeeKey,
      subjectEmployeeKey: employeeKey,
      eventType: 'session_invalidated',
      outcome: 'success',
      reasonCode,
    }, { session })
  }
  return result.modifiedCount
}
