import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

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

  return <section className="employee-history" aria-labelledby="employee-history-title" aria-live="polite">
    <header className="role-catalog-heading">
      <div>
        <p className="eyebrow">Employee workspace</p>
        <h2 id="employee-history-title">Conversion OJT History</h2>
        <p className="role-catalog-copy">Previous assignments, submissions, results, and review remarks. Historical records are read-only.</p>
      </div>
    </header>
    {loading && <div className="role-catalog-state" role="status">Loading your OJT history…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && !assignments.length && <div className="role-catalog-state">No Conversion OJT history is available yet.</div>}
    {!loading && !error && assignments.length > 0 && <div className="employee-history-list">
      {assignments.map((assignment) => <details className="employee-history-card" key={assignment.id}>
        <summary>
          <span>
            <strong>{assignment.title}</strong>
            <small>{assignment.assignmentType === 'refresher' ? 'Refresher' : 'Initial'} · Assigned {localDate(assignment.assignedAt)}</small>
          </span>
          <span className="role-chip">{assignment.status.replaceAll('_', ' ')}</span>
        </summary>
        <dl className="ojt-dashboard-details">
          <div><dt>Due date</dt><dd>{localDate(assignment.dueAt)}</dd></div>
          <div><dt>Completed</dt><dd>{localDate(assignment.completedAt)}</dd></div>
          <div><dt>Result</dt><dd>{assignment.latestResult?.outcome || 'Not available'}</dd></div>
          <div><dt>Score</dt><dd>{assignment.latestResult ? `${assignment.latestResult.percentage}% (${assignment.latestResult.totalMarks}/${assignment.latestResult.maxMarks})` : 'Not available'}</dd></div>
        </dl>
        {!assignment.attempts.length && <p className="role-catalog-copy">No submission attempts are recorded for this cycle.</p>}
        {assignment.attempts.map((attempt) => <section className="history-attempt" key={`${assignment.id}-${attempt.attemptNumber}`}>
          <h3>Attempt {attempt.attemptNumber} · {attempt.status}</h3>
          <p className="role-catalog-copy">Submitted {localDate(attempt.submittedAt)}</p>
          {attempt.assessmentResult && <p className="role-catalog-copy">Result: {attempt.assessmentResult.outcome}, {attempt.assessmentResult.percentage}%.</p>}
          <ul className="history-response-list">
            {attempt.responseSnapshot.map((entry) => <li key={entry.itemKey}>
              <strong>{responseWording(assignment.checklist, entry.itemKey)}</strong>
              <span>Rating: {entry.rating}</span>
              {entry.remarks && <span>Employee remarks: {entry.remarks}</span>}
              {(entry.reviewerRemarks || []).map((remark) => <span key={`${remark.level}-${remark.occurredAt}`}>{remark.level} reviewer: {remark.comment}</span>)}
            </li>)}
          </ul>
          {(attempt.reviews || []).length > 0 && <div className="history-review-list">
            <h4>Review decisions</h4>
            {attempt.reviews.map((review) => <p key={`${review.reviewerEmployeeKey}-${review.occurredAt}`}>
              {review.decision} by {review.reviewerEmployeeKey} on {localDate(review.occurredAt)}
              {review.comment && ` — ${review.comment}`}
            </p>)}
          </div>}
        </section>)}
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
}
