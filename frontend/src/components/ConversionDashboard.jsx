import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { formatOjtStatus, getOjtNextAction } from '../utils/statusLabels'
import { ActionableErrorBanner, PageHeader, StatusBadge } from './UiFeedback'

function localDate(value) {
  return value ? new Date(value).toLocaleDateString() : 'Not available'
}

export default function ConversionDashboard({ onNavigate }) {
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

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="conversion-dashboard-title" aria-live="polite">
      <PageHeader
        eyebrow={`${data?.employee?.designation || 'Employee'} Workspace`}
        titleId="conversion-dashboard-title"
        title="My Conversion OJT Overview"
        subtitle="See your active checklist, due date, next step, and past completed OJT results at a glance."
        actions={
          onNavigate && (
            <button type="button" className="vm-btn-primary" onClick={() => onNavigate('my-ojt')}>
              <span className="material-symbols-outlined" aria-hidden="true">fact_check</span>
              <span>Open My Conversion OJT</span>
            </button>
          )
        }
      />

      {loading && <div className="vm-card" role="status">Loading your OJT dashboard…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading your dashboard" onRetry={() => void load()} />
      )}

      {!loading && !error && data && (
        <>
          <div className="vm-kpi-strip">
            <article className="vm-kpi-card">
              <span className="vm-kpi-label">Team Member</span>
              <strong className="vm-kpi-value" style={{ fontSize: 22 }}>{data.employee.displayName}</strong>
              <span className="vm-kpi-hint">{data.employee.designation}</span>
            </article>
            <article className="vm-kpi-card tone-info">
              <span className="vm-kpi-label">Pending OJT</span>
              <strong className="vm-kpi-value">{data.pendingAssignments}</strong>
              <span className="vm-kpi-hint">Active checklists to complete</span>
            </article>
            <article className="vm-kpi-card tone-success">
              <span className="vm-kpi-label">Completed Cycles</span>
              <strong className="vm-kpi-value">{data.completedCycles}</strong>
              <span className="vm-kpi-hint">Saved permanently in History</span>
            </article>
            <article className="vm-kpi-card tone-warning">
              <span className="vm-kpi-label">Unread Alerts</span>
              <strong className="vm-kpi-value">{data.unreadNotifications}</strong>
              <span className="vm-kpi-hint">
                {onNavigate && data.unreadNotifications > 0 ? (
                  <button type="button" className="vm-btn vm-btn-ghost" style={{ padding: 0, minHeight: 'auto' }} onClick={() => onNavigate('notifications')}>
                    View alerts →
                  </button>
                ) : 'In-app reminders & feedback'}
              </span>
            </article>
            <article className="vm-kpi-card">
              <span className="vm-kpi-label">Latest Approved Result</span>
              <strong className="vm-kpi-value" style={{ fontSize: 22 }}>
                {data.latestResult?.outcome ? formatOjtStatus(data.latestResult.outcome) : 'Pending'}
              </strong>
              <span className="vm-kpi-hint">
                {data.latestResult
                  ? `${data.latestResult.percentage}% · ${data.latestResult.totalMarks}/${data.latestResult.maxMarks} marks`
                  : 'Shown after reviewer approval'}
              </span>
            </article>
          </div>

          {!data.currentAssignment ? (
            <section className="vm-card" style={{ display: 'grid', gap: 10 }}>
              <h3 style={{ margin: 0 }}>No Active Conversion OJT Right Now</h3>
              <p className="vm-help-text" style={{ margin: 0, fontSize: 15 }}>
                You do not have an open Conversion OJT checklist at the moment. When your administrator assigns one, it will appear here automatically.
              </p>
              {data.lastSuccessfulCompletionAt && (
                <p className="vm-help-text" style={{ margin: 0 }}>
                  Last completed cycle: <strong>{localDate(data.lastSuccessfulCompletionAt)}</strong>
                </p>
              )}
              {data.nextRefresherEligibleAt && (
                <p className="vm-help-text" style={{ margin: 0 }}>
                  Next refresher eligible from: <strong>{localDate(data.nextRefresherEligibleAt)}</strong>
                </p>
              )}
            </section>
          ) : (
            <section className="vm-card" aria-labelledby="current-assignment-title" style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <p className="vm-eyebrow">{data.currentAssignment.assignmentType === 'refresher' ? 'Refresher Cycle' : 'Initial OJT Cycle'}</p>
                  <h3 id="current-assignment-title" style={{ margin: 0, fontSize: 21 }}>{data.currentAssignment.title}</h3>
                </div>
                <StatusBadge
                  status={data.currentAssignment.overdue ? 'overdue' : data.currentAssignment.status}
                  label={data.currentAssignment.overdue ? 'Overdue' : formatOjtStatus(data.currentAssignment.status)}
                />
              </div>

              <div className={data.currentAssignment.status === 'returned' ? 'vm-warning-callout' : 'vm-info-callout'}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  {data.currentAssignment.status === 'returned' ? 'reply' : 'tips_and_updates'}
                </span>
                <div>
                  <strong>What to do next:</strong> {getOjtNextAction(data.currentAssignment.status)}
                </div>
              </div>

              <div className="vm-form-grid">
                <div className="vm-card-muted">
                  <div className="vm-help-text">Assigned On</div>
                  <strong>{localDate(data.currentAssignment.assignedAt)}</strong>
                </div>
                <div className="vm-card-muted">
                  <div className="vm-help-text">Due Date</div>
                  <strong>{localDate(data.currentAssignment.dueAt)}</strong>
                  <div className="vm-help-text">
                    {data.currentAssignment.overdue
                      ? 'Past due date — submit as soon as possible'
                      : `${Math.max(data.currentAssignment.daysRemaining ?? 0, 0)} calendar days left`}
                  </div>
                </div>
                <div className="vm-card-muted">
                  <div className="vm-help-text">Checklist Progress</div>
                  <strong>{data.currentAssignment.completionPercentage}% answered</strong>
                </div>
                <div className="vm-card-muted">
                  <div className="vm-help-text">Final Score &amp; Result</div>
                  <strong>
                    {data.currentAssignment.latestResult
                      ? `${formatOjtStatus(data.currentAssignment.latestResult.outcome)} · ${data.currentAssignment.latestResult.percentage}%`
                      : 'Hidden until all approvals finish'}
                  </strong>
                </div>
              </div>

              {onNavigate && (
                <div>
                  <button type="button" className="vm-btn-primary" onClick={() => onNavigate('my-ojt')}>
                    <span className="material-symbols-outlined" aria-hidden="true">edit_note</span>
                    <span>
                      {data.currentAssignment.status === 'returned'
                        ? 'Review Remarks & Resubmit Checklist'
                        : 'Go to My Conversion OJT Checklist'}
                    </span>
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </section>
  )
}
