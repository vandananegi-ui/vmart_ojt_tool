import { useState } from 'react'
import { adminApi } from '../services/api'
import { ActionableErrorBanner, StatusBadge, SuccessBanner } from './UiFeedback'

const ROLE_OPTIONS = [
  { value: 'regional-manager', label: 'Regional Manager', scopeLabel: 'Region Code (optional — defaults to employee ClickHouse REGION)' },
  { value: 'zonal-trainer', label: 'Zonal Trainer', scopeLabel: 'Zone Name (optional — defaults to employee ClickHouse ZONE)' },
  { value: 'ld-admin', label: 'L&D Admin', scopeLabel: 'Organisation Scope (VMART)' },
]

function parseEmployeeCodes(rawText) {
  return [...new Set(
    String(rawText || '')
      .split(/[\s,;|\r\n]+/u)
      .map((item) => item.trim().toUpperCase())
      .filter((item) => item && item !== 'EMP_CODE' && item !== 'EMPLOYEE_CODE' && item !== 'EMPLOYEECODE'),
  )]
}

export default function LeadershipAssignmentPanel() {
  const [roleCode, setRoleCode] = useState('regional-manager')
  const [scopeId, setScopeId] = useState('')
  const [employeeCodesText, setEmployeeCodesText] = useState('')
  const [reason, setReason] = useState('')
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [response, setResponse] = useState(null)

  const selectedRole = ROLE_OPTIONS.find((item) => item.value === roleCode) || ROLE_OPTIONS[0]
  const parsedCodes = parseEmployeeCodes(employeeCodesText)

  async function handleFileUpload(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setFileName(file.name)
    try {
      const text = await file.text()
      const codes = parseEmployeeCodes(text)
      if (codes.length === 0) {
        setError('No employee codes were found in the uploaded file. Export your Excel sheet as CSV (.csv) with one employee code per row.')
        return
      }
      setEmployeeCodesText((prev) => {
        const merged = parseEmployeeCodes(`${prev}\n${codes.join('\n')}`)
        return merged.join('\n')
      })
    } catch {
      setError('Could not read the uploaded file. Please upload a .csv or .txt file.')
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (parsedCodes.length === 0) {
      setError('Enter at least one employee code or upload a CSV file.')
      return
    }
    setBusy(true)
    setError('')
    setSuccess('')
    setResponse(null)
    try {
      const result = await adminApi.assignLeadershipRoles({
        roleCode,
        scopeId: roleCode === 'ld-admin' ? 'VMART' : scopeId.trim(),
        employeeKeys: parsedCodes,
        reason: reason.trim(),
      })
      setResponse(result)
      setSuccess(
        `Processed ${result.summary.total} employee(s): ${result.summary.assigned} assigned, ${result.summary.alreadyAssigned} already assigned, ${result.summary.failed} failed.`,
      )
    } catch (cause) {
      setError(cause.message || 'Could not assign leadership roles.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="vm-card" style={{ display: 'grid', gap: 18 }} aria-label="Assign Leadership and Admin Roles">
      <div>
        <h3 style={{ margin: 0 }}>Assign Leadership &amp; Admin Roles</h3>
        <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
          Assign <strong>Regional Manager</strong>, <strong>Zonal Trainer</strong>, or <strong>L&amp;D Admin</strong> access by Employee Code
          (manual entry or CSV/Excel export). Accounts are provisioned automatically from ClickHouse so they can sign in and see their respective dashboard.
        </p>
      </div>

      <SuccessBanner message={success} onDismiss={() => setSuccess('')} />
      <ActionableErrorBanner error={error} context="assigning leadership roles" />

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
        <div className="vm-form-grid">
          <div className="vm-field">
            <label htmlFor="leadership-role">Target Role</label>
            <select
              id="leadership-role"
              className="vm-select"
              value={roleCode}
              onChange={(e) => { setRoleCode(e.target.value); setScopeId('') }}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="vm-field">
            <label htmlFor="leadership-scope">{selectedRole.scopeLabel}</label>
            <input
              id="leadership-scope"
              className="vm-input"
              value={roleCode === 'ld-admin' ? 'VMART' : scopeId}
              disabled={roleCode === 'ld-admin'}
              onChange={(e) => setScopeId(e.target.value)}
              placeholder={roleCode === 'regional-manager' ? 'e.g. UP7 (or leave blank for ClickHouse REGION)' : roleCode === 'zonal-trainer' ? 'e.g. North (or leave blank for ClickHouse ZONE)' : 'VMART'}
            />
          </div>

          <div className="vm-field">
            <label htmlFor="leadership-file">Upload Excel CSV (.csv / .txt)</label>
            <input
              id="leadership-file"
              className="vm-input"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={handleFileUpload}
            />
            {fileName && <span className="vm-help-text">Loaded: {fileName}</span>}
          </div>
        </div>

        <div className="vm-field">
          <label htmlFor="leadership-codes">
            Employee Codes (type manually or paste from Excel — separated by comma, space, or new line)
          </label>
          <textarea
            id="leadership-codes"
            className="vm-input"
            rows={4}
            value={employeeCodesText}
            onChange={(e) => setEmployeeCodesText(e.target.value)}
            placeholder="e.g. EMP1001, EMP1002&#10;EMP1003"
          />
          <span className="vm-help-text">{parsedCodes.length} unique employee code(s) ready</span>
        </div>

        <div className="vm-field">
          <label htmlFor="leadership-reason">Reason / Audit Note (optional)</label>
          <input
            id="leadership-reason"
            className="vm-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Q4 Regional & Zonal OJT rollout"
          />
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="vm-btn-primary" disabled={busy || parsedCodes.length === 0}>
            {busy ? 'Assigning…' : `Assign ${selectedRole.label} (${parsedCodes.length})`}
          </button>
          {employeeCodesText && (
            <button
              type="button"
              className="vm-btn"
              onClick={() => { setEmployeeCodesText(''); setFileName(''); setResponse(null); setError(''); setSuccess('') }}
            >
              Clear
            </button>
          )}
        </div>
      </form>

      {response?.results?.length > 0 && (
        <div className="vm-table-wrap">
          <table className="vm-table">
            <thead>
              <tr>
                <th>Employee Code</th>
                <th>Status</th>
                <th>Scope / Details</th>
              </tr>
            </thead>
            <tbody>
              {response.results.map((item) => (
                <tr key={item.employeeKey}>
                  <td><span className="vm-mono-code">{item.employeeKey}</span></td>
                  <td>
                    <StatusBadge
                      status={item.status === 'assigned' ? 'approved' : item.status === 'already_assigned' ? 'in_progress' : 'failed'}
                      label={item.status === 'assigned' ? 'Assigned' : item.status === 'already_assigned' ? 'Already Assigned' : 'Failed'}
                    />
                  </td>
                  <td className="vm-help-text">{item.scope || item.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
