import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { ClickHouseLogLevel } from '@clickhouse/client'
import { resolveClickHouseConfig } from '../src/config/env.js'
import { createApp } from '../src/app.js'
import { createClickHouseService, EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY } from '../src/services/clickHouseService.js'
import {
  createClickHouseEmployeeLookupService,
  EMPLOYEE_LOOKUP_FIELDS,
  EMPLOYEE_LOOKUP_QUERY,
} from '../src/services/clickHouseEmployeeLookupService.js'
import { runEmployeeLookupDiagnostic } from '../src/services/clickHouseEmployeeLookupDiagnostic.js'

const baseSettings = {
  CLICKHOUSE_URL: 'https://clickhouse.example.invalid:8443',
  CLICKHOUSE_USER: 'ojt_readonly_test',
  CLICKHOUSE_PASSWORD: 'unit-test-only-placeholder',
  CLICKHOUSE_DATABASE: 'vmart_employee',
  CLICKHOUSE_REQUEST_TIMEOUT_MS: '1250',
}

describe('ClickHouse connection foundation', () => {
  let server

  after(async () => {
    if (server?.listening) await new Promise((resolve) => server.close(resolve))
  })

  it('treats absent connection settings as not configured and validates timeout', () => {
    assert.equal(resolveClickHouseConfig({
      CLICKHOUSE_URL: '',
      CLICKHOUSE_USER: '',
      CLICKHOUSE_PASSWORD: '',
      CLICKHOUSE_DATABASE: 'vmart_employee',
      CLICKHOUSE_REQUEST_TIMEOUT_MS: '2000',
    }), null)
    assert.equal(resolveClickHouseConfig({ CLICKHOUSE_URL: 'https://clickhouse.example.invalid' }), null)
    assert.equal(resolveClickHouseConfig({ CLICKHOUSE_REQUEST_TIMEOUT_MS: '30000' }), null)
    assert.throws(() => resolveClickHouseConfig({ ...baseSettings, CLICKHOUSE_REQUEST_TIMEOUT_MS: '30000' }), /from 100 to 10000/)
    assert.throws(() => resolveClickHouseConfig({ ...baseSettings, CLICKHOUSE_URL: 'https://user:password@clickhouse.example.invalid' }), /without embedded credentials/)
  })

  it('runs SELECT 1 and reports a successful connection using the short configured timeout', async () => {
    const settings = resolveClickHouseConfig(baseSettings)
    let clientOptions
    let queryOptions
    const service = createClickHouseService(settings, (options) => {
      clientOptions = options
      return {
        async query(options) {
          queryOptions = options
          return { async json() { return [{ '1': 1 }] } }
        },
        async close() {},
      }
    })

    assert.equal(await service.checkConnection(), 'connected')
    assert.equal(service.getStatus(), 'connected')
    assert.equal(clientOptions.request_timeout, 1250)
    assert.deepEqual(clientOptions.log, { level: ClickHouseLogLevel.OFF })
    assert.deepEqual(queryOptions, { query: 'SELECT 1', format: 'JSONEachRow' })
    await service.close()
  })

  it('reports disconnected and hides the underlying connection error', async () => {
    const service = createClickHouseService(resolveClickHouseConfig(baseSettings), () => ({
      async query() { throw new Error('https://ojt_readonly_test:unit-test-only-placeholder@clickhouse.example.invalid') },
      async close() {},
    }))

    assert.equal(await service.checkConnection(), 'disconnected')
    assert.equal(service.getStatus(), 'disconnected')
    await service.close()
  })

  it('diagnoses only approved employee source columns and returns no employee data', async () => {
    let queryOptions
    let clientClosed = false
    const service = createClickHouseService(resolveClickHouseConfig(baseSettings), () => ({
      async query(options) {
        queryOptions = options
        return { async json() { return [{ EMP_CODE: 'SYNTHETIC-TEST-ROW', EMPLOYMENT_STATUS: 'Active' }] } }
      },
      async close() { clientClosed = true },
    }))

    const result = await service.diagnoseEmployeeSource()
    assert.deepEqual(result, { querySucceeded: true, rowsReturned: 1 })
    assert.deepEqual(queryOptions, { query: EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY, format: 'JSONEachRow' })
    assert.equal(EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY.includes('LIMIT 1'), true)
    const selectClause = EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY.split(/SELECT\s*/)[1].split(/\s*FROM/)[0].trim()
    assert.deepEqual(selectClause.split(',').map((column) => column.trim()), [
      'EMP_CODE', 'EMPLOYMENT_STATUS', 'DATE_OF_JOINING', 'DATE_OF_RELIEVING',
      'DESIGNATION_NAME', 'DESIGNATION_ABBREVIATION', 'VERTICAL', 'EMPLOYEE_TYPE',
      'ZONE', 'REGION', 'STORE_CODE', 'STORE_NAME', 'L1_CODE', 'L1_NAME', 'L2_CODE', 'L2_NAME',
    ])
    assert.equal(EMPLOYEE_SOURCE_DIAGNOSTIC_QUERY.includes('FROM vmart_employee.employee_master'), true)
    assert.equal(Object.hasOwn(result, 'employee'), false)
    await service.close()
    assert.equal(clientClosed, true)
  })

  it('returns a safe failed diagnostic result when the employee table query errors', async () => {
    let clientClosed = false
    const service = createClickHouseService(resolveClickHouseConfig(baseSettings), () => ({
      async query() { throw new Error('raw connection or employee data must not escape') },
      async close() { clientClosed = true },
    }))

    assert.deepEqual(await service.diagnoseEmployeeSource(), { querySucceeded: false, rowsReturned: 0 })
    await service.close()
    assert.equal(clientClosed, true)
  })

  it('returns only a sanitized ClickHouse status in the health response', async () => {
    const secretLikeError = 'clickhouse://user:password@clickhouse.example.invalid?token=hidden'
    const app = createApp({
      nodeEnv: 'test',
      clickHouseService: { async checkConnection() { throw new Error(secretLikeError) } },
    })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => {
      server.once('listening', resolve)
      server.once('error', reject)
    })

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`)
    const body = await response.json()
    assert.equal(body.clickhouse.status, 'disconnected')
    assert.deepEqual(Object.keys(body.clickhouse), ['status'])
    assert.equal(JSON.stringify(body).includes(secretLikeError), false)
  })

  it('reports not_configured when no ClickHouse settings are supplied', async () => {
    const service = createClickHouseService(null, () => {
      throw new Error('Client factory must not be called without settings.')
    })
    assert.equal(await service.checkConnection(), 'not_configured')
    assert.equal(service.getStatus(), 'not_configured')
    await service.close()
  })
})

describe('ClickHouse employee lookup service', () => {
  const sampleEmployee = (status = 'Active') => ({
    EMP_CODE: 'TEST-EMPLOYEE-001',
    EMPLOYEE_NAME: 'Synthetic Employee',
    EMPLOYMENT_STATUS: status,
    DATE_OF_JOINING: '2024-01-15',
    DATE_OF_RELIEVING: null,
    DESIGNATION_NAME: 'Associate',
    DESIGNATION_ABBREVIATION: 'ASO',
    VERTICAL: 'Retail',
    EMPLOYEE_TYPE: 'Store',
    ZONE: 'Test Zone',
    REGION: 'Test Region',
    STORE_CODE: 'TEST-STORE-001',
    STORE_NAME: 'Synthetic Store',
    L1_CODE: 'TEST-L1',
    L1_NAME: 'Synthetic Manager',
    L2_CODE: 'TEST-L2',
    L2_NAME: 'Synthetic Senior Manager',
    GENDER: 'must not be returned',
    RELIGION: 'must not be returned',
    MARITAL_STATUS: 'must not be returned',
    DISABILITY: 'must not be returned',
  })

  it('uses parameterized EMP_CODE lookup, projects only approved fields, and returns eligibility', async () => {
    let queryOptions
    const service = createClickHouseEmployeeLookupService({
      async query(options) {
        queryOptions = options
        return { async json() { return [sampleEmployee(' Active ')] } }
      },
    })
    const result = await service.lookupByEmployeeCode('  TEST-EMPLOYEE-001  ')

    assert.equal(queryOptions.query, EMPLOYEE_LOOKUP_QUERY)
    assert.deepEqual(queryOptions.query_params, { employeeCode: 'TEST-EMPLOYEE-001' })
    assert.equal(queryOptions.query.includes('WHERE EMP_CODE = {employeeCode:String}'), true)
    assert.equal(queryOptions.query.includes('LIMIT 2'), true)
    assert.equal(queryOptions.query.includes('TEST-EMPLOYEE-001'), false)
    assert.equal(queryOptions.query.includes('GENDER'), false)
    assert.equal(result.status, 'found')
    assert.deepEqual(Object.keys(result.employee), EMPLOYEE_LOOKUP_FIELDS)
    assert.deepEqual(result.eligibility, { eligible: true, reasonCode: 'active' })
    assert.equal(JSON.stringify(result).includes('must not be returned'), false)
  })

  it('applies the exact employment status eligibility rules after safe normalization', async () => {
    const cases = [
      ['Active', true, 'active'],
      [' active ', true, 'active'],
      ['On Notice Period', true, 'on_notice_period'],
      ['  ON   NOTICE PERIOD  ', true, 'on_notice_period'],
      ['Exited', false, 'exited'],
      ['inactive', false, 'inactive'],
      ['', false, 'unknown_or_blank_employment_status'],
      ['   ', false, 'unknown_or_blank_employment_status'],
      ['None', false, 'unknown_or_blank_employment_status'],
      [null, false, 'unknown_or_blank_employment_status'],
      [undefined, false, 'unknown_or_blank_employment_status'],
      ['Suspended', false, 'unknown_or_blank_employment_status'],
    ]

    for (const [status, eligible, reasonCode] of cases) {
      const employee = sampleEmployee()
      employee.EMPLOYMENT_STATUS = status
      const service = createClickHouseEmployeeLookupService({
        async query() { return { async json() { return [employee] } } },
      })
      const result = await service.lookupByEmployeeCode('TEST-EMPLOYEE-001')
      assert.equal(result.eligibility.eligible, eligible, `status ${String(status)}`)
      assert.equal(result.eligibility.reasonCode, reasonCode, `status ${String(status)}`)
    }
  })

  it('returns safe not-found and duplicate-record results without choosing a duplicate', async () => {
    const notFound = createClickHouseEmployeeLookupService({
      async query() { return { async json() { return [] } } },
    })
    assert.deepEqual(await notFound.lookupByEmployeeCode('TEST-MISSING'), {
      status: 'not_found',
      employee: null,
      eligibility: { eligible: false, reasonCode: 'employee_not_found' },
    })

    const duplicate = createClickHouseEmployeeLookupService({
      async query() { return { async json() { return [sampleEmployee(), sampleEmployee()] } } },
    })
    const duplicateResult = await duplicate.lookupByEmployeeCode('TEST-EMPLOYEE-001')
    assert.deepEqual(duplicateResult, {
      status: 'duplicate_records',
      employee: null,
      eligibility: { eligible: false, reasonCode: 'employee_code_not_unique' },
    })
  })

  it('rejects invalid employee codes before issuing a query', async () => {
    let queryCount = 0
    const service = createClickHouseEmployeeLookupService({ async query() { queryCount += 1 } })
    for (const employeeCode of ['', '   ', 123, null, 'EMP\n001', 'X'.repeat(129)]) {
      const result = await service.lookupByEmployeeCode(employeeCode)
      assert.equal(result.status, 'invalid_employee_code')
      assert.equal(result.employee, null)
      assert.equal(result.eligibility.eligible, false)
    }
    assert.equal(queryCount, 0)
  })

  it('does not interpolate query input and hides ClickHouse query errors', async () => {
    const injectionLikeCode = "X' OR 1=1 --"
    let queryOptions
    const service = createClickHouseEmployeeLookupService({
      async query(options) {
        queryOptions = options
        throw new Error('sensitive connection detail and employee data')
      },
    })
    const result = await service.lookupByEmployeeCode(injectionLikeCode)
    assert.equal(queryOptions.query, EMPLOYEE_LOOKUP_QUERY)
    assert.deepEqual(queryOptions.query_params, { employeeCode: injectionLikeCode })
    assert.equal(result.status, 'query_failed')
    assert.equal(JSON.stringify(result).includes('sensitive'), false)
  })

  it('reports query response failures and an unconfigured client safely', async () => {
    const queryFailure = createClickHouseEmployeeLookupService({
      async query() { return { async json() { throw new Error('raw employee data') } } },
    })
    assert.equal((await queryFailure.lookupByEmployeeCode('TEST-EMPLOYEE-001')).status, 'query_failed')

    const unconfigured = createClickHouseEmployeeLookupService(null)
    assert.deepEqual(await unconfigured.lookupByEmployeeCode('TEST-EMPLOYEE-001'), {
      status: 'not_configured',
      employee: null,
      eligibility: { eligible: false, reasonCode: 'clickhouse_not_configured' },
    })
  })
})

describe('ClickHouse employee lookup diagnostic', () => {
  const runDiagnostic = (lookupResult, { args = ['PRIVATE-EMPLOYEE-CODE'], close = async () => {} } = {}) => runEmployeeLookupDiagnostic({
    args,
    async loadConfig() { return { clickhouse: { mock: true } } },
    createService() {
      return {
        employeeLookup: { async lookupByEmployeeCode() { return lookupResult } },
        close,
      }
    },
  })

  it('prints only a successful lookup outcome and eligibility without employee data', async () => {
    let closed = false
    const report = await runDiagnostic({
      status: 'found',
      employee: { EMP_CODE: 'PRIVATE-EMPLOYEE-CODE', EMPLOYEE_NAME: 'Private Name', STORE_NAME: 'Private Store' },
      eligibility: { eligible: true, reasonCode: 'active' },
    }, { close: async () => { closed = true } })

    assert.equal(report.output, 'Lookup outcome: found\nEligibility: eligible\nDiagnostic result: SUCCESS')
    assert.equal(report.exitCode, 0)
    assert.equal(report.output.includes('PRIVATE-EMPLOYEE-CODE'), false)
    assert.equal(report.output.includes('Private Name'), false)
    assert.equal(report.output.includes('Private Store'), false)
    assert.equal(closed, true)
  })

  it('distinguishes a successful but ineligible employee from a failed diagnostic', async () => {
    const report = await runDiagnostic({
      status: 'found', employee: { EMPLOYEE_NAME: 'Private Name' },
      eligibility: { eligible: false, reasonCode: 'exited' },
    })
    assert.equal(report.output, 'Lookup outcome: found\nEligibility: ineligible\nDiagnostic result: SUCCESS')
    assert.equal(report.exitCode, 0)
  })

  it('reports every non-found lookup outcome as a safe failure', async () => {
    for (const outcome of ['not_found', 'duplicate_records', 'invalid_employee_code', 'query_failed', 'not_configured']) {
      const report = await runDiagnostic({
        status: outcome,
        employee: { EMP_CODE: 'PRIVATE-EMPLOYEE-CODE', EMPLOYEE_NAME: 'Private Name' },
        eligibility: { eligible: true },
        detail: 'sensitive employee data and connection error',
      })
      assert.equal(report.output, `Lookup outcome: ${outcome}\nEligibility: not applicable\nDiagnostic result: FAILURE`)
      assert.equal(report.exitCode, 1)
      assert.equal(report.output.includes('PRIVATE-EMPLOYEE-CODE'), false)
      assert.equal(report.output.includes('Private Name'), false)
      assert.equal(report.output.includes('sensitive'), false)
    }
  })

  it('handles missing or extra command-line arguments without loading configuration', async () => {
    let configLoaded = false
    let serviceCreated = false
    const report = await runEmployeeLookupDiagnostic({
      args: [],
      async loadConfig() { configLoaded = true; return { clickhouse: {} } },
      createService() { serviceCreated = true; throw new Error('must not be called') },
    })
    assert.equal(report.output, 'Lookup outcome: invalid_employee_code\nEligibility: not applicable\nDiagnostic result: FAILURE')
    assert.equal(report.exitCode, 1)
    assert.equal(configLoaded, false)
    assert.equal(serviceCreated, false)

    const extraArguments = await runDiagnostic({ status: 'found' }, { args: ['ONE', 'TWO'] })
    assert.equal(extraArguments.exitCode, 1)
    assert.equal(extraArguments.output.includes('ONE'), false)
  })

  it('closes the service when lookup throws and fails safely when closing fails', async () => {
    let closedAfterLookupError = false
    const lookupError = await runEmployeeLookupDiagnostic({
      args: ['PRIVATE-EMPLOYEE-CODE'],
      async loadConfig() { return { clickhouse: {} } },
      createService() {
        return {
          employeeLookup: { async lookupByEmployeeCode() { throw new Error('private employee data in error') } },
          async close() { closedAfterLookupError = true },
        }
      },
    })
    assert.equal(lookupError.output, 'Lookup outcome: query_failed\nEligibility: not applicable\nDiagnostic result: FAILURE')
    assert.equal(lookupError.output.includes('private employee data'), false)
    assert.equal(closedAfterLookupError, true)

    const closeFailure = await runDiagnostic({
      status: 'found', eligibility: { eligible: true },
    }, { close: async () => { throw new Error('private connection data') } })
    assert.equal(closeFailure.output, 'Lookup outcome: found\nEligibility: eligible\nDiagnostic result: FAILURE')
    assert.equal(closeFailure.exitCode, 1)
    assert.equal(closeFailure.output.includes('private connection data'), false)
  })
})
