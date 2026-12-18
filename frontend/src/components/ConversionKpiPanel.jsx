import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { formatOjtStatus } from '../utils/statusLabels'
import { ActionableErrorBanner, StatusBadge } from './UiFeedback'

export default function ConversionKpiPanel({ title = 'Conversion OJT Analytics', onOpenApprovals }) {
  const [data, setData] = useState(null)
  const [filterMeta, setFilterMeta] = useState({
    scopeLevel: null,
    lockedScope: { zone: null, region: null, store: null },
    zones: [],
    regions: [],
    stores: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [zone, setZone] = useState('')
  const [region, setRegion] = useState('')
  const [store, setStore] = useState('')
  const [designation, setDesignation] = useState('')
  const [status, setStatus] = useState('')

  const loadFilters = useCallback(async () => {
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
      // Scope filter metadata fallback is handled gracefully by KPI load.
    }
  }, [zone, region])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await conversionApi.getDashboardKpis({ zone, region, store, designation, status })
      setData(result)
    } catch (err) {
      setError(err.message || 'Unable to load Conversion OJT analytics.')
    } finally {
      setLoading(false)
    }
  }, [zone, region, store, designation, status])

  useEffect(() => {
    const task = window.setTimeout(() => { void loadFilters() }, 0)
    return () => window.clearTimeout(task)
  }, [loadFilters])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const scopeLevel = data?.scopeLevel || filterMeta.scopeLevel
  const lockedScope = data?.lockedScope || filterMeta.lockedScope
  const canFilterZone = scopeLevel === 'organisation' || (scopeLevel === 'zone' && filterMeta.zones.length > 1)
  const canFilterRegion = scopeLevel === 'organisation' || scopeLevel === 'zone' || (scopeLevel === 'region' && filterMeta.regions.length > 1)
  const canFilterStore = scopeLevel !== 'store' || filterMeta.stores.length > 1
  const hasFilters = Boolean(zone || region || store || designation || status)

  function handleZoneChange(nextZone) {
    setZone(nextZone)
    setRegion('')
    setStore('')
  }

  function handleRegionChange(nextRegion) {
    setRegion(nextRegion)
    setStore('')
  }

  function resetFilters() {
    setZone('')
    setRegion('')
    setStore('')
    setDesignation('')
    setStatus('')
  }

  return (
    <section className="vm-card" style={{ display: 'grid', gap: 18 }} aria-label={title}>
      <div className="vm-card-head" style={{ marginBottom: 0 }}>
        <div>
          <h3>{title}</h3>
          <p>
            Live completion rates, 80%+ pass performance, pending approvals, and store-wise readiness.
            {lockedScope?.zone && ` · Zone: ${lockedScope.zone}`}
            {lockedScope?.region && ` · Region: ${lockedScope.region}`}
            {lockedScope?.store && ` · Store: ${lockedScope.store}`}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {canFilterZone && (
            <select
              className="vm-select"
              style={{ width: 'auto', minWidth: 140 }}
              aria-label="Filter analytics by zone"
              value={zone}
              onChange={(e) => handleZoneChange(e.target.value)}
            >
              <option value="">All Zones</option>
              {filterMeta.zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          )}
          {canFilterRegion && (
            <select
              className="vm-select"
              style={{ width: 'auto', minWidth: 150 }}
              aria-label="Filter analytics by region"
              value={region}
              onChange={(e) => handleRegionChange(e.target.value)}
            >
              <option value="">All Regions</option>
              {filterMeta.regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          )}
          {canFilterStore && (
            <select
              className="vm-select"
              style={{ width: 'auto', minWidth: 170 }}
              aria-label="Filter analytics by store"
              value={store}
              onChange={(e) => setStore(e.target.value)}
            >
              <option value="">All Stores</option>
              {filterMeta.stores.map((s) => (
                <option key={s.storeCode} value={s.storeCode}>
                  {s.storeName ? `${s.storeName} (${s.storeCode})` : s.storeCode}
                </option>
              ))}
            </select>
          )}
          <select
            className="vm-select"
            style={{ width: 'auto', minWidth: 150 }}
            aria-label="Filter analytics by role"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
          >
            <option value="">All Roles</option>
            <option value="associate">Associate</option>
            <option value="floor_manager">Floor Manager</option>
          </select>
          <select
            className="vm-select"
            style={{ width: 'auto', minWidth: 170 }}
            aria-label="Filter analytics by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="assigned">Not Started</option>
            <option value="in_progress">In Progress</option>
            <option value="submitted">Submitted for Review</option>
            <option value="returned">Returned for Correction</option>
            <option value="approved">Approved</option>
            <option value="completed">Completed</option>
          </select>
          {hasFilters && (
            <button type="button" className="vm-btn" onClick={resetFilters}>
              Reset
            </button>
          )}
        </div>
      </div>

      {loading && <div role="status">Loading analytics…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading OJT analytics" onRetry={() => void load()} />
      )}

      {!loading && !error && data && (
        <>
          <div className="vm-kpi-strip">
            <article className="vm-kpi-card">
              <span className="vm-kpi-label">Assigned OJT</span>
              <strong className="vm-kpi-value">{data.totalAssigned}</strong>
              <span className="vm-kpi-hint">{data.eligibleEmployees} active employees in scope</span>
            </article>
            <article className="vm-kpi-card tone-info">
              <span className="vm-kpi-label">Completion Rate</span>
              <strong className="vm-kpi-value">{data.completionRate}%</strong>
              <span className="vm-kpi-hint">{data.counts.completedTotal} of {data.totalAssigned} approved</span>
            </article>
            <article className="vm-kpi-card tone-success">
              <span className="vm-kpi-label">Pass Rate (80%+)</span>
              <strong className="vm-kpi-value">{data.passRate}%</strong>
              <span className="vm-kpi-hint">{data.counts.pass} Passed · {data.counts.fail} Failed · Avg {data.averageScore}%</span>
            </article>
            <article className="vm-kpi-card tone-warning">
              <span className="vm-kpi-label">Pending Approvals</span>
              <strong className="vm-kpi-value">{data.counts.pendingApprovals}</strong>
              <span className="vm-kpi-hint">
                {data.counts.overdue} overdue · {data.counts.dueSoon} due in 3 days
                {data.counts.reviewerConfigurationPending > 0 ? ` · ${data.counts.reviewerConfigurationPending} awaiting reviewer mapping` : ''}
              </span>
              {onOpenApprovals && data.counts.pendingApprovals > 0 && (
                <button type="button" className="vm-btn-primary" style={{ marginTop: 8 }} onClick={onOpenApprovals}>
                  Review Pending ({data.counts.pendingApprovals})
                </button>
              )}
            </article>
          </div>

          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Assigned</th>
                  <th>Approved</th>
                  <th>Passed (80%+)</th>
                  <th>Failed (&lt;80%)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Associate (Conversion Champ)</strong></td>
                  <td>{data.byDesignation?.associate?.assigned ?? 0}</td>
                  <td>{data.byDesignation?.associate?.completed ?? 0}</td>
                  <td><StatusBadge status="pass" label={`${data.byDesignation?.associate?.pass ?? 0} Passed`} /></td>
                  <td><StatusBadge status="fail" label={`${data.byDesignation?.associate?.fail ?? 0} Failed`} /></td>
                </tr>
                <tr>
                  <td><strong>Floor Manager (FM Coach)</strong></td>
                  <td>{data.byDesignation?.floor_manager?.assigned ?? 0}</td>
                  <td>{data.byDesignation?.floor_manager?.completed ?? 0}</td>
                  <td><StatusBadge status="pass" label={`${data.byDesignation?.floor_manager?.pass ?? 0} Passed`} /></td>
                  <td><StatusBadge status="fail" label={`${data.byDesignation?.floor_manager?.fail ?? 0} Failed`} /></td>
                </tr>
              </tbody>
            </table>
          </div>

          {data.stores?.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <h4 style={{ margin: 0 }}>Store Readiness Breakdown</h4>
              <div className="vm-table-wrap">
                <table className="vm-table">
                  <thead>
                    <tr>
                      <th>Store</th>
                      <th>Assigned</th>
                      <th>Approved</th>
                      <th>Completion %</th>
                      <th>Waiting Review</th>
                      <th>Overdue</th>
                      <th>Pass Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.stores.map((s) => (
                      <tr key={s.storeKey}>
                        <td>
                          <strong>{s.storeKey}</strong>
                          {(s.storeName || s.regionKey) && (
                            <div className="vm-help-text">{[s.storeName, s.regionKey].filter(Boolean).join(' · ')}</div>
                          )}
                        </td>
                        <td>{s.assigned}</td>
                        <td>{s.completed}</td>
                        <td>{s.completionRate}%</td>
                        <td>
                          {s.pendingApproval}
                          {s.reviewerConfigurationPending > 0 && (
                            <div className="vm-help-text">{s.reviewerConfigurationPending} unmapped</div>
                          )}
                        </td>
                        <td>{s.overdue > 0 ? <StatusBadge status="overdue" label={`${s.overdue} Overdue`} /> : 0}</td>
                        <td>{s.passRate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {data.recentAssignments?.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <h4 style={{ margin: 0 }}>Recent OJT Activity</h4>
              <div className="vm-table-wrap">
                <table className="vm-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Role</th>
                      <th>Store</th>
                      <th>Status</th>
                      <th>Due Date</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentAssignments.map((item) => (
                      <tr key={item.assignmentId || `${item.employeeKey}-${item.designation}`}>
                        <td>
                          <strong>{item.displayName || item.employeeKey}</strong>
                          <div><span className="vm-mono-code">{item.employeeKey}</span></div>
                        </td>
                        <td>{item.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'}</td>
                        <td>{item.storeKey}</td>
                        <td>
                          <StatusBadge status={item.status} label={formatOjtStatus(item.status)} />
                          {item.reviewerConfigurationPending && (
                            <div className="vm-help-text">Awaiting reviewer mapping</div>
                          )}
                        </td>
                        <td className="vm-help-text">{item.dueDate ? new Date(item.dueDate).toLocaleDateString() : '—'}</td>
                        <td>
                          {item.outcome ? (
                            <StatusBadge status={item.outcome} label={`${formatOjtStatus(item.outcome)} (${item.percentage}%)`} />
                          ) : (
                            <span className="vm-help-text">Pending approval</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
