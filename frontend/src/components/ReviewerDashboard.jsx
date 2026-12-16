import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

const reviewQueues = [
  { key: 'associate-observations', label: 'Associate OJT', level: 'L1 approval' },
  { key: 'floor-manager-reviews', label: 'Floor Manager OJT', level: 'L1 approval' },
]

export default function ReviewerDashboard() {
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

  return <section className="conversion-dashboard" aria-labelledby="reviewer-dashboard-title" aria-live="polite">
    <header className="conversion-dashboard-heading">
      <div>
        <p className="eyebrow">Store Manager / ASM workspace</p>
        <h2 id="reviewer-dashboard-title">OJT Review Dashboard</h2>
        <p className="role-catalog-copy">Submissions waiting for your approval. You do not have a personal Conversion OJT checklist.</p>
      </div>
      <button className="retry-button" onClick={() => void load()} disabled={loading}>Refresh</button>
    </header>

    {loading && <div className="role-catalog-state" role="status">Loading approval summary…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && <div className="conversion-dashboard-metrics">
      {reviewQueues.map((queue) => <article className="dashboard-metric-card" key={queue.key}>
        <span>{queue.label}</span>
        <strong>{counts[queue.key] ?? 0}</strong>
        <small>Awaiting {queue.level}</small>
      </article>)}
    </div>}
  </section>
}
