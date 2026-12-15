import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

function localDate(value) {
  return value ? new Date(value).toLocaleDateString() : 'Not available'
}

function readableStatus(value) {
  return value?.replaceAll('_', ' ') || 'Assigned'
}

export default function ConversionDashboard() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await conversionApi.getMyDashboard())
    } catch (cause) {
      setError(cause.message || 'Your OJT dashboard could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  return <section className="conversion-dashboard" aria-labelledby="conversion-dashboard-title" aria-live="polite">
    <header className="conversion-dashboard-heading">
      <div>
        <p className="eyebrow">{data?.employee?.designation || 'Employee'} workspace</p>
        <h2 id="conversion-dashboard-title">Conversion OJT Dashboard</h2>
        <p className="role-catalog-copy">Your assigned checklist, due date, progress, and completed OJT cycles.</p>
      </div>
    </header>

    {loading && <div className="role-catalog-state" role="status">Loading dashboard…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && data && <>
      <div className="conversion-dashboard-metrics">
        <article className="dashboard-metric-card"><span>Employee</span><strong>{data.employee.displayName}</strong><small>{data.employee.designation}</small></article>
        <article className="dashboard-metric-card"><span>Pending assignments</span><strong>{data.pendingAssignments}</strong><small>Based on your account records</small></article>
        <article className="dashboard-metric-card"><span>Completed cycles</span><strong>{data.completedCycles}</strong><small>Retained OJT history</small></article>
        <article className="dashboard-metric-card"><span>Unread notifications</span><strong>{data.unreadNotifications}</strong><small>Application notifications only</small></article>
        <article className="dashboard-metric-card"><span>Latest completed result</span><strong>{data.latestResult?.outcome || 'Not available'}</strong><small>{data.latestResult ? `${data.latestResult.percentage}% · ${data.latestResult.totalMarks}/${data.latestResult.maxMarks}` : 'Available after approval'}</small></article>
      </div>

      {!data.currentAssignment
        ? <section className="dashboard-report-card">
          <h3>No current Conversion OJT</h3>
          <p className="role-catalog-copy">No Conversion OJT has been assigned to you yet. Your assignment will appear here once it is created.</p>
          {data.lastSuccessfulCompletionAt && <p className="role-catalog-copy">Last successful completion: {localDate(data.lastSuccessfulCompletionAt)}.</p>}
          {data.nextRefresherEligibleAt && <p className="role-catalog-copy">Next refresher eligibility date: {localDate(data.nextRefresherEligibleAt)}.</p>}
        </section>
        : <section className="dashboard-report-card" aria-labelledby="current-assignment-title">
          <div className="dashboard-report-heading">
            <div><p className="eyebrow">{data.currentAssignment.assignmentType === 'refresher' ? 'Refresher cycle' : 'Initial cycle'}</p><h3 id="current-assignment-title">{data.currentAssignment.title}</h3></div>
            <span className="role-chip">{readableStatus(data.currentAssignment.status)}</span>
          </div>
          <dl className="ojt-dashboard-details">
            <div><dt>Assigned</dt><dd>{localDate(data.currentAssignment.assignedAt)}</dd></div>
            <div><dt>Due date</dt><dd>{localDate(data.currentAssignment.dueAt)}</dd></div>
            <div><dt>Time remaining</dt><dd>{data.currentAssignment.overdue ? 'Overdue' : `${Math.max(data.currentAssignment.daysRemaining ?? 0, 0)} calendar days`}</dd></div>
            <div><dt>Checklist progress</dt><dd>{data.currentAssignment.completionPercentage}%</dd></div>
            <div><dt>Review status</dt><dd>{data.currentAssignment.reviewLevel ? `Awaiting ${data.currentAssignment.reviewLevel} review` : readableStatus(data.currentAssignment.status)}</dd></div>
            <div><dt>Latest result</dt><dd>{data.currentAssignment.latestResult
              ? `${data.currentAssignment.latestResult.outcome} · ${data.currentAssignment.latestResult.percentage}%`
              : 'Not available yet'}</dd></div>
          </dl>
          <p className="role-catalog-copy">The final result is calculated by the backend and is available only after the required review workflow is complete.</p>
        </section>}
    </>}
  </section>
}
