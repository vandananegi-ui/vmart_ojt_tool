import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import ConversionKpiPanel from './ConversionKpiPanel'
import { ActionableErrorBanner, PageHeader } from './UiFeedback'

const reviewQueues = [
  { key: 'associate-observations', label: 'Associate OJT Waiting for Review', level: 'Store L1 / Approval Queue' },
  { key: 'floor-manager-reviews', label: 'Floor Manager OJT Waiting for Review', level: 'L1 Store Manager / ASM' },
]

export default function ReviewerDashboard({ onOpenApprovals, onNavigate }) {
  const [counts, setCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const results = await Promise.all(reviewQueues.map((queue) => conversionApi.getPendingReviews(queue.key)))
      setCounts(Object.fromEntries(reviewQueues.map((queue, index) => [
        queue.key,
        (results[index].items || []).length,
      ])))
    } catch (cause) {
      setError(cause.message || 'Your approval summary could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const totalPending = (counts['associate-observations'] ?? 0) + (counts['floor-manager-reviews'] ?? 0)

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="reviewer-dashboard-title" aria-live="polite">
      <PageHeader
        eyebrow="Store Manager / ASM Workspace"
        titleId="reviewer-dashboard-title"
        title="OJT Review & Store Dashboard"
        subtitle="Checklists submitted by Associates and Floor Managers in your store waiting for your verification, remarks, or final approval."
        actions={
          <>
            {onOpenApprovals && (
              <button className="vm-btn-primary" type="button" onClick={() => onOpenApprovals('associate-observations')}>
                <span className="material-symbols-outlined" aria-hidden="true">fact_check</span>
                <span>Open OJT Approvals ({totalPending})</span>
              </button>
            )}
            {onNavigate && (
              <button className="vm-btn" type="button" onClick={() => onNavigate('store-results')}>
                <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
                <span>Store Reports</span>
              </button>
            )}
            <button className="vm-btn" type="button" onClick={() => void load()} disabled={loading}>
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {loading && <div className="vm-card" role="status">Loading pending store approvals…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading store approval summary" onRetry={() => void load()} />
      )}

      {!loading && !error && (
        <div className="vm-kpi-strip">
          {reviewQueues.map((queue) => {
            const count = counts[queue.key] ?? 0
            return (
              <article className={`vm-kpi-card ${count > 0 ? 'tone-warning' : 'tone-success'}`} key={queue.key}>
                <span className="vm-kpi-label">{queue.label}</span>
                <strong className="vm-kpi-value">{count}</strong>
                <span className="vm-kpi-hint">{queue.level}</span>
              </article>
            )
          })}
        </div>
      )}

      <ConversionKpiPanel
        title="Store Conversion OJT Performance"
        onOpenApprovals={onOpenApprovals ? () => onOpenApprovals('associate-observations') : undefined}
      />
    </section>
  )
}
