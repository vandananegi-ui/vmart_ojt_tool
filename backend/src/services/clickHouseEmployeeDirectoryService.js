import {
  EMPLOYEE_LOOKUP_FIELDS,
  evaluateEligibility,
  normalizeEmployeeCode,
  normalizeSourceValue,
  projectEmployee,
} from './clickHouseEmployeeLookupService.js'

const DEFAULT_PAGE = 1
const DEFAULT_LIMIT = 25
const MAX_PAGE = 1000
const MAX_LIMIT = 100
const MAX_FILTER_LENGTH = 128

function normalizeFilterValue(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().replace(/\s+/gu, ' ')
  if (!trimmed || trimmed.length > MAX_FILTER_LENGTH || /[\u0000-\u001f\u007f]/u.test(trimmed)) return ''
  return trimmed
}

function normalizePagination(pageInput, limitInput) {
  const parsedPage = Number.parseInt(String(pageInput ?? DEFAULT_PAGE), 10)
  const parsedLimit = Number.parseInt(String(limitInput ?? DEFAULT_LIMIT), 10)
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.min(parsedPage, MAX_PAGE) : DEFAULT_PAGE
  const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, MAX_LIMIT) : DEFAULT_LIMIT
  return { page, limit, offset: (page - 1) * limit }
}

function buildWhereClause({ zone, region, storeCode, search, designation, employmentStatus }) {
  const conditions = []
  const queryParams = {}

  if (zone) {
    conditions.push('lower(trim(ZONE)) = lower(trim({zone:String}))')
    queryParams.zone = zone
  }
  if (region) {
    conditions.push('lower(trim(REGION)) = lower(trim({region:String}))')
    queryParams.region = region
  }
  if (storeCode) {
    conditions.push('lower(trim(STORE_CODE)) = lower(trim({storeCode:String}))')
    queryParams.storeCode = storeCode
  }
  if (designation) {
    conditions.push('lower(trim(DESIGNATION_NAME)) = lower(trim({designation:String}))')
    queryParams.designation = designation
  }
  if (employmentStatus) {
    conditions.push('lower(trim(EMPLOYMENT_STATUS)) = lower(trim({employmentStatus:String}))')
    queryParams.employmentStatus = employmentStatus
  }
  if (search) {
    conditions.push('(positionCaseInsensitiveUTF8(EMP_CODE, {search:String}) > 0 OR positionCaseInsensitiveUTF8(EMPLOYEE_NAME, {search:String}) > 0)')
    queryParams.search = search
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    queryParams,
  }
}

