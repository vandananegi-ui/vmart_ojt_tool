import { once } from 'node:events'
import { createApp } from './app.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'
import { config } from './config/env.js'
import { createClickHouseService } from './services/clickHouseService.js'

let server
let shuttingDown = false
const clickHouseService = createClickHouseService(config.clickhouse)
const app = createApp({
  nodeEnv: config.nodeEnv,
  mockAuthEnabled: config.mockAuthEnabled,
  standaloneAuthEnabled: config.standaloneAuth.enabled,
  frontendOrigin: config.standaloneAuth.frontendOrigin,
  sessionIdleMs: config.sessionIdleMinutes * 60 * 1000,
  sessionAbsoluteMs: config.sessionAbsoluteHours * 60 * 60 * 1000,
  clickHouseService,
})

async function startServer() {
  try {
    await connectDatabase(config.mongodbUri)
  } catch {
    console.error('MongoDB connection failed. The API was not started; check the local database and MONGODB_URI configuration.')
    process.exitCode = 1
    return
  }

  server = app.listen(config.port, config.host, () => {
    console.log(`V-Mart OJT API listening on http://${config.host}:${config.port}`)
  })
}

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Received ${signal}; shutting down gracefully.`)

  try {
    if (server?.listening) {
      server.close()
      await once(server, 'close')
    }
    try {
      await clickHouseService.close()
    } catch {
      console.error('ClickHouse client shutdown encountered an error.')
    }
    await disconnectDatabase()
    process.exitCode = 0
  } catch {
    console.error('Graceful shutdown encountered an error.')
    process.exitCode = 1
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await startServer()
