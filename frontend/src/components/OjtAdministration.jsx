import { useCallback, useEffect, useMemo, useState } from 'react'
import { adminApi } from '../services/api'
import { formatOjtStatus } from '../utils/statusLabels'
import { ActionableErrorBanner, PageHeader, StatusBadge, StepProgressRail, SuccessBanner } from './UiFeedback'

const designationNames = { associate: 'Associate', floor_manager: 'Floor Manager' }

function localDate(value) {
  return value ? new Date(value).toLocaleDateString() : 'Not set'
}

function isOverdue(assignment) {
  return assignment.overdue === true
}

function mapDesignationToRuleKey(designation) {
  const lower = String(designation || '').trim().toLowerCase()
  if (lower === 'associate') return 'associate'
  if (lower === 'floor manager' || lower === 'floor_manager') return 'floor_manager'
  return ''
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
  const [employeesSearched, setEmployeesSearched] = useState(false)
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [assignmentType, setAssignmentType] = useState('initial')
  const [previousAssignmentId, setPreviousAssignmentId] = useState('')

  const [loading, setLoading] = useState(true)
  const [searchingEmployees, setSearchingEmployees] = useState(false)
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

  const refresherCandidates = useMemo(() => assignments.filter((assignment) => (
    assignment.employeeKey === selectedEmployee?.employeeKey
    && assignment.status === 'completed'
    && assignment.result === 'Pass'
  )), [assignments, selectedEmployee])

  const matchedRule = useMemo(() => {
    if (!selectedEmployee) return null
    const ruleDesignation = mapDesignationToRuleKey(selectedEmployee.designation)
    return rules.find((r) => r.active && r.designation === ruleDesignation) || null
  }, [rules, selectedEmployee])

  async function searchEmployees(event) {
    event?.preventDefault()
    setError('')
    setSearchingEmployees(true)
    try {
      const result = await adminApi.searchUsers({ search: employeeSearch.trim(), status: 'active', page: 1, limit: 25 })
      setEmployees(Array.isArray(result.items) ? result.items : [])
      setEmployeesSearched(true)
      setSelectedEmployee(null)
      setPreviousAssignmentId('')
    } catch (cause) {
      setError(cause.message || 'Employee accounts could not be searched.')
    } finally {
      setSearchingEmployees(false)
    }
  }

  async function createAssignment(event) {
    event.preventDefault()
    if (!selectedEmployee) {
      setError('Step 1 is incomplete: Search for and click an active employee first.')
      return
    }
    if (assignmentType === 'refresher' && !previousAssignmentId) {
      setError('Step 2 is incomplete: Choose the completed Pass cycle for this refresher.')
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
      setMessage(`Assigned "${result.assignment.checklist.title}" to ${result.assignment.employeeName || result.assignment.employeeKey}. Due in 7 calendar days.`)
      setSelectedEmployee(null)
      setPreviousAssignmentId('')
      setEmployees([])
      setEmployeesSearched(false)
      await load()
    } catch (cause) {
      setError(cause.message || 'The OJT assignment could not be created.')
    } finally {
      setSaving(false)
    }
  }

  async function changeRuleStatus(rule) {
    const action = rule.active ? 'deactivate' : 'activate'
    if (!window.confirm(`${action[0].toUpperCase()}${action.slice(1)} rule "${rule.ruleName}"? Existing assignments keep their saved rules.`)) return
    setError('')
    setMessage('')
    try {
      await adminApi.setOjtRuleStatus(rule._id, !rule.active)
      setMessage(`Rule "${rule.ruleName}" ${action}d.`)
      await load()
    } catch (cause) {
      setError(cause.message || `The rule could not be ${action}d.`)
    }
  }

  async function runProcessing() {
    if (!window.confirm('Run due-date and 3-month refresher processing now? Eligible refreshers and reminder notifications will be created.')) return
    setProcessing(true)
    setError('')
    setMessage('')
    try {
      const result = await adminApi.runOjtProcessing()
      setMessage(`Done! Created ${result.refresherAssignmentsCreated} due refresher assignment(s) and checked ${result.dueNotificationsEvaluated} reminder event(s).`)
      await load()
    } catch (cause) {
      setError(cause.message || 'Scheduled OJT processing could not be completed.')
    } finally {
      setProcessing(false)
    }
  }

  const wizardStep = !selectedEmployee
    ? 1
    : (assignmentType === 'refresher' && !previousAssignmentId)
      ? 2
      : 3

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="ojt-administration-title" aria-live="polite">
      <PageHeader
        eyebrow="OJT Cycle & Rule Management"
        titleId="ojt-administration-title"
        title="Assign OJT Checklists & Manage Rules"
        subtitle="Interactively assign Conversion OJT checklists to employees, manage active rules, process due refreshers, and track completion."
        actions={
          <button className="vm-btn" type="button" onClick={() => void runProcessing()} disabled={processing || loading}>
            <span className="material-symbols-outlined" aria-hidden="true">schedule_send</span>
            <span>{processing ? 'Processing due cycles…' : 'Check & Send Due Refreshers'}</span>
          </button>
        }
      />

      <ActionableErrorBanner error={error} context="OJT assignment workflow" onRetry={() => void load()} onDismiss={() => setError('')} />
      <SuccessBanner message={message} onDismiss={() => setMessage('')} />

      {/* Interactive 3-step Assignment Builder */}
      <section className="vm-card" style={{ display: 'grid', gap: 18 }}>
        <div className="vm-card-head" style={{ marginBottom: 0 }}>
          <div>
            <p className="vm-eyebrow" style={{ marginBottom: 2 }}>Interactive Assignment Workflow</p>
            <h3>Assign Conversion OJT to an Employee</h3>
            <p>Follow the 3 steps below. The matching checklist and 7-day due date are picked automatically from the employee’s job role.</p>
          </div>
        </div>

        <StepProgressRail
          currentStep={wizardStep}
          steps={[
            { title: '1. Select Employee', subtitle: selectedEmployee ? selectedEmployee.displayName : 'Search active staff' },
            { title: '2. Cycle & Rule Preview', subtitle: matchedRule ? matchedRule.ruleName : 'Initial or Refresher' },
            { title: '3. Assign & Lock Snapshot', subtitle: '7-day due date created' },
          ]}
        />

        <form onSubmit={createAssignment} style={{ display: 'grid', gap: 16 }}>
          {/* Step 1 */}
          <div className="vm-card-muted" style={{ display: 'grid', gap: 12 }}>
            <label htmlFor="ojt-employee-search" style={{ fontWeight: 700, fontSize: 14 }}>
              Step 1: Search for an active Associate or Floor Manager
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input
                id="ojt-employee-search"
                className="vm-input"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="Type employee name or code (leave blank to see all active accounts)"
                value={employeeSearch}
                maxLength={120}
                onChange={(event) => setEmployeeSearch(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchEmployees(event) } }}
              />
              <button className="vm-btn-primary" type="button" onClick={() => void searchEmployees()} disabled={searchingEmployees}>
                <span className="material-symbols-outlined" aria-hidden="true">person_search</span>
                <span>{searchingEmployees ? 'Searching…' : 'Find Employees'}</span>
              </button>
            </div>

            {employeesSearched && employees.length === 0 && (
              <div className="vm-warning-callout">
                <span className="material-symbols-outlined" aria-hidden="true">info</span>
                <span>No active employee accounts matched. Make sure the employee account is created and active in <strong>Employee Management</strong> first.</span>
              </div>
            )}

            {employees.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
                {employees.map((emp) => {
                  const isSelected = selectedEmployee?.employeeKey === emp.employeeKey
                  const eligibleRole = Boolean(mapDesignationToRuleKey(emp.designation))
                  return (
                    <button
                      type="button"
                      key={emp.employeeKey}
                      onClick={() => { setSelectedEmployee(emp); setPreviousAssignmentId(''); setError('') }}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: isSelected ? '2px solid var(--primary)' : '1px solid var(--border-strong)',
                        background: isSelected ? 'var(--primary-tint)' : 'var(--bg-surface)',
                        display: 'grid',
                        gap: 3,
                      }}
                    >
                      <strong>{emp.displayName || emp.employeeKey}</strong>
                      <span className="vm-mono-code" style={{ width: 'fit-content' }}>{emp.employeeKey}</span>
                      <small style={{ color: eligibleRole ? 'var(--muted)' : 'var(--danger-ink)' }}>
                        {emp.designation || 'No designation'}
                        {!eligibleRole && ' (No OJT checklist for this role)'}
                      </small>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Step 2 */}
          {selectedEmployee && (
            <div className="vm-card-muted" style={{ display: 'grid', gap: 12 }}>
              <strong style={{ fontSize: 14 }}>
                Step 2: Choose Assignment Cycle &amp; Confirm Checklist Snapshot for {selectedEmployee.displayName}
              </strong>

              {!selectedEmployee.hasPassword && (
                <div className="vm-warning-callout">
                  <span className="material-symbols-outlined" aria-hidden="true">lock_clock</span>
                  <span>
                    <strong>Heads up:</strong> This employee has not set their password yet. Issue a setup link in <strong>Employee Management</strong> if assignment is blocked.
                  </span>
                </div>
              )}

              {matchedRule ? (
                <div className="vm-info-callout">
                  <span className="material-symbols-outlined" aria-hidden="true">fact_check</span>
                  <div>
                    <strong>Checklist that will be locked in:</strong> {matchedRule.checklist?.title || matchedRule.ruleName} (v{matchedRule.version})<br />
                    <span style={{ fontSize: 13 }}>
                      Due in <strong>{matchedRule.assignmentDurationValue} days</strong> · Pass threshold <strong>{matchedRule.passingPercentage}%</strong> · Next refresher after <strong>{matchedRule.refresherIntervalValue} months</strong>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="vm-warning-callout">
                  <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                  <span>
                    No active OJT rule found for designation <strong>{selectedEmployee.designation}</strong>. Only Associates and Floor Managers receive OJT checklists.
                  </span>
                </div>
              )}

              <div className="vm-form-grid">
                <div className="vm-field">
                  <label htmlFor="ojt-assignment-type">Cycle Type</label>
                  <select
                    id="ojt-assignment-type"
                    className="vm-select"
                    value={assignmentType}
                    onChange={(event) => { setAssignmentType(event.target.value); setPreviousAssignmentId('') }}
                  >
                    <option value="initial">Initial OJT (First-time / new conversion cycle)</option>
                    <option value="refresher">Refresher OJT (3+ months after previous Pass)</option>
                  </select>
                </div>

                {assignmentType === 'refresher' && (
                  <div className="vm-field">
                    <label htmlFor="ojt-previous-cycle">Previous Approved Pass Cycle</label>
                    <select
                      id="ojt-previous-cycle"
                      className="vm-select"
                      value={previousAssignmentId}
                      onChange={(event) => setPreviousAssignmentId(event.target.value)}
                    >
                      <option value="">Choose a completed Pass cycle…</option>
                      {refresherCandidates.map((assignment) => (
                        <option value={assignment.id} key={assignment.id}>
                          {localDate(assignment.completedAt)} · {assignment.checklist?.title || 'Conversion OJT'}
                        </option>
                      ))}
                    </select>
                    {refresherCandidates.length === 0 && (
                      <small style={{ color: 'var(--danger-ink)' }}>No completed Pass cycles found in the current view for this employee.</small>
                    )}
                  </div>
                )}
              </div>

              <div>
                <button className="vm-btn-primary" type="submit" disabled={saving || !matchedRule}>
                  <span className="material-symbols-outlined" aria-hidden="true">assignment_add</span>
                  <span>{saving ? 'Assigning checklist…' : 'Assign Conversion OJT Now'}</span>
                </button>
              </div>
            </div>
          )}
        </form>
      </section>

      {/* Active Rules & Templates */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 18 }}>
        <section className="vm-card" style={{ display: 'grid', gap: 12 }}>
          <div className="vm-card-head" style={{ marginBottom: 0 }}>
            <div>
              <h3>Active OJT Rules</h3>
              <p>Scoring, 7-day due dates, and 3-month refresher intervals are locked into every new assignment.</p>
            </div>
          </div>
          {loading && <div role="status">Loading rules…</div>}
          {!loading && !rules.length && <div className="vm-card-muted">No OJT rules are initialized yet.</div>}
          {!loading && rules.length > 0 && (
            <div style={{ display: 'grid', gap: 10 }}>
              {rules.map((rule) => (
                <article key={rule._id} className="vm-card-muted" style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong>{rule.ruleName}</strong>
                      <div className="vm-help-text">
                        {designationNames[rule.designation] || rule.designation} · v{rule.version} · {rule.checklist?.title || 'Checklist linked'}
                      </div>
                    </div>
                    <StatusBadge status={rule.active ? 'active' : 'inactive'} label={rule.active ? 'Active' : 'Inactive'} />
                  </div>
                  <div className="vm-help-text">
                    Due: <strong>{rule.assignmentDurationValue} days</strong> · Refresher: <strong>{rule.refresherIntervalValue} months</strong> · Pass: <strong>{rule.passingPercentage}%</strong>
                  </div>
                  <div>
                    <button className="vm-btn" type="button" onClick={() => void changeRuleStatus(rule)}>
                      {rule.active ? 'Deactivate Rule' : 'Activate Rule'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="vm-card" style={{ display: 'grid', gap: 12 }}>
          <div className="vm-card-head" style={{ marginBottom: 0 }}>
            <div>
              <h3>Available Checklist Versions</h3>
              <p>Snapshot templates available for Associate and Floor Manager OJT cycles.</p>
            </div>
          </div>
          {!loading && !templates.length && <div className="vm-card-muted">No checklist templates found.</div>}
          {!loading && templates.length > 0 && (
            <div style={{ display: 'grid', gap: 10 }}>
              {templates.map((template) => (
                <article key={template._id || template.code} className="vm-card-muted" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <strong>{template.title}</strong>
                    <div className="vm-help-text">
                      {designationNames[template.designation] || template.designation} · v{template.version} ·{' '}
                      {(template.sections || []).reduce((total, section) => total + section.items.length, 0) + (template.items || []).length} observations
                    </div>
                  </div>
                  <StatusBadge status={template.status} />
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Monitoring Table */}
      <section className="vm-card" style={{ display: 'grid', gap: 14 }}>
        <div className="vm-card-head" style={{ marginBottom: 0 }}>
          <div>
            <h3>Track Assigned OJT Cycles</h3>
            <p>Monitor due dates, overdue alerts, review progress, and next refresher eligibility.</p>
          </div>
        </div>

        <div className="vm-form-grid">
          <div className="vm-field">
            <label htmlFor="mon-search">Search Employee</label>
            <input
              id="mon-search"
              className="vm-input"
              placeholder="Employee code or name"
              value={assignmentSearch}
              onChange={(event) => { setAssignmentPage(1); setAssignmentSearch(event.target.value) }}
            />
          </div>
          <div className="vm-field">
            <label htmlFor="mon-desig">Job Role</label>
            <select
              id="mon-desig"
              className="vm-select"
              value={designationFilter}
              onChange={(event) => { setAssignmentPage(1); setDesignationFilter(event.target.value) }}
            >
              <option value="">All roles</option>
              <option value="associate">Associate</option>
              <option value="floor_manager">Floor Manager</option>
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="mon-status">Progress Status</label>
            <select
              id="mon-status"
              className="vm-select"
              value={statusFilter}
              onChange={(event) => { setAssignmentPage(1); setStatusFilter(event.target.value) }}
            >
              <option value="">All statuses</option>
              <option value="assigned">Not Started</option>
              <option value="in_progress">In Progress</option>
              <option value="submitted">Submitted for Review</option>
              <option value="returned">Returned for Correction</option>
              <option value="completed">Approved / Completed</option>
            </select>
          </div>
        </div>

        {loading && <div role="status">Loading OJT assignments…</div>}
        {!loading && !assignments.length && (
          <div className="vm-card-muted">No assignments match your current filters.</div>
        )}
        {!loading && assignments.length > 0 && (
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role &amp; Cycle</th>
                  <th>Checklist</th>
                  <th>Status</th>
                  <th>Dates</th>
                  <th>Outcome &amp; Refresher</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((assignment) => (
                  <tr key={assignment.id} style={isOverdue(assignment) ? { background: 'var(--danger-bg)' } : undefined}>
                    <td>
                      <strong>{assignment.employeeName || 'Name unavailable'}</strong>
                      <div><span className="vm-mono-code">{assignment.employeeKey}</span></div>
                    </td>
                    <td>
                      <div>{designationNames[assignment.designation] || assignment.designation}</div>
                      <span className="vm-help-text" style={{ textTransform: 'capitalize' }}>{assignment.assignmentType}</span>
                    </td>
                    <td>
                      <div>{assignment.checklist?.title || 'Legacy assignment'}</div>
                      <span className="vm-help-text">{assignment.rule?.name || 'Standard rule'}</span>
                    </td>
                    <td>
                      <StatusBadge
                        status={isOverdue(assignment) ? 'overdue' : assignment.status}
                        label={isOverdue(assignment) ? 'Overdue' : formatOjtStatus(assignment.status)}
                      />
                    </td>
                    <td className="vm-help-text">
                      <div>Assigned: {localDate(assignment.assignedAt)}</div>
                      <div>Due: <strong>{localDate(assignment.dueAt)}</strong></div>
                    </td>
                    <td>
                      {assignment.result ? <StatusBadge status={assignment.result} /> : <span className="vm-help-text">Pending review</span>}
                      <div className="vm-help-text">Refresher: {localDate(assignment.nextRefresherEligibleAt)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && assignmentTotalPages > 1 && (
          <div className="user-pagination">
            <span>Page {assignmentPage} of {assignmentTotalPages}</span>
            <div>
              <button className="retry-button" type="button" disabled={assignmentPage <= 1} onClick={() => setAssignmentPage((current) => current - 1)}>Previous</button>
              <button className="retry-button" type="button" disabled={assignmentPage >= assignmentTotalPages} onClick={() => setAssignmentPage((current) => current + 1)}>Next</button>
            </div>
          </div>
        )}
      </section>
    </section>
  )
}
