import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createClickHouseEmployeeDirectoryService } from '../src/services/clickHouseEmployeeDirectoryService.js'

function createMockClient(handler) {
  return {
    async query(options) {
      return {
        async json() {
          return handler(options)
        },
      }
    },
  }
}

describe('ClickHouse Employee Directory service', () => {
  it('returns not_configured when client is absent', async () => {
    const dir = createClickHouseEmployeeDirectoryService(null)
    assert.deepEqual(await dir.listZones(), { status: 'not_configured', zones: [] })
    assert.deepEqual(await dir.listRegions('North'), { status: 'not_configured', regions: [] })
    assert.deepEqual(await dir.listStores({ zone: 'North', region: 'Delhi' }), { status: 'not_configured', stores: [] })
    assert.deepEqual(await dir.listEmployees({ page: 1, limit: 10 }), {
      status: 'not_configured',
      employees: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    })
  })

  it('lists distinct zones, regions by zone, and stores by zone/region', async () => {
    const queries = []
    const client = createMockClient((options) => {
      queries.push(options)
      if (options.query.includes('AS zone')) return [{ zone: 'North' }, { zone: 'South' }]
      if (options.query.includes('AS region')) return [{ region: 'Delhi NCR' }]
      if (options.query.includes('AS storeCode')) {
        return [{ storeCode: 'ST001', storeName: 'V-Mart Connaught Place' }]
      }
      return []
    })
    const dir = createClickHouseEmployeeDirectoryService(client)

    const zones = await dir.listZones()
    assert.deepEqual(zones, { status: 'ok', zones: ['North', 'South'] })

    const regions = await dir.listRegions('North')
    assert.deepEqual(regions, { status: 'ok', regions: ['Delhi NCR'] })
    assert.equal(queries[1].query_params.zone, 'North')

    const stores = await dir.listStores({ zone: 'North', region: 'Delhi NCR' })
    assert.deepEqual(stores, {
      status: 'ok',
      stores: [{ storeCode: 'ST001', storeName: 'V-Mart Connaught Place' }],
    })
    assert.equal(queries[2].query_params.zone, 'North')
    assert.equal(queries[2].query_params.region, 'Delhi NCR')
  })

  it('lists paginated employees with filters, search, and eligibility evaluation', async () => {
    const client = createMockClient((options) => {
      if (options.query.includes('count() AS total')) {
        return [{ total: 1 }]
      }
      return [
        {
          EMP_CODE: 'EMP1001',
          EMPLOYEE_NAME: 'Asha Verma',
          EMPLOYMENT_STATUS: 'Active',
          DATE_OF_JOINING: '2025-01-15',
          DATE_OF_RELIEVING: null,
          DESIGNATION_NAME: 'Associate',
          DESIGNATION_ABBREVIATION: 'ASSOC',
          VERTICAL: 'Retail',
          EMPLOYEE_TYPE: 'Full Time',
          ZONE: 'North',
          REGION: 'Delhi NCR',
          STORE_CODE: 'ST001',
          STORE_NAME: 'V-Mart Connaught Place',
          L1_CODE: 'L1-01',
          L1_NAME: 'FM One',
          L2_CODE: 'L2-01',
          L2_NAME: 'SM One',
        },
      ]
    })

    const dir = createClickHouseEmployeeDirectoryService(client)
    const result = await dir.listEmployees({
      zone: 'North',
      region: 'Delhi NCR',
      storeCode: 'ST001',
      search: 'Asha',
      page: 1,
      limit: 25,
    })

    assert.equal(result.status, 'ok')
    assert.equal(result.pagination.total, 1)
    assert.equal(result.pagination.totalPages, 1)
    assert.equal(result.employees.length, 1)
    assert.equal(result.employees[0].EMP_CODE, 'EMP1001')
    assert.deepEqual(result.employees[0].eligibility, { eligible: true, reasonCode: 'active' })
  })

  it('returns query_failed when ClickHouse throws', async () => {
    const client = {
      async query() {
        throw new Error('ClickHouse timeout')
      },
    }
    const dir = createClickHouseEmployeeDirectoryService(client)
    assert.deepEqual(await dir.listZones(), { status: 'query_failed', zones: [] })
    assert.deepEqual(await dir.listEmployees(), {
      status: 'query_failed',
      employees: [],
      pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
    })
  })
})
