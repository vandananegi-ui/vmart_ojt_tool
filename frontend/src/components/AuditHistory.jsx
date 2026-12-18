import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import { getAuditEventLabel, getScopeLabel } from '../utils/plainLanguage'
import { ActionableErrorBanner, PageHeader, StatusBadge } from './UiFeedback'

const PAGE_SIZE = 25

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not available'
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
      setError('')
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

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="admin-audit-title" aria-live="polite">
      <PageHeader
        eyebrow="Security & Accountability Trail"
        titleId="admin-audit-title"
        title="Audit History"
        subtitle="Permanent record of who created accounts, changed roles or L&D permissions, assigned OJT, or signed in."
        actions={
          <button
            className="vm-btn"
            type="button"
            onClick={() => { setError(''); setLoading(true); setRetry((value) => value + 1) }}
            disabled={loading}
          >
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
            <span>Refresh</span>
          </button>
        }
      />

      {loading && <div className="vm-card" role="status">Loading activity log…</div>}
      {!loading && error && (
        <ActionableErrorBanner
          error={error}
          context="loading audit history"
          onRetry={() => { setError(''); setLoading(true); setRetry((value) => value + 1) }}
        />
      )}
      {!loading && !error && data?.items?.length === 0 && (
        <div className="vm-card">No administrative or security events have been recorded yet.</div>
      )}

      {!loading && !error && data?.items?.length > 0 && (
        <div className="vm-card" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>{data.total} recorded event{data.total === 1 ? '' : 's'}</strong>
            <span className="vm-help-text">Sorted newest first</span>
          </div>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">What Happened</th>
                  <th scope="col">Result</th>
                  <th scope="col">Done By</th>
                  <th scope="col">Affected Employee</th>
                  <th scope="col">Reason / Notes</th>
                  <th scope="col">Scope</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((event) => (
                  <tr key={event.id}>
                    <td className="vm-help-text" style={{ whiteSpace: 'nowrap' }}>{formatDate(event.occurredAt)}</td>
                    <td>
                      <strong>{getAuditEventLabel(event.eventType)}</strong>
                      <div><span className="vm-mono-code">{event.eventType}</span></div>
                    </td>
                    <td>
                      <StatusBadge
                        status={String(event.outcome || '').toLowerCase() === 'denied' || String(event.outcome || '').toLowerCase() === 'failed' ? 'fail' : 'active'}
                        label={event.outcome || 'Recorded'}
                      />
                    </td>
                    <td><span className="vm-mono-code">{event.actorEmployeeKey || '—'}</span></td>
                    <td><span className="vm-mono-code">{event.subjectEmployeeKey || '—'}</span></td>
                    <td>{event.reasonCode || '—'}</td>
                    <td className="vm-help-text">
                      {event.scopeType ? `${getScopeLabel(event.scopeType)}${event.scopeId ? `: ${event.scopeId}` : ''}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="user-pagination" aria-label="Audit history pages">
              <span>Page {page} of {totalPages}</span>
              <div>
                <button
                  type="button"
                  className="retry-button"
                  disabled={page <= 1 || loading}
                  onClick={() => { setLoading(true); setPage((value) => value - 1) }}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="retry-button"
                  disabled={page >= totalPages || loading}
                  onClick={() => { setLoading(true); setPage((value) => value + 1) }}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
