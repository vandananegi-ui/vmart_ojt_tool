import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { downloadCsv } from '../utils/csv'
import { ActionableErrorBanner, PageHeader, StatusBadge } from './UiFeedback'

const reportModes = {
  observation: {
    eyebrow: 'Store Observation Report',
    title: 'Associate Observation Results',
    description: 'Completed Associate checklists within your assigned store scope.',
    load: () => conversionApi.getAssociateObservationResults(),
    allowScopeFilters: false,
    allowExport: false,
  },
  store: {
    eyebrow: 'Store Manager / ASM Report',
    title: 'Store Conversion OJT Results',
    description: 'Completed and approved checklists within your assigned store scope.',
    load: () => conversionApi.getStoreResults(),
    allowScopeFilters: false,
    allowExport: false,
  },
  region: {
    eyebrow: 'Regional Manager Report',
    title: 'Regional Conversion OJT Results',
    description: 'Completed and approved Conversion OJT outcomes across stores in your assigned region.',
    load: (filters) => conversionApi.getScopedResults(filters),
    allowScopeFilters: true,
    allowExport: true,
  },
  zone: {
    eyebrow: 'Zonal Trainer Report',
    title: 'Zonal Conversion OJT Results',
    description: 'Completed and approved Conversion OJT outcomes across regions and stores in your assigned zone.',
    load: (filters) => conversionApi.getScopedResults(filters),
    allowScopeFilters: true,
    allowExport: true,
  },
  organisation: {
    eyebrow: 'Organisation L&D Report',
    title: 'Conversion OJT Results',
    description: 'Final Pass/Fail results for completed and approved Conversion OJT submissions across V-Mart.',
    load: (filters) => conversionApi.getOrganisationResults(filters),
    allowScopeFilters: true,
    allowExport: true,
  },
}

