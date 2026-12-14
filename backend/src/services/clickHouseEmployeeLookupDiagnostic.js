const lookupOutcomes = new Set([
  'found',
  'not_found',
  'duplicate_records',
  'invalid_employee_code',
  'query_failed',
  'not_configured',
])

export async function runEmployeeLookupDiagnostic({ args, loadConfig, createService }) {
  let outcome = 'invalid_employee_code'
  let eligibility = 'not applicable'
  let closeSucceeded = true
  let service

  if (Array.isArray(args) && args.length === 1) {
    try {
      const config = await loadConfig()
      service = createService(config.clickhouse)
      const result = await service.employeeLookup.lookupByEmployeeCode(args[0])
      outcome = lookupOutcomes.has(result?.status) ? result.status : 'query_failed'
      if (outcome === 'found') {
        if (typeof result.eligibility?.eligible !== 'boolean') {
          outcome = 'query_failed'
        } else {
          eligibility = result.eligibility.eligible ? 'eligible' : 'ineligible'
        }
      }
    } catch {
      outcome = 'query_failed'
    } finally {
      if (service) {
        try {
          await service.close()
        } catch {
          closeSucceeded = false
        }
      }
    }
  }

  const success = outcome === 'found' && closeSucceeded
  return {
    output: [
      `Lookup outcome: ${outcome}`,
      `Eligibility: ${eligibility}`,
      `Diagnostic result: ${success ? 'SUCCESS' : 'FAILURE'}`,
    ].join('\n'),
    exitCode: success ? 0 : 1,
  }
}
