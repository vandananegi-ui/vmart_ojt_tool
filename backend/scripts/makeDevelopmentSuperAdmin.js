process.env.DOTENV_CONFIG_QUIET = 'true'

const [{ config }, { connectDatabase, disconnectDatabase }, { provisionDevelopmentSuperAdmin }] = await Promise.all([
  import('../src/config/env.js'),
  import('../src/config/database.js'),
  import('../src/dev/mockProvisioning.js'),
])

const args = process.argv.slice(2)
const separator = args.indexOf('--')
const email = separator >= 0 ? args[separator + 1] : undefined

if (args[0] !== '--makeadmin' || separator !== 1 || !email || args.length !== 3) {
  console.error('Usage: npm run make:dev-super-admin -- --makeadmin -- <email>')
  process.exitCode = 2
} else if (config.nodeEnv !== 'development' || !config.mockAuthEnabled) {
  console.error('Development Super Admin provisioning is available only when local development mock authentication is enabled.')
  process.exitCode = 1
} else {
  let connected = false
  try {
    await connectDatabase(config.mongodbUri)
    connected = true
    await provisionDevelopmentSuperAdmin({
      email,
      nodeEnv: config.nodeEnv,
      mockAuthEnabled: config.mockAuthEnabled,
      mongodbUri: config.mongodbUri,
    })
    console.log('Local development Super Admin provisioned. Use the same email in the DEVELOPMENT LOGIN screen.')
  } catch {
    console.error('Development Super Admin provisioning failed. Check local development MongoDB availability and identity status.')
    process.exitCode = 1
  } finally {
    if (connected) {
      try {
        await disconnectDatabase()
      } catch {
        console.error('MongoDB disconnect failed after local development provisioning.')
        process.exitCode = 1
      }
    }
  }
}
