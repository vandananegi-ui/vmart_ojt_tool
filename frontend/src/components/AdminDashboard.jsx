import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'

const assignmentMetrics = [
  ['Total OJT assignments', 'total'],
  ['Not started', 'notStarted'],
  ['In progress', 'inProgress'],
  ['Submitted · awaiting review', 'submittedAwaitingReview'],
  ['Awaiting L1 review', 'awaitingL1'],
  ['Awaiting L2 review', 'awaitingL2'],
  ['Completed', 'completed'],
  ['Passed', 'passed'],
  ['Failed', 'failed'],
]

export default function AdminDashboard() {
  const [data, setData] = useState(null)
  const [designation, setDesignation] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await adminApi.getDashboard({ designation })
      if (!result?.assignments || typeof result.activeApplicationAccounts !== 'number') {
        throw new Error('The dashboard response was incomplete.')
      }
      setData(result)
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

  return <section className="admin-dashboard" aria-labelledby="admin-dashboard-title" aria-live="polite">
    <header className="admin-dashboard-heading">
      <div>
        <p className="eyebrow">Platform administration</p>
        <h2 id="admin-dashboard-title">Conversion OJT overview</h2>
        <p className="role-catalog-copy">Live counts from application accounts and standalone MongoDB assignments.</p>
      </div>
      <div className="admin-dashboard-actions">
        <label htmlFor="admin-dashboard-designation">OJT designation
          <select id="admin-dashboard-designation" value={designation} onChange={(event) => { setError(''); setLoading(true); setDesignation(event.target.value) }} disabled={loading}>
            <option value="all">All designations</option>
            <option value="associate">Associate</option>
            <option value="floor_manager">Floor Manager</option>
          </select>
        </label>
        <button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); void load() }} disabled={loading}>Refresh</button>
      </div>
    </header>

    {loading && <div className="role-catalog-state" role="status">Loading dashboard…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); void load() }}>Try again</button></div>}
    {!loading && !error && data && <>
      <div className="admin-dashboard-metrics">
        <article className="admin-metric-card">
          <span>Active application accounts</span>
          <strong>{data.activeApplicationAccounts}</strong>
          <small>This is account status, not an authoritative employee count.</small>
        </article>
        <article className="admin-metric-card admin-metric-unavailable">
          <span>Active employees</span>
          <strong>Not available</strong>
          <small>{data.activeEmployeeCountUnavailableReason}</small>
        </article>
        {assignmentMetrics.map(([label, key]) => <article className="admin-metric-card" key={key}>
          <span>{label}</span>
          <strong>{data.assignments[key]}</strong>
          {key === 'passed' || key === 'failed'
            ? <small>Latest approved assessment result.</small>
            : null}
        </article>)}
        <article className="admin-metric-card">
          <span>Overdue assignments</span>
          <strong>{data.overdueAssignmentCount ?? 'Not available'}</strong>
          <small>{data.overdueTrackingUnavailableReason || 'Open, unsubmitted assignments past their due date.'}</small>
        </article>
      </div>
      {data.assignments.total === 0 && <div className="role-catalog-state">No OJT assignments are recorded yet. Assignment counts will appear here when real assignments exist.</div>}
      <p className="admin-dashboard-note">Zone, region, store, and designation filters are not shown because the current employee/account records do not provide authoritative organisational mappings.</p>
    </>}
  </section>
}
