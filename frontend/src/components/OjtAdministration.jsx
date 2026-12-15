import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminApi } from '../services/api'

const designationNames = { associate: 'Associate', floor_manager: 'Floor Manager' }

function localDate(value) {
  return value ? new Date(value).toLocaleDateString() : 'Not set'
}

function isOverdue(assignment) {
  return assignment.overdue === true
}

export default function OjtAdministration() {
  const [rules, setRules] = useState([])
  const [templates, setTemplates] = useState([])
  const [assignments, setAssignments] = useState([])
  const [designationFilter, setDesignationFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [assignmentSearch, setAssignmentSearch] = useState('')
  const [assignmentPage, setAssignmentPage] = useState(1)
  const [assignmentTotalPages, setAssignmentTotalPages] = useState(0)
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employees, setEmployees] = useState([])
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [assignmentType, setAssignmentType] = useState('initial')
  const [previousAssignmentId, setPreviousAssignmentId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [ruleResult, checklistResult, assignmentResult] = await Promise.all([
        adminApi.getOjtRules(),
        adminApi.getOjtChecklists(),
        adminApi.getOjtAssignments({
          search: assignmentSearch,
          designation: designationFilter,
          status: statusFilter,
          page: assignmentPage,
          limit: 50,
        }),
      ])
      setRules(Array.isArray(ruleResult.rules) ? ruleResult.rules : [])
      setTemplates(Array.isArray(checklistResult.templates) ? checklistResult.templates : [])
      setAssignments(Array.isArray(assignmentResult.assignments) ? assignmentResult.assignments : [])
      setAssignmentTotalPages(assignmentResult.totalPages || 0)
    } catch (cause) {
      setError(cause.message || 'OJT administration data could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [assignmentPage, assignmentSearch, designationFilter, statusFilter])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const refresherCandidates = useMemo(() => assignments.filter((assignment) => assignment.employeeKey === selectedEmployee?.employeeKey
    && assignment.status === 'completed'
    && assignment.result === 'Pass'), [assignments, selectedEmployee])

  async function searchEmployees(event) {
    event?.preventDefault()
    setError('')
    try {
      const result = await adminApi.searchUsers({ search: employeeSearch.trim(), status: 'active', page: 1, limit: 25 })
      setEmployees(Array.isArray(result.items) ? result.items : [])
      setSelectedEmployee(null)
      setPreviousAssignmentId('')
    } catch (cause) {
      setError(cause.message || 'Employee accounts could not be searched.')
    }
  }

  async function createAssignment(event) {
    event.preventDefault()
    if (!selectedEmployee) {
      setError('Search for and select an employee account first.')
      return
    }
    if (assignmentType === 'refresher' && !previousAssignmentId) {
      setError('Select the successful completed cycle for this refresher.')
      return
    }
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const result = await adminApi.createOjtAssignment({
        employeeKey: selectedEmployee.employeeKey,
        assignmentType,
        ...(assignmentType === 'refresher' ? { previousAssignmentId } : {}),
      })
      setMessage(`${result.assignment.checklist.title} assigned to ${result.assignment.employeeName || result.assignment.employeeKey}.`)
      setSelectedEmployee(null)
      setPreviousAssignmentId('')
      setEmployees([])
      await load()
    } catch (cause) {
      setError(cause.message || 'The OJT assignment could not be created.')
    } finally {
      setSaving(false)
    }
  }

  async function changeRuleStatus(rule) {
    const action = rule.active ? 'deactivate' : 'activate'
    if (!window.confirm(`${action[0].toUpperCase()}${action.slice(1)} rule "${rule.ruleName}"? Existing assignments keep their saved configuration.`)) return
    setError('')
    setMessage('')
    try {
      await adminApi.setOjtRuleStatus(rule._id, !rule.active)
      setMessage(`Rule ${action}d.`)
      await load()
    } catch (cause) {
      setError(cause.message || `The rule could not be ${action}d.`)
    }
  }

  async function runProcessing() {
    if (!window.confirm('Process refresher assignments that are due and create due-date notifications? This may create database records.')) return
    setProcessing(true)
    setError('')
    setMessage('')
    try {
      const result = await adminApi.runOjtProcessing()
      setMessage(`Created ${result.refresherAssignmentsCreated} refresher assignment(s); evaluated ${result.dueNotificationsEvaluated} due notification event(s).`)
      await load()
    } catch (cause) {
      setError(cause.message || 'Scheduled OJT processing could not be completed.')
    } finally {
      setProcessing(false)
    }
  }

  return <section className="ojt-administration" aria-labelledby="ojt-administration-title" aria-live="polite">
    <header className="role-catalog-heading">
      <div>
        <p className="eyebrow">Platform administration</p>
        <h2 id="ojt-administration-title">OJT Configuration &amp; Assignments</h2>
        <p className="role-catalog-copy">Manage effective OJT rules, inspect approved checklists, create employee assignments, and process due refreshers.</p>
      </div>
      <button className="retry-button" type="button" onClick={() => void runProcessing()} disabled={processing || loading}>
        {processing ? 'Processing…' : 'Process due work'}
      </button>
    </header>
    {error && <div className="auth-error" role="alert">{error}</div>}
    {message && <p className="permission-update-message" role="status">{message}</p>}

    <section className="ojt-admin-section">
      <div className="role-catalog-heading"><div><h3>Rule templates</h3><p className="role-catalog-copy">Scoring, due dates, and refresher intervals are frozen into each new assignment.</p></div></div>
      {loading && <div className="role-catalog-state" role="status">Loading rule templates…</div>}
      {!loading && !rules.length && <div className="role-catalog-state">No OJT rules are initialized. Run the documented local initialization procedure after confirming the target database.</div>}
      {!loading && rules.length > 0 && <div className="ojt-admin-table-wrap"><table className="ojt-admin-table">
        <thead><tr><th>Rule</th><th>Designation / checklist</th><th>Duration</th><th>Refresher</th><th>Scoring</th><th>Version / effective</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{rules.map((rule) => <tr key={rule._id}>
          <th scope="row">{rule.ruleName}<small>{rule.ruleCode}</small></th>
          <td>{designationNames[rule.designation] || rule.designation}<small>{rule.checklist?.title || 'Checklist unavailable'}</small></td>
          <td>{rule.assignmentDurationValue} {rule.assignmentDurationUnit.replace('calendar_', '')}</td>
          <td>{rule.refresherIntervalValue} {rule.refresherIntervalUnit.replace('calendar_', '')}</td>
          <td>{rule.scoringRules.map((item) => `${item.response} ${item.points}`).join(' · ')}<small>Pass: {rule.passingPercentage}%</small></td>
          <td>v{rule.version}<small>From {localDate(rule.effectiveFrom)}</small></td>
          <td>{rule.active ? 'Active' : 'Inactive'}</td>
          <td><button className="retry-button" type="button" onClick={() => void changeRuleStatus(rule)}>{rule.active ? 'Deactivate' : 'Activate'}</button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>

    <section className="ojt-admin-section">
      <div><h3>Checklist templates</h3><p className="role-catalog-copy">Approved checklist wording is displayed read-only. Checklist editing and new content approval are not enabled.</p></div>
      {!loading && templates.length > 0 && <div className="ojt-admin-template-list">{templates.map((template) => <article key={template._id}>
        <strong>{template.title}</strong>
        <span>{designationNames[template.designation]} · v{template.version} · {template.status}</span>
        <small>{(template.sections || []).reduce((total, section) => total + section.items.length, 0) + (template.items || []).length} observations · effective from {localDate(template.effectiveFrom)}</small>
      </article>)}</div>}
      {!loading && !templates.length && <div className="role-catalog-state">No checklist templates are available.</div>}
    </section>

    <section className="ojt-admin-section">
      <div><h3>Assign Conversion OJT</h3><p className="role-catalog-copy">The backend derives the checklist from the active rule and the employee’s saved designation. No reviewer identity is assigned here.</p></div>
      <form className="ojt-assignment-form" onSubmit={createAssignment}>
        <label htmlFor="ojt-employee-search">Search active employee account</label>
        <div className="ojt-admin-search-row">
          <input id="ojt-employee-search" value={employeeSearch} maxLength={120} onChange={(event) => setEmployeeSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchEmployees(event) } }} />
          <button className="retry-button" type="button" onClick={() => void searchEmployees()}>Search employees</button>
        </div>
        {employees.length > 0 && <label htmlFor="ojt-employee-choice">Matching employee accounts
          <select id="ojt-employee-choice" value={selectedEmployee?.employeeKey || ''} onChange={(event) => {
            const user = employees.find((entry) => entry.employeeKey === event.target.value) || null
            setSelectedEmployee(user)
            setPreviousAssignmentId('')
          }}>
            <option value="">Select an employee</option>
            {employees.map((employee) => <option value={employee.employeeKey} key={employee.employeeKey}>{employee.displayName} · {employee.employeeKey} · {employee.designation}</option>)}
          </select>
        </label>}
        {selectedEmployee && <p className="role-catalog-copy">Selected: {selectedEmployee.displayName} · {selectedEmployee.designation}</p>}
        <label htmlFor="ojt-assignment-type">Assignment cycle
          <select id="ojt-assignment-type" value={assignmentType} onChange={(event) => { setAssignmentType(event.target.value); setPreviousAssignmentId('') }}>
            <option value="initial">Initial</option>
            <option value="refresher">Refresher</option>
          </select>
        </label>
        {assignmentType === 'refresher' && <label htmlFor="ojt-previous-cycle">Previous successful cycle
          <select id="ojt-previous-cycle" value={previousAssignmentId} onChange={(event) => setPreviousAssignmentId(event.target.value)}>
            <option value="">Select a completed Pass cycle</option>
            {refresherCandidates.map((assignment) => <option value={assignment.id} key={assignment.id}>{localDate(assignment.completedAt)} · {assignment.title}</option>)}
          </select>
        </label>}
        <button className="ojt-save-button" type="submit" disabled={saving || !selectedEmployee}>{saving ? 'Assigning…' : 'Create assignment'}</button>
        <p className="role-catalog-copy">Assignments are due seven calendar days after creation. This action does not assign a reviewer; submission requires an approved reviewer mapping, and Super Admin is not made a reviewer.</p>
      </form>
    </section>

    <section className="ojt-admin-section">
      <div className="role-catalog-heading"><div><h3>Assignment monitoring</h3><p className="role-catalog-copy">Stored assignment dates, status, result, and refresher eligibility.</p></div></div>
      <div className="ojt-admin-filters">
        <input aria-label="Search assignments" placeholder="Employee code or name" value={assignmentSearch} onChange={(event) => { setAssignmentPage(1); setAssignmentSearch(event.target.value) }} />
        <select aria-label="Filter by designation" value={designationFilter} onChange={(event) => { setAssignmentPage(1); setDesignationFilter(event.target.value) }}>
          <option value="">All designations</option><option value="associate">Associate</option><option value="floor_manager">Floor Manager</option>
        </select>
        <select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setAssignmentPage(1); setStatusFilter(event.target.value) }}>
          <option value="">All statuses</option><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="submitted">Submitted</option><option value="returned">Returned</option><option value="completed">Completed</option>
        </select>
      </div>
      {loading && <div className="role-catalog-state" role="status">Loading assignments…</div>}
      {!loading && !assignments.length && <div className="role-catalog-state">No assignments match these filters.</div>}
      {!loading && assignments.length > 0 && <div className="ojt-admin-table-wrap"><table className="ojt-admin-table">
        <thead><tr><th>Employee</th><th>Designation / cycle</th><th>Checklist</th><th>Status</th><th>Assigned / due</th><th>Result / refresher</th></tr></thead>
        <tbody>{assignments.map((assignment) => <tr key={assignment.id}>
          <th scope="row">{assignment.employeeName || 'Name unavailable'}<small>{assignment.employeeKey}</small></th>
          <td>{designationNames[assignment.designation]}<small>{assignment.assignmentType}</small></td>
          <td>{assignment.checklist?.title || 'Legacy assignment'}<small>{assignment.rule?.name || 'No rule snapshot'}</small></td>
          <td>{isOverdue(assignment) ? 'Overdue' : assignment.status.replaceAll('_', ' ')}</td>
          <td>{localDate(assignment.assignedAt)}<small>Due {localDate(assignment.dueAt)}</small></td>
          <td>{assignment.result || 'Pending'}<small>Refresher {localDate(assignment.nextRefresherEligibleAt)}</small></td>
        </tr>)}</tbody>
      </table></div>}
      {!loading && assignmentTotalPages > 1 && <div className="user-pagination">
        <span>Page {assignmentPage} of {assignmentTotalPages}</span>
        <div>
          <button className="retry-button" type="button" disabled={assignmentPage <= 1} onClick={() => setAssignmentPage((current) => current - 1)}>Previous</button>
          <button className="retry-button" type="button" disabled={assignmentPage >= assignmentTotalPages} onClick={() => setAssignmentPage((current) => current + 1)}>Next</button>
        </div>
      </div>}
    </section>
  </section>
}