export function createClickHouseEmployeeDirectoryService(client) {
  function isConfigured() {
    return Boolean(client && typeof client.query === 'function')
  }

  return {
    async listZones() {
      if (!isConfigured()) return { status: 'not_configured', zones: [] }
      try {
        const result = await client.query({
          query: `
SELECT DISTINCT trim(ZONE) AS zone
FROM vmart_employee.employee_master
WHERE trim(ZONE) != ''
ORDER BY zone ASC`,
          format: 'JSONEachRow',
        })
        const rows = await result.json()
        if (!Array.isArray(rows)) return { status: 'query_failed', zones: [] }
        const zones = rows
          .map((row) => normalizeSourceValue(row?.zone)?.trim() || '')
          .filter(Boolean)
        return { status: 'ok', zones }
      } catch {
        return { status: 'query_failed', zones: [] }
      }
    },

    async listRegions(zoneInput = '') {
      if (!isConfigured()) return { status: 'not_configured', regions: [] }
      const zone = normalizeFilterValue(zoneInput)
      const conditions = ["trim(REGION) != ''"]
      const queryParams = {}
      if (zone) {
        conditions.push('lower(trim(ZONE)) = lower(trim({zone:String}))')
        queryParams.zone = zone
      }
      try {
        const result = await client.query({
          query: `
SELECT DISTINCT trim(REGION) AS region
FROM vmart_employee.employee_master
WHERE ${conditions.join(' AND ')}
ORDER BY region ASC`,
          query_params: queryParams,
          format: 'JSONEachRow',
        })
        const rows = await result.json()
        if (!Array.isArray(rows)) return { status: 'query_failed', regions: [] }
        const regions = rows
          .map((row) => normalizeSourceValue(row?.region)?.trim() || '')
          .filter(Boolean)
        return { status: 'ok', regions }
      } catch {
        return { status: 'query_failed', regions: [] }
      }
    },

    async listStores({ zone: zoneInput = '', region: regionInput = '' } = {}) {
      if (!isConfigured()) return { status: 'not_configured', stores: [] }
      const zone = normalizeFilterValue(zoneInput)
      const region = normalizeFilterValue(regionInput)
      const conditions = ["trim(STORE_CODE) != ''"]
      const queryParams = {}
      if (zone) {
        conditions.push('lower(trim(ZONE)) = lower(trim({zone:String}))')
        queryParams.zone = zone
      }
      if (region) {
        conditions.push('lower(trim(REGION)) = lower(trim({region:String}))')
        queryParams.region = region
      }
      try {
        const result = await client.query({
          query: `
SELECT DISTINCT
  trim(STORE_CODE) AS storeCode,
  trim(STORE_NAME) AS storeName
FROM vmart_employee.employee_master
WHERE ${conditions.join(' AND ')}
ORDER BY storeName ASC, storeCode ASC`,
          query_params: queryParams,
          format: 'JSONEachRow',
        })
        const rows = await result.json()
        if (!Array.isArray(rows)) return { status: 'query_failed', stores: [] }
        const seen = new Set()
        const stores = []
        for (const row of rows) {
          const storeCode = normalizeSourceValue(row?.storeCode)?.trim() || ''
          const storeName = normalizeSourceValue(row?.storeName)?.trim() || ''
          if (!storeCode || seen.has(storeCode)) continue
          seen.add(storeCode)
          stores.push({ storeCode, storeName })
        }
        return { status: 'ok', stores }
      } catch {
        return { status: 'query_failed', stores: [] }
      }
    },

    async listEmployees({
      zone: zoneInput = '',
      region: regionInput = '',
      storeCode: storeCodeInput = '',
      search: searchInput = '',
      designation: designationInput = '',
      employmentStatus: statusInput = 'ACTIVE',
      page: pageInput = DEFAULT_PAGE,
      limit: limitInput = DEFAULT_LIMIT,
    } = {}) {
      const { page, limit, offset } = normalizePagination(pageInput, limitInput)
      if (!isConfigured()) {
        return {
          status: 'not_configured',
          employees: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        }
      }

      const filters = {
        zone: normalizeFilterValue(zoneInput),
        region: normalizeFilterValue(regionInput),
        storeCode: normalizeFilterValue(storeCodeInput),
        search: normalizeFilterValue(searchInput),
        designation: normalizeFilterValue(designationInput),
        employmentStatus: normalizeFilterValue(statusInput) || 'ACTIVE',
      }
      const { whereSql, queryParams } = buildWhereClause(filters)

      try {
        const countResult = await client.query({
          query: `SELECT count() AS total FROM vmart_employee.employee_master ${whereSql}`,
          query_params: queryParams,
          format: 'JSONEachRow',
        })
        const countRows = await countResult.json()
        const total = Number.parseInt(String(countRows?.[0]?.total ?? 0), 10) || 0

        if (total === 0) {
          return {
            status: 'ok',
            employees: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
          }
        }

        const dataResult = await client.query({
          query: `
SELECT
  ${EMPLOYEE_LOOKUP_FIELDS.join(',\n  ')}
FROM vmart_employee.employee_master
${whereSql}
ORDER BY EMPLOYEE_NAME ASC, EMP_CODE ASC
LIMIT {limit:UInt32}
OFFSET {offset:UInt32}`,
          query_params: {
            ...queryParams,
            limit,
            offset,
          },
          format: 'JSONEachRow',
        })
        const rows = await dataResult.json()
        if (!Array.isArray(rows)) {
          return {
            status: 'query_failed',
            employees: [],
            pagination: { page, limit, total: 0, totalPages: 0 },
          }
        }

        const employees = []
        for (const row of rows) {
          const employee = projectEmployee(row)
          if (!employee) continue
          if (normalizeEmployeeCode(employee.EMP_CODE) === null) continue
          employees.push({
            ...employee,
            eligibility: evaluateEligibility(employee.EMPLOYMENT_STATUS),
          })
        }

        return {
          status: 'ok',
          employees,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        }
      } catch {
        return {
          status: 'query_failed',
          employees: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        }
      }
    },
  }
}
