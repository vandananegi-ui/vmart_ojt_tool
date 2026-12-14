import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

const reportModes = {
  observation: {
    title: 'Associate Observation Results',
    description: 'Completed Associate checklists within your assigned store scope.',
    load: conversionApi.getAssociateObservationResults,
  },
  store: {
    title: 'Store Conversion OJT Results',
    description: 'Completed checklists within your assigned store scope.',
    load: conversionApi.getStoreResults,
  },
  organisation: {
    title: 'Conversion OJT Results',
    description: 'Final Pass/Fail results for completed and approved Conversion OJT submissions.',
    load: conversionApi.getOrganisationResults,
  },
}

export default function ConversionResultsReport({ mode }) {
  const config = reportModes[mode]
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await config.load()
      setItems(result.items || [])
    } catch (cause) {
      setError(cause.message || 'Conversion OJT results could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [config])

  useEffect(() => { void load() }, [load])

  return <section className="conversion-results" aria-labelledby="conversion-results-title" aria-live="polite">
    <header className="conversion-results-heading">
      <div>
        <p className="eyebrow">Conversion OJT report</p>
        <h2 id="conversion-results-title">{config.title}</h2>
        <p className="role-catalog-copy">{config.description} Numeric marks and percentages are not shown.</p>
      </div>
      <button className="retry-button" onClick={() => void load()} disabled={loading}>Refresh</button>
    </header>
    {loading && <div className="role-catalog-state" role="status">Loading results...</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && items.length === 0 && <div className="role-catalog-state">No completed and approved results are available in this scope.</div>}
    {!loading && !error && items.length > 0 && <div className="dashboard-report-table-wrap"><table className="dashboard-report-table">
      <thead><tr><th scope="col">Employee</th><th scope="col">Designation</th><th scope="col">Store</th><th scope="col">Checklist</th><th scope="col">Attempt</th><th scope="col">Result</th><th scope="col">Completed</th></tr></thead>
      <tbody>{items.map((item) => <tr key={`${item.employeeKey}-${item.attemptNumber}`}>
        <th scope="row">{item.employeeKey}</th>
        <td>{item.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'}</td>
        <td>{item.storeKey || '—'}</td>
        <td>{item.templateTitle}</td>
        <td>{item.attemptNumber}</td>
        <td><strong className={`assessment-outcome outcome-${item.outcome.toLowerCase()}`}>{item.outcome}</strong></td>
        <td>{new Date(item.completedAt).toLocaleString()}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>
}
