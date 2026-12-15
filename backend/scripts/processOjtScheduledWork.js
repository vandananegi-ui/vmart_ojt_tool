process.env.DOTENV_CONFIG_QUIET = 'true'

const [{ config }, { connectDatabase, disconnectDatabase }, { default: mongoose }, { writeAudit }, { createEmployeeNotification, processDueAssignmentNotifications, processDueRefreshers }] = await Promise.all([
  import('../src/config/env.js'),
  import('../src/config/database.js'),
  import('mongoose'),
  import('../src/security/audit.js'),
  import('../src/services/ojtAssignmentService.js'),
])

let connected = false

try {
  const expectedDatabaseArgument = process.argv.find((argument) => argument.startsWith('--database-name='))
  const expectedDatabase = expectedDatabaseArgument?.slice('--database-name='.length)
  if (!process.argv.includes('--confirm-ojt-scheduled-processing') || !expectedDatabase) {
    throw new Error('Provide --confirm-ojt-scheduled-processing and --database-name=<exact-target-database>.')
  }

  await connectDatabase(config.mongodbUri)
  connected = true
  if (mongoose.connection.db.databaseName !== expectedDatabase) {
    throw new Error('The configured MongoDB database does not match --database-name.')
  }

  const now = new Date()
  const refreshers = await processDueRefreshers({ now })
  for (const assignment of refreshers.created) {
    await writeAudit({
      actorEmployeeKey: null,
      subjectEmployeeKey: assignment.employeeKey,
      eventType: 'ojt_assignment_created',
      outcome: 'success',
      reasonCode: 'scheduled_refresher_assignment_created',
      route: 'scheduled:ojt-processing',
    })
    await createEmployeeNotification({
      employeeKey: assignment.employeeKey,
      eventKey: `assignment:${assignment._id}:assigned`,
      type: 'refresher_assigned',
      title: 'Refresher Conversion OJT assigned',
      message: `Your ${assignment.checklistSnapshot.title} refresher is ready. The due date is available in your workspace.`,
      relatedAssignmentId: assignment._id,
    })
  }
  const reminders = await processDueAssignmentNotifications({ now })
  console.log(`Scheduled OJT processing completed. Refresher assignments created: ${refreshers.created.length}; refreshers skipped: ${refreshers.skipped.length}; due notifications evaluated: ${reminders.length}.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Scheduled OJT processing failed.')
  process.exitCode = 1
} finally {
  if (connected) {
    try {
      await disconnectDatabase()
    } catch {
      console.error('MongoDB disconnect failed after scheduled OJT processing.')
      process.exitCode = 1
    }
  }
}
