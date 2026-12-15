import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { toCsv } from '../src/utils/csv.js'

describe('CSV report export', () => {
  it('quotes cells, escapes embedded quotes and protects spreadsheet formulas', () => {
    const csv = toCsv([
      { employee: 'EMP-001', store: 'North, "A"', result: '=HYPERLINK("https://example.test")' },
      { employee: 'EMP-002', store: 'South', result: 'Pass' },
    ], [
      { key: 'employee', label: 'Employee' },
      { key: 'store', label: 'Store' },
      { key: 'result', label: 'Result' },
    ])

    assert.equal(csv, [
      '"Employee","Store","Result"',
      '"EMP-001","North, ""A""","\'=HYPERLINK(""https://example.test"")"',
      '"EMP-002","South","Pass"',
    ].join('\r\n'))
  })

  it('renders missing values as empty cells', () => {
    assert.equal(toCsv([{ employee: 'EMP-003' }], [{ key: 'employee', label: 'Employee' }, { key: 'store', label: 'Store' }]), '"Employee","Store"\r\n"EMP-003",""')
  })
})
