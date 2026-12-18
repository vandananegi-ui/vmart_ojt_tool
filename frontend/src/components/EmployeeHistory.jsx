import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { formatOjtStatus } from '../utils/statusLabels'
import { ActionableErrorBanner, PageHeader, StatusBadge } from './UiFeedback'

function localDate(value) {
  return value ? new Date(value).toLocaleString() : 'Not recorded'
}

function responseWording(template, itemKey) {
  const items = [
    ...(template?.sections || []).flatMap((section) => section.items || []),
    ...(template?.items || []),
  ]
  return items.find((item) => item.itemKey === itemKey)?.wording || `Checklist item ${itemKey}`
}

export default function EmployeeHistory() {
  const [assignments, setAssignments] = useState([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await conversionApi.getMyHistory({ page })
      setAssignments(Array.isArray(result.assignments) ? result.assignments : [])
      setTotalPages(result.totalPages || 0)
    } catch (cause) {
      setError(cause.message || 'Your OJT history could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="employee-history-title" aria-live="polite">
      <PageHeader
        eyebrow="Personal OJT Record"
        titleId="employee-history-title"
        title="Conversion OJT History"
        subtitle="Inspect your past OJT cycles, submitted answers, reviewer remarks, and approved Pass/Fail scores."
      />

      {loading && <div className="vm-card" role="status">Loading your OJT history…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading your OJT history" onRetry={() => void load()} />
      )}
      {!loading && !error && !assignments.length && (
        <div className="vm-card">No past Conversion OJT records are available yet.</div>
      )}

      {!loading && !error && assignments.length > 0 && <div className="employee-history-list">
        {assignments.map((assignment) => <details className="vm-details-card" key={assignment.id}>
          <summary>
            <div>
              <strong>{assignment.title}</strong>
              <div className="vm-help-text">
                {assignment.assignmentType === 'refresher' ? 'Refresher Cycle' : 'Initial Cycle'} · Assigned {localDate(assignment.assignedAt)}
              </div>
            </div>
            <StatusBadge status={assignment.status} label={formatOjtStatus(assignment.status)} />
          </summary>
          <div className="vm-details-body">
            <div className="vm-form-grid">
              <div className="vm-card-muted">
                <div className="vm-help-text">Due Date</div>
                <strong>{localDate(assignment.dueAt)}</strong>
              </div>
              <div className="vm-card-muted">
                <div className="vm-help-text">Completed On</div>
                <strong>{localDate(assignment.completedAt)}</strong>
              </div>
              <div className="vm-card-muted">
                <div className="vm-help-text">Final Outcome</div>
                <strong>{assignment.latestResult?.outcome ? formatOjtStatus(assignment.latestResult.outcome) : 'Pending approval'}</strong>
              </div>
              <div className="vm-card-muted">
                <div className="vm-help-text">Score</div>
                <strong>
                  {assignment.latestResult
                    ? `${assignment.latestResult.percentage}% (${assignment.latestResult.totalMarks}/${assignment.latestResult.maxMarks})`
                    : 'Not available yet'}
                </strong>
              </div>
            </div>

            {!assignment.attempts.length && (
              <p className="vm-help-text" style={{ margin: 0 }}>No submission attempts are recorded for this cycle yet.</p>
            )}

            {assignment.attempts.map((attempt) => <section className="history-attempt" key={`${assignment.id}-${attempt.attemptNumber}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Attempt {attempt.attemptNumber} · {formatOjtStatus(attempt.status)}</h3>
                <span className="vm-help-text">Submitted {localDate(attempt.submittedAt)}</span>
              </div>
              {attempt.assessmentResult && (
                <div className="vm-info-callout" style={{ padding: '10px 12px', fontSize: 13 }}>
                  <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
                  <span>
                    <strong>Result:</strong> {formatOjtStatus(attempt.assessmentResult.outcome)} ({attempt.assessmentResult.percentage}%)
                  </span>
                </div>
              )}
              <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8, fontSize: 14 }}>
                {attempt.responseSnapshot.map((entry) => (
                  <li key={entry.itemKey}>
                    <strong>{responseWording(assignment.checklist, entry.itemKey)}</strong>
                    <div className="vm-help-text">Rating: <strong>{entry.rating}</strong></div>
                    {entry.remarks && <div className="vm-help-text">Your note: {entry.remarks}</div>}
                    {(entry.reviewerRemarks || []).map((remark) => (
                      <div className="vm-help-text" key={`${remark.level}-${remark.occurredAt}`}>
                        <strong>{remark.level} Reviewer:</strong> {remark.comment}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
              {(attempt.reviews || []).length > 0 && (
                <div style={{ display: 'grid', gap: 6, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                  <h4 style={{ margin: 0, fontSize: 14 }}>Review Decisions</h4>
                  {attempt.reviews.map((review) => (
                    <p key={`${review.reviewerEmployeeKey}-${review.occurredAt}`} style={{ margin: 0, fontSize: 13 }}>
                      <StatusBadge status={review.decision} label={formatOjtStatus(review.decision)} />{' '}
                      by <strong>{review.reviewerEmployeeKey}</strong> on {localDate(review.occurredAt)}
                      {review.comment && ` — “${review.comment}”`}
                    </p>
                  ))}
                </div>
              )}
            </section>)}
          </div>
        </details>)}
      </div>}

      {!loading && !error && assignments.length > 0 && totalPages > 1 && <div className="user-pagination">
        <span>Page {page} of {totalPages}</span>
        <div>
          <button className="retry-button" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
          <button className="retry-button" type="button" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
        </div>
      </div>}
    </section>
  )
}