export default function ConversionResultsReport({ mode }) {
  const config = reportModes[mode] || reportModes.organisation
  const [items, setItems] = useState([])
  const [filterMeta, setFilterMeta] = useState({
    scopeLevel: null,
    lockedScope: { zone: null, region: null, store: null },
    zones: [],
    regions: [],
    stores: [],
  })
  const [zone, setZone] = useState('')
  const [region, setRegion] = useState('')
  const [store, setStore] = useState('')
  const [query, setQuery] = useState('')
  const [designation, setDesignation] = useState('all')
  const [outcome, setOutcome] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadFilters = useCallback(async () => {
    if (!config.allowScopeFilters) return
    try {
      const result = await conversionApi.getDashboardFilters({ zone, region })
      setFilterMeta({
        scopeLevel: result.scopeLevel || null,
        lockedScope: result.lockedScope || { zone: null, region: null, store: null },
        zones: result.zones || [],
        regions: result.regions || [],
        stores: result.stores || [],
      })
    } catch {
      // Scoped filter metadata fallback is handled gracefully by report load.
    }
  }, [config.allowScopeFilters, zone, region])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await config.load({
        zone,
        region,
        store,
        designation: designation === 'all' ? '' : designation,
        outcome: outcome === 'all' ? '' : outcome,
      })
      setItems(result.items || [])
    } catch (cause) {
      setError(cause.message || 'Conversion OJT results could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [config, zone, region, store, designation, outcome])

  useEffect(() => {
    const task = window.setTimeout(() => { void loadFilters() }, 0)
    return () => window.clearTimeout(task)
  }, [loadFilters])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const filteredItems = items.filter((item) => {
    const term = query.trim().toLowerCase()
    const matchesText = !term || [item.employeeKey, item.displayName, item.storeKey, item.storeName, item.regionKey, item.zoneKey, item.templateTitle]
      .some((value) => String(value || '').toLowerCase().includes(term))
    return matchesText
      && (designation === 'all' || item.designation === designation)
      && (outcome === 'all' || item.outcome === outcome)
  })

  const scopeLevel = filterMeta.scopeLevel
  const canFilterZone = scopeLevel === 'organisation' || (scopeLevel === 'zone' && filterMeta.zones.length > 1)
  const canFilterRegion = scopeLevel === 'organisation' || scopeLevel === 'zone' || (scopeLevel === 'region' && filterMeta.regions.length > 1)
  const canFilterStore = config.allowScopeFilters

  function exportResults() {
    const columns = [
      { key: 'employeeKey', label: 'Employee Code' },
      { key: 'displayName', label: 'Employee Name' },
      { key: 'designation', label: 'Designation' },
      { key: 'storeKey', label: 'Store' },
      { key: 'regionKey', label: 'Region' },
      { key: 'zoneKey', label: 'Zone' },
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

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="conversion-results-title" aria-live="polite">
      <PageHeader
        eyebrow={config.eyebrow}
        titleId="conversion-results-title"
        title={config.title}
        subtitle={`${config.description} Only final Pass/Fail outcomes are displayed here (numeric marks stay confidential).`}
        actions={
          <>
            {config.allowExport && (
              <button
                className="vm-btn-primary"
                type="button"
                onClick={exportResults}
                disabled={loading || filteredItems.length === 0}
              >
                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                <span>Download CSV ({filteredItems.length})</span>
              </button>
            )}
            <button className="vm-btn" type="button" onClick={() => void load()} disabled={loading}>
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {config.allowScopeFilters && (
        <div className="vm-card" role="search" aria-label="Filter report">
          <div className="vm-form-grid">
            {canFilterZone && (
              <div className="vm-field">
                <label htmlFor="report-zone">Zone</label>
                <select
                  id="report-zone"
                  className="vm-select"
                  value={zone}
                  onChange={(event) => { setZone(event.target.value); setRegion(''); setStore('') }}
                >
                  <option value="">All Zones</option>
                  {filterMeta.zones.map((z) => <option key={z} value={z}>{z}</option>)}
                </select>
              </div>
            )}
            {canFilterRegion && (
              <div className="vm-field">
                <label htmlFor="report-region">Region</label>
                <select
                  id="report-region"
                  className="vm-select"
                  value={region}
                  onChange={(event) => { setRegion(event.target.value); setStore('') }}
                >
                  <option value="">All Regions</option>
                  {filterMeta.regions.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            )}
            {canFilterStore && (
              <div className="vm-field">
                <label htmlFor="report-store">Store</label>
                <select
                  id="report-store"
                  className="vm-select"
                  value={store}
                  onChange={(event) => setStore(event.target.value)}
                >
                  <option value="">All Stores</option>
                  {filterMeta.stores.map((s) => (
                    <option key={s.storeCode} value={s.storeCode}>
                      {s.storeName ? `${s.storeName} (${s.storeCode})` : s.storeCode}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="vm-field">
              <label htmlFor="report-search">Search Employee, Store, or Checklist</label>
              <input
                id="report-search"
                className="vm-input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="e.g. EMP1042 or VM014"
              />
            </div>
            <div className="vm-field">
              <label htmlFor="report-designation">Job Role</label>
              <select
                id="report-designation"
                className="vm-select"
                value={designation}
                onChange={(event) => setDesignation(event.target.value)}
              >
                <option value="all">All roles</option>
                <option value="associate">Associate</option>
                <option value="floor_manager">Floor Manager</option>
              </select>
            </div>
            <div className="vm-field">
              <label htmlFor="report-outcome">Final Result</label>
              <select
                id="report-outcome"
                className="vm-select"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value)}
              >
                <option value="all">Pass and Fail</option>
                <option value="Pass">Pass</option>
                <option value="Fail">Fail</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {loading && <div className="vm-card" role="status">Loading results…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading OJT results" onRetry={() => void load()} />
      )}
      {!loading && !error && items.length === 0 && (
        <div className="vm-card">No completed and approved results are available in this scope yet.</div>
      )}
      {!loading && !error && items.length > 0 && filteredItems.length === 0 && (
        <div className="vm-card">No results match your current search or filters.</div>
      )}

      {!loading && !error && filteredItems.length > 0 && (
        <div className="vm-card" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>Showing {filteredItems.length} completed submission{filteredItems.length === 1 ? '' : 's'}</strong>
          </div>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Job Role</th>
                  <th scope="col">Store</th>
                  <th scope="col">Checklist</th>
                  <th scope="col">Attempt</th>
                  <th scope="col">Final Result</th>
                  <th scope="col">Completed On</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, idx) => (
                  <tr key={`${item.employeeKey}-${item.attemptNumber}-${item.completedAt || idx}`}>
                    <td>
                      <strong>{item.displayName || item.employeeKey}</strong>
                      <div><span className="vm-mono-code">{item.employeeKey}</span></div>
                    </td>
                    <td>{item.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'}</td>
                    <td>
                      <strong>{item.storeKey || '—'}</strong>
                      {(item.regionKey || item.zoneKey) && (
                        <div className="vm-help-text">{[item.regionKey, item.zoneKey].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td>{item.templateTitle}</td>
                    <td>Attempt {item.attemptNumber}</td>
                    <td><StatusBadge status={item.outcome} label={item.outcome} /></td>
                    <td className="vm-help-text">{new Date(item.completedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
