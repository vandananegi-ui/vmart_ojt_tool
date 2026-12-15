import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { downloadCsv } from '../utils/csv'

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
  const [query, setQuery] = useState('')
  const [designation, setDesignation] = useState('all')
  const [outcome, setOutcome] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await config.load()
      setItems(result.items || [])
    } catch (cause) {
      setError(cause.message || 'Conversion OJT results could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [config])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const filteredItems = items.filter((item) => {
    const term = query.trim().toLowerCase()
    const matchesText = !term || [item.employeeKey, item.storeKey, item.templateTitle]
      .some((value) => String(value || '').toLowerCase().includes(term))
    return matchesText
      && (designation === 'all' || item.designation === designation)
      && (outcome === 'all' || item.outcome === outcome)
  })

  function exportResults() {
    const columns = [
      { key: 'employeeKey', label: 'Employee Code' },
      { key: 'designation', label: 'Designation' },
      { key: 'storeKey', label: 'Store' },
      { key: 'templateTitle', label: 'Checklist' },
      { key: 'attemptNumber', label: 'Attempt' },
      { key: 'outcome', label: 'Result' },
      { key: 'completedAt', label: 'Completed' },
    ]
    downloadCsv(filteredItems.map((item) => ({
      ...item,
      designation: item.designation === 'floor_manager' ? 'Floor Manager' : 'Associate',
      completedAt: item.completedAt && !Number.isNaN(new Date(item.completedAt).getTime())
        ? new Date(item.completedAt).toISOString()
        : '',
    })), columns, 'vmart-conversion-ojt-results.csv')
  }

  return <section className="conversion-results" aria-labelledby="conversion-results-title" aria-live="polite">
    <header className="conversion-results-heading">
      <div>
        <p className="eyebrow">Conversion OJT report</p>
        <h2 id="conversion-results-title">{config.title}</h2>
        <p className="role-catalog-copy">{config.description} Numeric marks and percentages are not shown.</p>
      </div>
      <div className="conversion-report-actions">
        {mode === 'organisation' && <button className="retry-button" type="button" onClick={exportResults} disabled={loading || filteredItems.length === 0}>Download CSV</button>}
        <button className="retry-button" type="button" onClick={() => { setError(''); setLoading(true); void load() }} disabled={loading}>Refresh</button>
      </div>
    </header>
    {mode === 'organisation' && <div className="conversion-report-filters" role="search" aria-label="Filter organisation report">
      <label htmlFor="report-search">Employee, store, or checklist</label>
      <input id="report-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search report records" />
      <label htmlFor="report-designation">Designation</label>
      <select id="report-designation" value={designation} onChange={(event) => setDesignation(event.target.value)}>
        <option value="all">All designations</option>
        <option value="associate">Associate</option>
        <option value="floor_manager">Floor Manager</option>
      </select>
      <label htmlFor="report-outcome">Result</label>
      <select id="report-outcome" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
        <option value="all">Pass and Fail</option>
        <option value="Pass">Pass</option>
        <option value="Fail">Fail</option>
      </select>
    </div>}
    {loading && <div className="role-catalog-state" role="status">Loading results...</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => { setError(''); setLoading(true); void load() }}>Retry</button></div>}
    {!loading && !error && items.length === 0 && <div className="role-catalog-state">No completed and approved results are available in this scope.</div>}
    {!loading && !error && items.length > 0 && filteredItems.length === 0 && <div className="role-catalog-state">No results match the selected filters.</div>}
    {!loading && !error && filteredItems.length > 0 && <div className="dashboard-report-table-wrap"><table className="dashboard-report-table">
      <thead><tr><th scope="col">Employee</th><th scope="col">Designation</th><th scope="col">Store</th><th scope="col">Checklist</th><th scope="col">Attempt</th><th scope="col">Result</th><th scope="col">Completed</th></tr></thead>
      <tbody>{filteredItems.map((item) => <tr key={`${item.employeeKey}-${item.attemptNumber}`}>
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
