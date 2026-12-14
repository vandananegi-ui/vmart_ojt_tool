import { useCallback, useEffect, useMemo, useState } from 'react'
import { conversionApi } from '../services/api'

function checklistItems(template) {
  return [
    ...(template.sections || []).flatMap((section) => section.items),
    ...(template.items || []),
  ]
}

function statusLabel(status) {
  return status?.replaceAll('_', ' ') || 'Assigned'
}

export default function ConversionDashboard({ designation }) {
  const [checklist, setChecklist] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setChecklist(await conversionApi.getMyChecklist())
    } catch (cause) {
      setError(cause.message || 'Dashboard preview could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const items = useMemo(() => checklist ? checklistItems(checklist.template) : [], [checklist])
  const responses = checklist?.assignment.responses || []
  const rated = responses.filter((response) => response.rating).length
  const remarked = responses.filter((response) => response.remarks?.trim()).length
  const sectionRows = checklist?.template.sections?.length
    ? checklist.template.sections.map((section) => ({ name: section.name, items: section.items }))
    : [{ name: 'Checklist observations', items: checklist?.template.items || [] }]

  const status = statusLabel(checklist?.assignment.status)
  const roleLabel = designation === 'Floor Manager' ? 'Floor Manager' : 'Associate'

  return <section className="conversion-dashboard" aria-labelledby="conversion-dashboard-title" aria-live="polite">
    <header className="conversion-dashboard-heading">
      <div>
        <p className="eyebrow">{roleLabel} workspace</p>
        <h2 id="conversion-dashboard-title">Conversion OJT Dashboard</h2>
        <p className="role-catalog-copy">Dashboard and report preview for your assigned checklist. The final Pass/Fail result appears after all required approvals; numeric marks remain hidden.</p>
      </div>
      <span className="checklist-readonly-badge">Preview</span>
    </header>

    {loading && <div className="role-catalog-state" role="status">Loading dashboard…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && checklist && <>
      <div className="conversion-dashboard-metrics">
        <article className="dashboard-metric-card"><span>Assigned checklist</span><strong>{checklist.template.designation === 'associate' ? 'Associate Conversion Champ' : 'FM Conversion Coach'}</strong><small>{items.length} observations</small></article>
        <article className="dashboard-metric-card"><span>Checklist status</span><strong className="dashboard-status">{status}</strong><small>For this signed-in account</small></article>
        <article className="dashboard-metric-card"><span>Ratings selected</span><strong>{rated} / {items.length}</strong><small>Question completion only</small></article>
        {checklist.assignment.status === 'completed' && checklist.assignment.result && <article className="dashboard-metric-card"><span>Final result</span><strong>{checklist.assignment.result}</strong><small>After review completion</small></article>}
      </div>

      <section className="dashboard-report-card" aria-labelledby="dashboard-report-title">
        <div className="dashboard-report-heading">
          <div><p className="eyebrow">Demo report</p><h3 id="dashboard-report-title">My OJT progress preview</h3></div>
          <span className="role-chip">Preview data</span>
        </div>
        <p className="role-catalog-copy">This preview uses the signed-in synthetic account’s checklist draft. It is not a store or regional report.</p>
        <div className="dashboard-report-table-wrap"><table className="dashboard-report-table">
          <thead><tr><th>Checklist section</th><th>Ratings selected</th><th>Approver remarks</th></tr></thead>
          <tbody>{sectionRows.map((section) => {
            const keys = new Set(section.items.map((item) => item.itemKey))
            const sectionResponses = responses.filter((response) => keys.has(response.itemKey))
            const sectionRated = sectionResponses.filter((response) => response.rating).length
            const sectionRemarks = sectionResponses.filter((response) => response.remarks?.trim()).length
            return <tr key={section.name}><th scope="row">{section.name}</th><td>{sectionRated} / {section.items.length}</td><td>{sectionRemarks || 'Awaiting review'}</td></tr>
          })}</tbody>
          <tfoot><tr><th scope="row">Total</th><td>{rated} / {items.length}</td><td>{remarked || 'Awaiting review'}</td></tr></tfoot>
        </table></div>
      </section>
    </>}
  </section>
}
