export const EMPLOYEE_LOOKUP_FIELDS = Object.freeze([
  'EMP_CODE',
  'EMPLOYEE_NAME',
  'EMPLOYMENT_STATUS',
  'DATE_OF_JOINING',
  'DATE_OF_RELIEVING',
  'DESIGNATION_NAME',
  'DESIGNATION_ABBREVIATION',
  'VERTICAL',
  'EMPLOYEE_TYPE',
  'ZONE',
  'REGION',
  'STORE_CODE',
  'STORE_NAME',
  'L1_CODE',
  'L1_NAME',
  'L2_CODE',
  'L2_NAME',
])

export const EMPLOYEE_LOOKUP_QUERY = `
SELECT
  ${EMPLOYEE_LOOKUP_FIELDS.join(',\n  ')}
FROM vmart_employee.employee_master
WHERE EMP_CODE = {employeeCode:String}
LIMIT 2`

const eligibleStatuses = new Set(['active', 'on notice period'])
const ineligibleStatuses = new Set(['exited', 'inactive'])
const maxEmployeeCodeLength = 128

function failure(status, reasonCode) {
  return { status, employee: null, eligibility: { eligible: false, reasonCode } }
}

export function normalizeEmployeeCode(value) {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  if (!normalized || normalized.length > maxEmployeeCodeLength || /[\u0000-\u001f\u007f]/u.test(normalized)) return null
  return normalized
}

function normalizeEmploymentStatus(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').toLowerCase() : ''
}

export function evaluateEligibility(value) {
  const normalized = normalizeEmploymentStatus(value)
  if (eligibleStatuses.has(normalized)) {
    return { eligible: true, reasonCode: normalized === 'active' ? 'active' : 'on_notice_period' }
  }
  if (ineligibleStatuses.has(normalized)) {
    return { eligible: false, reasonCode: normalized }
  }
  return { eligible: false, reasonCode: 'unknown_or_blank_employment_status' }
}

export function normalizeSourceValue(value) {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

export function projectEmployee(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  if (normalizeEmployeeCode(normalizeSourceValue(row.EMP_CODE)) === null) return null

  const employee = {}
  for (const field of EMPLOYEE_LOOKUP_FIELDS) {
    const value = normalizeSourceValue(row[field])
    if (value === undefined) return null
    employee[field] = value
  }
  return employee
}

export function createClickHouseEmployeeLookupService(client) {
  return {
    async lookupByEmployeeCode(employeeCode) {
      const normalizedCode = normalizeEmployeeCode(employeeCode)
      if (normalizedCode === null) return failure('invalid_employee_code', 'employee_code_invalid')
      if (!client || typeof client.query !== 'function') return failure('not_configured', 'clickhouse_not_configured')

      try {
        const result = await client.query({
          query: EMPLOYEE_LOOKUP_QUERY,
          query_params: { employeeCode: normalizedCode },
          format: 'JSONEachRow',
        })
        const rows = await result.json()
        if (!Array.isArray(rows)) return failure('query_failed', 'employee_lookup_failed')
        if (rows.length === 0) return failure('not_found', 'employee_not_found')
        if (rows.length > 1) return failure('duplicate_records', 'employee_code_not_unique')

        const employee = projectEmployee(rows[0])
        if (!employee) return failure('query_failed', 'employee_lookup_failed')
        return {
          status: 'found',
          employee,
          eligibility: evaluateEligibility(employee.EMPLOYMENT_STATUS),
        }
      } catch {
        return failure('query_failed', 'employee_lookup_failed')
      }
    },
  }
}
