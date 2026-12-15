import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'

const PAGE_SIZE = 25

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Unavailable'
}

export default function AuditHistory() {
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  const load = useCallback(async () => {
    try {
      setData(await adminApi.getAuditHistory({ page, limit: PAGE_SIZE }))
    } catch (cause) {
      setError(cause.message || 'Audit history could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load, retry])

  const totalPages = data?.totalPages ?? 0
  return <section className="admin-audit" aria-labelledby="admin-audit-title" aria-live="polite">
    <header className="admin-audit-heading">
      <div>
        <p className="eyebrow">Existing administrative and security events</p>
        <h2 id="admin-audit-title">Audit History</h2>
        <p className="role-catalog-copy">Events are read from the application audit log and canonical role-change history.</p>
      </div>
      <button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); setRetry((value) => value + 1) }} disabled={loading}>Refresh</button>
    </header>

    {loading && <div className="role-catalog-state" role="status">Loading audit events…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); setRetry((value) => value + 1) }}>Try again</button></div>}
    {!loading && !error && data?.items?.length === 0 && <div className="role-catalog-state">No audit events are recorded yet.</div>}
    {!loading && !error && data?.items?.length > 0 && <>
      <p className="admin-audit-total">{data.total} event{data.total === 1 ? '' : 's'} · newest first</p>
      <div className="admin-audit-table-wrap">
        <table className="admin-audit-table">
          <thead><tr>
            <th scope="col">Time</th>
            <th scope="col">Event</th>
            <th scope="col">Outcome</th>
            <th scope="col">Actor</th>
            <th scope="col">Subject</th>
            <th scope="col">Reason</th>
            <th scope="col">Route / permission</th>
            <th scope="col">Scope</th>
          </tr></thead>
          <tbody>{data.items.map((event) => <tr key={event.id}>
            <td>{formatDate(event.occurredAt)}</td>
            <td><code>{event.eventType}</code></td>
            <td>{event.outcome || '—'}</td>
            <td>{event.actorEmployeeKey || '—'}</td>
            <td>{event.subjectEmployeeKey || '—'}</td>
            <td>{event.reasonCode || '—'}</td>
            <td>{event.route || event.permissionKey || '—'}</td>
            <td>{event.scopeType ? `${event.scopeType}: ${event.scopeId || '—'}` : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {totalPages > 1 && <div className="user-pagination" aria-label="Audit history pages">
        <span>Page {page} of {totalPages}</span>
        <div>
          <button type="button" className="retry-button" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage((value) => value - 1) }}>Previous</button>
          <button type="button" className="retry-button" disabled={page >= totalPages || loading} onClick={() => { setLoading(true); setPage((value) => value + 1) }}>Next</button>
        </div>
      </div>}
    </>}
  </section>
}
