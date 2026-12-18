import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import ConversionKpiPanel from './ConversionKpiPanel'
import { ActionableErrorBanner, PageHeader, StatusBadge, SuccessBanner } from './UiFeedback'

const assignmentMetrics = [
  ['Total OJT Cycles', 'total', ''],
  ['Not Started', 'notStarted', ''],
  ['In Progress', 'inProgress', 'tone-info'],
  ['Waiting for Review', 'submittedAwaitingReview', 'tone-warning'],
  ['Waiting at L1', 'awaitingL1', 'tone-warning'],
  ['Approved & Finished', 'completed', 'tone-success'],
  ['Passed (80%+)', 'passed', 'tone-success'],
  ['Failed (<80%)', 'failed', 'tone-danger'],
]

export default function AdminDashboard({ onNavigate }) {
  const [data, setData] = useState(null)
  const [exceptions, setExceptions] = useState([])
  const [reconcileMsg, setReconcileMsg] = useState('')
  const [reconciling, setReconciling] = useState(false)
  const [designation, setDesignation] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [result, exceptionsResult] = await Promise.all([
        adminApi.getDashboard({ designation }),
        adminApi.getReviewerExceptions().catch(() => ({ items: [] })),
      ])
      if (!result?.assignments || typeof result.activeApplicationAccounts !== 'number') {
        throw new Error('The dashboard response was incomplete.')
      }
      setData(result)
      setExceptions(exceptionsResult.items || [])
      setError('')
    } catch (cause) {
      setError(cause.message || 'Dashboard data could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [designation])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  async function handleReconcileExceptions() {
    setReconciling(true)
    setReconcileMsg('')
    try {
      const res = await adminApi.reconcileReviewerExceptions()
      setReconcileMsg(`Checked ${res.reconciledStores} store(s): routed ${res.resolved} pending submission(s) to eligible reviewers.`)
      await load()
    } catch (cause) {
      setError(cause.message || 'Could not reconcile reviewer exceptions.')
    } finally {
      setReconciling(false)
    }
  }

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="admin-dashboard-title" aria-live="polite">
      <PageHeader
        eyebrow="Super Admin Command Center"
        titleId="admin-dashboard-title"
        title="Conversion OJT Overview"
        subtitle="Track active logins, OJT checklist progress, store compliance, and overdue cycles across V-Mart."
        actions={
          <>
            <select
              id="admin-dashboard-designation"
              className="vm-select"
              style={{ width: 'auto', minWidth: 170 }}
              aria-label="Filter dashboard by role"
              value={designation}
              onChange={(event) => { setError(''); setLoading(true); setDesignation(event.target.value) }}
              disabled={loading}
            >
              <option value="all">All OJT roles</option>
              <option value="associate">Associate</option>
              <option value="floor_manager">Floor Manager</option>
            </select>
            <button
              className="vm-btn"
              type="button"
              onClick={() => { setError(''); setLoading(true); void load() }}
              disabled={loading}
            >
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {onNavigate && (
        <div className="vm-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <strong>Common Admin Actions</strong>
            <div className="vm-help-text">Jump directly to creating employee logins, managing role access, or assigning OJT checklists.</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="vm-btn-primary" onClick={() => onNavigate('super-admin')}>
              <span className="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>
              <span>People, Roles &amp; Permissions</span>
            </button>
            <button type="button" className="vm-btn" onClick={() => onNavigate('ojt-admin')}>
              <span className="material-symbols-outlined" aria-hidden="true">assignment_add</span>
              <span>Assign OJT Checklists</span>
            </button>
            <button type="button" className="vm-btn" onClick={() => onNavigate('audit-history')}>
              <span className="material-symbols-outlined" aria-hidden="true">history</span>
              <span>View Audit Log</span>
            </button>
          </div>
        </div>
      )}

      {loading && <div className="vm-card" role="status">Loading overview metrics…</div>}
      {!loading && error && (
        <ActionableErrorBanner
          error={error}
          context="loading the admin overview"
          onRetry={() => { setError(''); setLoading(true); void load() }}
        />
      )}

      <SuccessBanner message={reconcileMsg} onDismiss={() => setReconcileMsg('')} />

      {!loading && !error && exceptions.length > 0 && (
        <div className="vm-card" style={{ display: 'grid', gap: 12 }} aria-label="Reviewer Configuration Exceptions">
          <div className="vm-warning-callout" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className="material-symbols-outlined" aria-hidden="true">warning</span>
              <span>
                <strong>{exceptions.length} submitted OJT checklist{exceptions.length === 1 ? ' is' : 's are'} awaiting store reviewer configuration.</strong>{' '}
                Assign an active Store Manager / ASM for the store in Employee Management, then re-route.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {onNavigate && (
                <button type="button" className="vm-btn" onClick={() => onNavigate('super-admin')}>
                  Configure Store Reviewers
                </button>
              )}
              <button type="button" className="vm-btn-primary" disabled={reconciling} onClick={handleReconcileExceptions}>
                {reconciling ? 'Routing…' : 'Reconcile Pending Submissions'}
              </button>
            </div>
          </div>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role</th>
                  <th>Store</th>
                  <th>Submitted</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {exceptions.slice(0, 10).map((item) => (
                  <tr key={item.assignmentId}>
                    <td>
                      <strong>{item.displayName}</strong>
                      <div><span className="vm-mono-code">{item.employeeKey}</span></div>
                    </td>
                    <td>{item.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'}</td>
                    <td>{item.storeKey || 'Unassigned'}</td>
                    <td className="vm-help-text">{item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '—'}</td>
                    <td><StatusBadge status="submitted" label={item.reasonCode === 'missing_home_store' ? 'Missing store' : 'No store reviewer'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && !error && data && (
        <>
          <div className="vm-kpi-strip">
            <article className="vm-kpi-card">
              <span className="vm-kpi-label">Active Login Accounts</span>
              <strong className="vm-kpi-value">{data.activeApplicationAccounts}</strong>
              <span className="vm-kpi-hint">Provisioned app accounts currently enabled</span>
            </article>
            <article className="vm-kpi-card tone-danger">
              <span className="vm-kpi-label">Overdue Checklists</span>
              <strong className="vm-kpi-value">{data.overdueAssignmentCount ?? '—'}</strong>
              <span className="vm-kpi-hint">Unsubmitted cycles past their 7-day due date</span>
            </article>
            {assignmentMetrics.map(([label, key, tone]) => (
              <article className={`vm-kpi-card ${tone}`} key={key}>
                <span className="vm-kpi-label">{label}</span>
                <strong className="vm-kpi-value">{data.assignments[key]}</strong>
                {(key === 'passed' || key === 'failed') && (
                  <span className="vm-kpi-hint">Based on completed &amp; approved cycles</span>
                )}
              </article>
            ))}
          </div>

          {data.assignments.total === 0 && (
            <div className="vm-info-callout">
              <span className="material-symbols-outlined" aria-hidden="true">info</span>
              <span>No OJT assignments have been created yet. Open <strong>Assign OJT Checklists</strong> to start your first cycle.</span>
            </div>
          )}
        </>
      )}

      <ConversionKpiPanel title="Pan-India Conversion OJT Analytics" />
    </section>
  )
}
