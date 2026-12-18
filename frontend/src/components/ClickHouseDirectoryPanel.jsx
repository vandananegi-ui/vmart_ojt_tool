import { useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import { ActionableErrorBanner, StatusBadge, SuccessBanner } from './UiFeedback'

const DIRECTORY_PAGE_SIZE = 25

function AccountBadge({ accountStatus }) {
  if (!accountStatus?.exists) return <StatusBadge status="assigned" label="No Login Yet" tone="neutral" />
  if (!accountStatus.active) return <StatusBadge status="disabled" label="Login Deactivated" />
  if (accountStatus.passwordSetupPending) return <StatusBadge status="pending" label="Setup Pending" />
  return <StatusBadge status="active" label="Ready to Sign In" />
}

function OjtStatusBadge({ ojtAssignmentStatus }) {
  if (!ojtAssignmentStatus?.exists) return <StatusBadge status="assigned" label="Not Assigned" tone="neutral" />
  return (
    <StatusBadge
      status={ojtAssignmentStatus.status || 'assigned'}
      label={`${ojtAssignmentStatus.status || 'Assigned'}${ojtAssignmentStatus.cycleId ? ` · ${ojtAssignmentStatus.cycleId}` : ''}`}
    />
  )
}

export default function ClickHouseDirectoryPanel({ onAccountCreated, onOjtAssigned }) {
  const [zones, setZones] = useState([])
  const [regions, setRegions] = useState([])
  const [stores, setStores] = useState([])

  const [zone, setZone] = useState('')
  const [region, setRegion] = useState('')
  const [storeCode, setStoreCode] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [designation, setDesignation] = useState('')
  const [employmentStatus, setEmploymentStatus] = useState('')

  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionBusyKey, setActionBusyKey] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [setupLinkInfo, setSetupLinkInfo] = useState(null)
  const [copyMessage, setCopyMessage] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  const [storeReviewers, setStoreReviewers] = useState([])
  const [reviewerRole, setReviewerRole] = useState('store-manager')
  const [reviewerEmployeeKey, setReviewerEmployeeKey] = useState('')
  const [reviewerReason, setReviewerReason] = useState('')

  useEffect(() => {
    let active = true
    adminApi.getDirectoryZones()
      .then((data) => { if (active) setZones(data.zones || []) })
      .catch(() => { if (active) setZones([]) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    adminApi.getDirectoryRegions(zone)
      .then((data) => { if (active) setRegions(data.regions || []) })
      .catch(() => { if (active) setRegions([]) })
    return () => { active = false }
  }, [zone])

  useEffect(() => {
    let active = true
    adminApi.getDirectoryStores({ zone, region })
      .then((data) => { if (active) setStores(data.stores || []) })
      .catch(() => { if (active) setStores([]) })
    return () => { active = false }
  }, [zone, region])

  useEffect(() => {
    if (!storeCode) {
      const clearTask = window.setTimeout(() => setStoreReviewers([]), 0)
      return () => window.clearTimeout(clearTask)
    }
    let active = true
    adminApi.getStoreReviewers(storeCode)
      .then((data) => { if (active) setStoreReviewers(data.reviewers || []) })
      .catch(() => { if (active) setStoreReviewers([]) })
    return () => { active = false }
  }, [storeCode, reloadTick])

  useEffect(() => {
    let active = true
    const task = window.setTimeout(() => {
      if (!active) return
      setLoading(true)
      setError('')
      adminApi.getDirectoryEmployees({
        zone,
        region,
        storeCode,
        search,
        designation,
        employmentStatus,
        page,
        limit: DIRECTORY_PAGE_SIZE,
      })
        .then((data) => {
          if (!active) return
          setItems(data.items || [])
          setTotal(data.pagination?.total || 0)
          setTotalPages(data.pagination?.totalPages || 0)
        })
        .catch((cause) => {
          if (!active) return
          setItems([])
          setTotal(0)
          setTotalPages(0)
          setError(cause.message || 'Employee directory could not be loaded.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 0)
    return () => {
      active = false
      window.clearTimeout(task)
    }
  }, [zone, region, storeCode, search, designation, employmentStatus, page, reloadTick])

  function handleZoneChange(nextZone) {
    setZone(nextZone)
    setRegion('')
    setStoreCode('')
    setPage(1)
  }

  function handleRegionChange(nextRegion) {
    setRegion(nextRegion)
    setStoreCode('')
    setPage(1)
  }

  function handleStoreChange(nextStore) {
    setStoreCode(nextStore)
    setPage(1)
  }

  function clearFilters() {
    setZone('')
    setRegion('')
    setStoreCode('')
    setSearchInput('')
    setSearch('')
    setDesignation('')
    setEmploymentStatus('')
    setPage(1)
  }

  function submitSearch(event) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  async function handleCreateAccount(emp) {
    setActionBusyKey(`create:${emp.EMP_CODE}`)
    setActionError('')
    setActionMessage('')
    setSetupLinkInfo(null)
    setCopyMessage('')
    try {
      const response = await adminApi.createUser({
        employeeKey: emp.EMP_CODE,
        displayName: emp.EMPLOYEE_NAME || emp.EMP_CODE,
        designation: emp.provisionableRole?.designation || emp.DESIGNATION_NAME,
        ...(emp.STORE_CODE || emp.STORE_NAME ? { homeStoreKey: emp.STORE_CODE || emp.STORE_NAME } : {}),
        ...(emp.REGION ? { regionKey: emp.REGION } : {}),
        ...(emp.ZONE ? { zoneKey: emp.ZONE } : {}),
      })
      setActionMessage(`Login account created for ${emp.EMPLOYEE_NAME || emp.EMP_CODE} (${emp.EMP_CODE}).`)
      const resolvedSetupLink = response?.setupLink
        || (response?.setupToken ? `${window.location.origin}/#/setup?token=${encodeURIComponent(response.setupToken)}` : '')
      if (resolvedSetupLink) {
        setSetupLinkInfo({
          employeeKey: emp.EMP_CODE,
          setupLink: resolvedSetupLink,
          expiresAt: response.setupTokenExpiresAt,
        })
      }
      setReloadTick((tick) => tick + 1)
      if (typeof onAccountCreated === 'function') onAccountCreated()
    } catch (cause) {
      setActionError(cause.message || `Could not create account for ${emp.EMP_CODE}.`)
    } finally {
      setActionBusyKey('')
    }
  }

  async function handleAssignOjt(emp) {
    setActionBusyKey(`assign:${emp.EMP_CODE}`)
    setActionError('')
    setActionMessage('')
    try {
      await adminApi.createOjtAssignment({
        employeeKey: emp.EMP_CODE,
        assignmentType: 'initial',
      })
      setActionMessage(`Conversion OJT checklist assigned to ${emp.EMPLOYEE_NAME || emp.EMP_CODE} (${emp.EMP_CODE}).`)
      setReloadTick((tick) => tick + 1)
      if (typeof onOjtAssigned === 'function') onOjtAssigned()
    } catch (cause) {
      setActionError(cause.message || `Could not assign Conversion OJT to ${emp.EMP_CODE}.`)
    } finally {
      setActionBusyKey('')
    }
  }

  async function handleAssignReviewer(event) {
    event.preventDefault()
    if (!storeCode || !reviewerEmployeeKey.trim() || !reviewerReason.trim()) return
    setActionBusyKey(`reviewer:${storeCode}`)
    setActionError('')
    setActionMessage('')
    try {
      await adminApi.assignStoreReviewer(storeCode, {
        roleCode: reviewerRole,
        employeeKey: reviewerEmployeeKey.trim(),
        reason: reviewerReason.trim(),
      })
      setActionMessage(`Appointed ${reviewerEmployeeKey.trim()} as Store Manager / ASM reviewer for store ${storeCode}.`)
      setReviewerEmployeeKey('')
      setReviewerReason('')
      setReloadTick((tick) => tick + 1)
    } catch (cause) {
      setActionError(cause.message || 'Could not assign store reviewer.')
    } finally {
      setActionBusyKey('')
    }
  }

  async function copyDirectorySetupLink() {
    if (!setupLinkInfo?.setupLink) return
    try {
      await navigator.clipboard.writeText(setupLinkInfo.setupLink)
      setCopyMessage('Link copied! Share it privately with the employee.')
    } catch {
      setCopyMessage('Please select and copy the setup link manually.')
    }
  }

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-label="ClickHouse Employee Directory">
      <div className="vm-card" style={{ display: 'grid', gap: 16 }}>
        <div className="vm-card-head" style={{ marginBottom: 0 }}>
          <div>
            <p className="vm-eyebrow" style={{ marginBottom: 2 }}>V-Mart Employee Master Sync</p>
            <h3>Store Staff Directory &amp; Reviewer Mapping</h3>
            <p>
              Search employees by Zone, Region, or Store, create their OJT login in one click, assign initial OJT, or appoint a Store Manager / ASM reviewer. Showing <strong>{total}</strong> employee{total === 1 ? '' : 's'}.
            </p>
          </div>
          <button type="button" className="vm-btn" onClick={clearFilters}>
            <span className="material-symbols-outlined" aria-hidden="true">filter_alt_off</span>
            <span>Clear Filters</span>
          </button>
        </div>

        <form className="vm-form-grid" onSubmit={submitSearch}>
          <div className="vm-field">
            <label htmlFor="dir-zone">Zone</label>
            <select id="dir-zone" className="vm-select" value={zone} onChange={(e) => handleZoneChange(e.target.value)}>
              <option value="">All Zones</option>
              {zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="dir-region">Region</label>
            <select id="dir-region" className="vm-select" value={region} onChange={(e) => handleRegionChange(e.target.value)}>
              <option value="">All Regions</option>
              {regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="dir-store">Store (select to appoint reviewer)</label>
            <select id="dir-store" className="vm-select" value={storeCode} onChange={(e) => handleStoreChange(e.target.value)}>
              <option value="">All Stores</option>
              {stores.map((s) => (
                <option key={s.storeCode} value={s.storeCode}>
                  {s.storeName ? `${s.storeName} (${s.storeCode})` : s.storeCode}
                </option>
              ))}
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="dir-designation">Job Role</label>
            <select id="dir-designation" className="vm-select" value={designation} onChange={(e) => { setDesignation(e.target.value); setPage(1) }}>
              <option value="">All Designations</option>
              <option value="Associate">Associate</option>
              <option value="Floor Manager">Floor Manager</option>
              <option value="Store Manager">Store Manager</option>
              <option value="ASM">ASM</option>
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="dir-status">HR Employment Status</label>
            <select id="dir-status" className="vm-select" value={employmentStatus} onChange={(e) => { setEmploymentStatus(e.target.value); setPage(1) }}>
              <option value="">All Statuses</option>
              <option value="Active">Active</option>
              <option value="On Notice Period">On Notice Period</option>
              <option value="Inactive">Inactive</option>
              <option value="Exited">Exited</option>
            </select>
          </div>
          <div className="vm-field">
            <label htmlFor="dir-search">Search Employee Name or Code</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="dir-search"
                className="vm-input"
                value={searchInput}
                placeholder="Name or EMP code"
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="submit" className="vm-btn-primary">Search</button>
            </div>
          </div>
        </form>
      </div>

      <ActionableErrorBanner error={actionError} context="updating directory employee" onDismiss={() => setActionError('')} />
      <SuccessBanner message={actionMessage} onDismiss={() => setActionMessage('')} />

      {setupLinkInfo && (
        <div className="vm-card" style={{ borderColor: '#F59E0B', background: '#FFFBEB', display: 'grid', gap: 10 }} role="status">
          <strong>One-time password setup link for {setupLinkInfo.employeeKey} (share privately):</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input
              readOnly
              className="vm-input"
              style={{ flex: 1, minWidth: 260, fontFamily: 'var(--font-mono)', fontSize: 12 }}
              value={setupLinkInfo.setupLink}
              onFocus={(e) => e.target.select()}
            />
            <button type="button" className="vm-btn-primary" onClick={copyDirectorySetupLink}>Copy link</button>
            <button type="button" className="vm-btn" onClick={() => setSetupLinkInfo(null)}>Hide</button>
          </div>
          <SuccessBanner message={copyMessage} />
        </div>
      )}

      {storeCode && (
        <div className="vm-card" aria-label="Store Reviewer Provisioning" style={{ display: 'grid', gap: 14, borderColor: 'var(--primary-border)' }}>
          <div className="vm-card-head" style={{ marginBottom: 0 }}>
            <div>
              <p className="vm-eyebrow" style={{ marginBottom: 2 }}>Store Approval Chain</p>
              <h3>Store Manager / ASM Reviewer for Store {storeCode}</h3>
              <p>Every store needs an active Store Manager / ASM reviewer to review Floor Manager checklists and give final approval on Associate checklists.</p>
            </div>
          </div>

          {storeReviewers.length === 0 ? (
            <div className="vm-warning-callout">
              <span className="material-symbols-outlined" aria-hidden="true">warning</span>
              <span>No active reviewer is assigned to store <strong>{storeCode}</strong> yet. Use the form below to appoint one.</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {storeReviewers.map((r) => (
                <div key={r.id} className="vm-card-muted" style={{ padding: '10px 14px' }}>
                  <strong>{r.user?.displayName || r.employeeKey}</strong>{' '}
                  <span className="vm-mono-code">{r.employeeKey}</span>
                  <div className="vm-help-text">Active Store Manager / ASM Reviewer</div>
                </div>
              ))}
            </div>
          )}

          <form className="vm-form-grid" onSubmit={handleAssignReviewer}>
            <div className="vm-field">
              <label htmlFor="rev-role">Reviewer Role</label>
              <select id="rev-role" className="vm-select" value={reviewerRole} onChange={(e) => setReviewerRole(e.target.value)}>
                <option value="store-manager">Store Manager / ASM (Store Reviewer)</option>
              </select>
            </div>
            <div className="vm-field">
              <label htmlFor="rev-emp">Employee Code (must have an active account)</label>
              <input
                id="rev-emp"
                className="vm-input"
                value={reviewerEmployeeKey}
                placeholder="e.g. EMP2041"
                onChange={(e) => setReviewerEmployeeKey(e.target.value)}
                required
              />
            </div>
            <div className="vm-field">
              <label htmlFor="rev-reason">Reason for appointment</label>
              <input
                id="rev-reason"
                className="vm-input"
                value={reviewerReason}
                placeholder="e.g. Appointed Store Manager for VM014"
                onChange={(e) => setReviewerReason(e.target.value)}
                required
              />
            </div>
            <div className="vm-field" style={{ alignSelf: 'end' }}>
              <button type="submit" className="vm-btn-primary" disabled={actionBusyKey === `reviewer:${storeCode}`}>
                {actionBusyKey === `reviewer:${storeCode}` ? 'Assigning…' : 'Appoint Store Reviewer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!storeCode && (
        <div className="vm-info-callout">
          <span className="material-symbols-outlined" aria-hidden="true">storefront</span>
          <span>Tip: Select a specific <strong>Store</strong> in the filter above to inspect or appoint that store’s Store Manager / ASM reviewer.</span>
        </div>
      )}

      {loading && <div className="vm-card" role="status">Loading employee directory…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading the employee directory" onRetry={() => setReloadTick((t) => t + 1)} />
      )}
      {!loading && !error && items.length === 0 && (
        <div className="vm-card">
          <strong>No employees match these filters</strong>
          <p className="vm-help-text" style={{ margin: '4px 0 0' }}>Try clearing a filter or searching with fewer characters.</p>
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="vm-card" style={{ display: 'grid', gap: 14 }}>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Role &amp; Store</th>
                  <th>HR Status</th>
                  <th>Login Account</th>
                  <th>Conversion OJT</th>
                  <th>Next Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((emp) => {
                  const isOjtLearnerRole = ['associate', 'floor-manager'].includes(emp.provisionableRole?.roleCode)
                  const canCreate = !emp.accountStatus?.exists && emp.eligibility?.eligible && Boolean(emp.provisionableRole)
                  const hasActiveAssignment = emp.ojtAssignmentStatus?.exists
                    && !['completed', 'expired'].includes(String(emp.ojtAssignmentStatus.status || '').toLowerCase())
                  const canAssign = Boolean(emp.accountStatus?.exists && emp.accountStatus?.active && !emp.accountStatus?.passwordSetupPending)
                    && isOjtLearnerRole
                    && !hasActiveAssignment

                  let createDisabledReason = ''
                  if (!emp.accountStatus?.exists) {
                    if (!emp.eligibility?.eligible) {
                      createDisabledReason = `Ineligible HR status (${emp.EMPLOYMENT_STATUS || 'Unknown'})`
                    } else if (!emp.provisionableRole) {
                      createDisabledReason = `Role "${emp.DESIGNATION_NAME || 'Unknown'}" does not use OJT`
                    }
                  }

                  return (
                    <tr key={emp.EMP_CODE}>
                      <td>
                        <strong>{emp.EMPLOYEE_NAME || '—'}</strong>
                        <div><span className="vm-mono-code">{emp.EMP_CODE}</span></div>
                      </td>
                      <td>
                        <div><strong>{emp.DESIGNATION_NAME || '—'}</strong></div>
                        <div className="vm-help-text">
                          {[emp.STORE_NAME || emp.STORE_CODE, emp.REGION, emp.ZONE].filter(Boolean).join(' · ') || 'No store mapped'}
                        </div>
                      </td>
                      <td><StatusBadge status={emp.EMPLOYMENT_STATUS || 'Active'} label={emp.EMPLOYMENT_STATUS || 'Unknown'} /></td>
                      <td><AccountBadge accountStatus={emp.accountStatus} /></td>
                      <td><OjtStatusBadge ojtAssignmentStatus={emp.ojtAssignmentStatus} /></td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                          {!emp.accountStatus?.exists && (
                            canCreate ? (
                              <button
                                type="button"
                                className="vm-btn-primary"
                                disabled={actionBusyKey === `create:${emp.EMP_CODE}`}
                                onClick={() => handleCreateAccount(emp)}
                              >
                                {actionBusyKey === `create:${emp.EMP_CODE}` ? 'Creating…' : 'Create Login'}
                              </button>
                            ) : (
                              <span className="vm-help-text">{createDisabledReason}</span>
                            )
                          )}
                          {emp.accountStatus?.exists && (
                            canAssign ? (
                              <button
                                type="button"
                                className="vm-btn"
                                disabled={actionBusyKey === `assign:${emp.EMP_CODE}`}
                                onClick={() => handleAssignOjt(emp)}
                              >
                                {actionBusyKey === `assign:${emp.EMP_CODE}` ? 'Assigning…' : 'Assign OJT'}
                              </button>
                            ) : (
                              <span className="vm-help-text">
                                {hasActiveAssignment
                                  ? 'OJT already active'
                                  : emp.accountStatus.passwordSetupPending
                                    ? 'Needs password setup first'
                                    : !emp.accountStatus.active
                                      ? 'Account deactivated'
                                      : 'No OJT checklist for this role'}
                              </span>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="user-pagination" aria-label="ClickHouse directory pagination">
              <span>Page {page} of {totalPages}</span>
              <div>
                <button type="button" className="retry-button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className="retry-button" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
