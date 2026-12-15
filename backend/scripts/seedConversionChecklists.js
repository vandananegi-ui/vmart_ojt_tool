process.env.DOTENV_CONFIG_QUIET = 'true'

const [{ config }, { connectDatabase, disconnectDatabase }, { default: ConversionChecklistTemplate }, { default: ConversionOjtRuleTemplate }, { initializeOjtConfiguration }] = await Promise.all([
  import('../src/config/env.js'),
  import('../src/config/database.js'),
  import('../src/models/ConversionChecklistTemplate.js'),
  import('../src/models/ConversionOjtRuleTemplate.js'),
  import('../src/services/ojtAssignmentService.js'),
])

let connected = false

try {
  const expectedDatabaseArgument = process.argv.find((argument) => argument.startsWith('--database-name='))
  const expectedDatabase = expectedDatabaseArgument?.slice('--database-name='.length)
  if (!process.argv.includes('--confirm-ojt-config-initialization') || !expectedDatabase) {
    throw new Error('Provide --confirm-ojt-config-initialization and --database-name=<exact-target-database>.')
  }
  let databaseHost
  let databaseName
  try {
    const databaseUrl = new URL(config.mongodbUri)
    databaseHost = databaseUrl.hostname
    databaseName = databaseUrl.pathname.replace(/^\//, '')
  } catch {
    throw new Error('MongoDB configuration is invalid.')
  }
  if (config.nodeEnv !== 'development'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(databaseHost)
    || !databaseName
    || /(?:^|[_-])test(?:$|[_-])/i.test(databaseName)) {
    throw new Error('OJT configuration initialization is restricted to a non-test local development MongoDB database.')
  }
  if (databaseName !== expectedDatabase) {
    throw new Error('The configured MongoDB database does not match --database-name.')
  }

  await connectDatabase(config.mongodbUri)
  connected = true
  await ConversionChecklistTemplate.createIndexes()
  await ConversionOjtRuleTemplate.createIndexes()
  const result = await initializeOjtConfiguration()
  for (const [label, entries] of Object.entries(result.checklists)) {
    console.log(`Checklist ${label}: ${entries.length}${entries.length ? ` (${entries.join(', ')})` : ''}`)
  }
  for (const [label, entries] of Object.entries(result.rules)) {
    console.log(`Rule ${label}: ${entries.length}${entries.length ? ` (${entries.map((entry) => typeof entry === 'string' ? entry : `${entry.ruleCode}: ${entry.reason}`).join('; ')})` : ''}`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'OJT configuration initialization failed.')
  process.exitCode = 1
} finally {
  if (connected) {
    try {
      await disconnectDatabase()
    } catch {
      console.error('MongoDB disconnect failed after OJT configuration initialization.')
      process.exitCode = 1
    }
  }
}
