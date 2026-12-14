import { createClickHouseService } from '../src/services/clickHouseService.js'

let service
let result = { querySucceeded: false, rowsReturned: 0 }
let closeSucceeded = true

try {
  process.env.DOTENV_CONFIG_QUIET = 'true'
  const { config } = await import('../src/config/env.js')
  service = createClickHouseService(config.clickhouse)
  result = await service.diagnoseEmployeeSource()
} catch {
  // Keep configuration, connection, and query details out of diagnostic output.
} finally {
  if (service) {
    try {
      await service.close()
    } catch {
      closeSucceeded = false
    }
  }
}

console.log(`Query succeeded: ${result.querySucceeded}`)
console.log(`Rows returned: ${result.rowsReturned}`)

if (!result.querySucceeded || !closeSucceeded) process.exitCode = 1
