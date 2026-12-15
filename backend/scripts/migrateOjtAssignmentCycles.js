import mongoose from 'mongoose'

process.env.DOTENV_CONFIG_QUIET = 'true'
mongoose.set('autoIndex', false)

const [
  { config },
  { connectDatabase, disconnectDatabase },
  { default: ConversionOjtAssignment },
  {
    AssignmentCycleMigrationError,
    migrateAssignmentCycles,
    validateAssignmentCycleMigrationTarget,
    verifyConnectedMigrationDatabase,
  },
] = await Promise.all([
  import('../src/config/env.js'),
  import('../src/config/database.js'),
  import('../src/models/ConversionOjtAssignment.js'),
  import('../src/services/assignmentCycleMigration.js'),
])

let connected = false

try {
  const expectedDatabaseArguments = process.argv.filter((argument) => argument.startsWith('--database-name='))
  const confirmed = process.argv.includes('--confirm-cycle-index-migration')
  const expectedDatabase = expectedDatabaseArguments.length === 1
    ? expectedDatabaseArguments[0].slice('--database-name='.length)
    : null
  validateAssignmentCycleMigrationTarget({
    nodeEnv: config.nodeEnv,
    mongodbUri: config.mongodbUri,
    expectedDatabase,
    confirmed,
  })

  await connectDatabase(config.mongodbUri)
  connected = true
  verifyConnectedMigrationDatabase(mongoose.connection.db.databaseName)

  const result = await migrateAssignmentCycles(ConversionOjtAssignment.collection)
  console.log(`Assignment cycle migration verified. Assignments: ${result.assignmentCount}; legacy cycle IDs assigned: ${result.backfilled}; index: ${result.cycleIndexName}.`)
} catch (error) {
  if (error instanceof AssignmentCycleMigrationError) {
    console.error(error.message)
  } else {
    console.error('Assignment cycle migration failed; the legacy index was not intentionally removed after an unverified migration.')
  }
  process.exitCode = 1
} finally {
  if (connected) {
    try {
      await disconnectDatabase()
    } catch {
      console.error('MongoDB disconnect failed after assignment cycle migration.')
      process.exitCode = 1
    }
  }
}
