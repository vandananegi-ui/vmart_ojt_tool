import { ClickHouseLogLevel, createClient } from '@clickhouse/client'
import { createClickHouseEmployeeDirectoryService } from './clickHouseEmployeeDirectoryService.js'
import { createClickHouseEmployeeLookupService } from './clickHouseEmployeeLookupService.js'

const allowedStatuses = new Set(['connected', 'disconnected', 'not_configured'])
export const EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY = `
SELECT
  EMP_CODE,
  EMPLOYMENT_STATUS,
  DATE_OF_JOINING,
  DATE_OF_RELIEVING,
  DESIGNATION_NAME,
  DESIGNATION_ABBREVIATION,
  VERTICAL,
  EMPLOYEE_TYPE,
  ZONE,
  REGION,
  STORE_CODE,
  STORE_NAME,
  L1_CODE,
  L1_NAME,
  L2_CODE,
  L2_NAME
FROM vmart_employee.employee_master
LIMIT 1`

export function createClickHouseService(settings, clientFactory = createClient) {
  const client = settings ? clientFactory({
    url: settings.url,
    username: settings.username,
    password: settings.password,
    database: settings.database,
    request_timeout: settings.requestTimeoutMs,
    log: { level: ClickHouseLogLevel.OFF },
  }) : null
  const employeeLookup = createClickHouseEmployeeLookupService(client)
  const employeeDirectory = createClickHouseEmployeeDirectoryService(client)
  let status = client ? 'disconnected' : 'not_configured'
  let closing = null

  return {
    employeeLookup,
    employeeDirectory,
    async checkConnection() {
      if (!client) {
        status = 'not_configured'
        return status
      }

      try {
        const result = await client.query({ query: 'SELECT 1', format: 'JSONEachRow' })
        await result.json()
        status = 'connected'
      } catch {
        status = 'disconnected'
      }
      return status
    },
    async diagnoseEmployeeSource() {
      if (!client) return { querySucceeded: false, rowsReturned: 0 }

      try {
        const result = await client.query({
          query: EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY,
          format: 'JSONEachRow',
        })
        const rows = await result.json()
        if (!Array.isArray(rows)) return { querySucceeded: false, rowsReturned: 0 }
        return { querySucceeded: true, rowsReturned: rows.length }
      } catch {
        return { querySucceeded: false, rowsReturned: 0 }
      }
    },
    getStatus() {
      return status
    },
    async close() {
      if (!client || closing) return closing
      closing = Promise.resolve().then(() => client.close()).catch(() => {
        status = 'disconnected'
        throw new Error('ClickHouse client shutdown failed.')
      })
      return closing
    },
  }
}

export function sanitizeClickHouseStatus(value) {
  return allowedStatuses.has(value) ? value : 'disconnected'
}
