import { createClickHouseService } from '../src/services/clickHouseService.js'
import { runEmployeeLookupDiagnostic } from '../src/services/clickHouseEmployeeLookupDiagnostic.js'

process.env.DOTENV_CONFIG_QUIET = 'true'

const diagnostic = await runEmployeeLookupDiagnostic({
  args: process.argv.slice(2),
  async loadConfig() {
    const { config } = await import('../src/config/env.js')
    return config
  },
  createService: createClickHouseService,
})

console.log(diagnostic.output)
process.exitCode = diagnostic.exitCode
