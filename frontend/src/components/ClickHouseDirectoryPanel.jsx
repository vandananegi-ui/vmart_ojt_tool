import { useEffect, useState } from 'react'
import { adminApi } from '../services/api'

const DIRECTORY_PAGE_SIZE = 25

function accountStatusLabel(accountStatus) {
  if (!accountStatus?.exists) return 'Not created'
  if (!accountStatus.active) return 'Inactive'
  if (accountStatus.passwordSetupPending) return 'Active (setup pending)'
  return 'Active'
}

function assignmentStatusLabel(ojtAssignmentStatus) {
  if (!ojtAssignmentStatus?.exists) return 'Not assigned'
  return `${ojtAssignmentStatus.status || 'Assigned'}${ojtAssignmentStatus.cycleId ? ` (${ojtAssignmentStatus.cycleId})` : ''}`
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
  const [reloadTick, setReloadTick] = useState(0)
  const [storeReviewers, setStoreReviewers] = useState([])
  const [reviewerRole, setReviewerRole] = useState('floor-manager')
  const [reviewerEmployeeKey, setReviewerEmployeeKey] = useState('')
  const [reviewerReason, setReviewerReason] = useState('')

  useEffect(() => {
    let active = true
    adminApi.getDirectoryZones()
      .then((data) => {
        if (active) setZones(data.zones || [])
      })
      .catch(() => {
        if (active) setZones([])
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    adminApi.getDirectoryRegions(zone)
      .then((data) => {
        if (active) setRegions(data.regions || [])
      })
      .catch(() => {
        if (active) setRegions([])
      })
    return () => { active = false }
  }, [zone])

  useEffect(() => {
    let active = true
    adminApi.getDirectoryStores({ zone, region })
      .then((data) => {
        if (active) setStores(data.stores || [])
      })
      .catch(() => {
        if (active) setStores([])
      })
    return () => { active = false }
  }, [zone, region])

  useEffect(() => {
    if (!storeCode) {
      setStoreReviewers([])
      return
    }
    let active = true
    adminApi.getStoreReviewers(storeCode)
      .then((data) => {
        if (active) setStoreReviewers(data.reviewers || [])
      })
      .catch(() => {
        if (active) setStoreReviewers([])
      })
    return () => { active = false }
  }, [storeCode, reloadTick])

  useEffect(() => {
    let active = true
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
        setError(cause.message || 'ClickHouse employee directory could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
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
    try {
      const response = await adminApi.createUser({
        employeeKey: emp.EMP_CODE,
        displayName: emp.EMPLOYEE_NAME || emp.EMP_CODE,
        designation: emp.provisionableRole?.designation || emp.DESIGNATION_NAME,
      })
      setActionMessage(`Application account created for ${emp.EMP_CODE} (${emp.EMPLOYEE_NAME || emp.EMP_CODE}).`)
      if (response?.setupLink) {
        setSetupLinkInfo({
          employeeKey: emp.EMP_CODE,
          setupLink: response.setupLink,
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
      setActionMessage(`Conversion OJT assigned to ${emp.EMP_CODE} (${emp.EMPLOYEE_NAME || emp.EMP_CODE}).`)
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
      setActionMessage(`Assigned ${reviewerEmployeeKey.trim()} as ${reviewerRole} for store ${storeCode}.`)
      setReviewerEmployeeKey('')
      setReviewerReason('')
      setReloadTick((tick) => tick + 1)
    } catch (cause) {
      setActionError(cause.message || 'Could not assign store reviewer.')
    } finally {
      setActionBusyKey('')
    }
  }

  return (
    <section className="panel" aria-label="ClickHouse Employee Directory">
      <div className="panel-header">
        <div>
          <h2>ClickHouse Employee Directory</h2>
          <p className="panel-subtitle">
            Read-only organisation directory from ClickHouse (<code>vmart_employee.employee_master</code>). Showing {total} matching employee{total === 1 ? '' : 's'}.
          </p>
        </div>
        <button type="button" className="retry-button" onClick={clearFilters}>Clear Filters</button>
      </div>

      <form className="user-filter-bar" onSubmit={submitSearch}>
        <div>
          <label htmlFor="dir-zone">Zone</label>
          <select id="dir-zone" value={zone} onChange={(e) => handleZoneChange(e.target.value)}>
            <option value="">All Zones</option>
            {zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="dir-region">Region</label>
          <select id="dir-region" value={region} onChange={(e) => handleRegionChange(e.target.value)}>
            <option value="">All Regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="dir-store">Store</label>
          <select id="dir-store" value={storeCode} onChange={(e) => handleStoreChange(e.target.value)}>
            <option value="">All Stores</option>
            {stores.map((s) => (
              <option key={s.storeCode} value={s.storeCode}>
                {s.storeName ? `${s.storeName} (${s.storeCode})` : s.storeCode}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dir-designation">Designation</label>
          <select id="dir-designation" value={designation} onChange={(e) => { setDesignation(e.target.value); setPage(1) }}>
            <option value="">All Designations</option>
            <option value="Associate">Associate</option>
            <option value="Floor Manager">Floor Manager</option>
            <option value="Store Manager">Store Manager</option>
            <option value="ASM">ASM</option>
          </select>
        </div>
        <div>
          <label htmlFor="dir-status">Employment Status</label>
          <select id="dir-status" value={employmentStatus} onChange={(e) => { setEmploymentStatus(e.target.value); setPage(1) }}>
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="On Notice Period">On Notice Period</option>
            <option value="Inactive">Inactive</option>
            <option value="Exited">Exited</option>
          </select>
        </div>
        <div>
          <label htmlFor="dir-search">Search Code / Name</label>
          <input
            id="dir-search"
            value={searchInput}
            placeholder="Employee code or name"
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <div className="filter-actions">
          <button type="submit" className="primary-button">Search</button>
        </div>
      </form>

      {actionError && <p className="field-error" role="alert">{actionError}</p>}
      {actionMessage && <p className="status-banner" role="status">{actionMessage}</p>}
      {setupLinkInfo && (
        <div className="setup-link-box" role="status">
          <p><strong>One-time password setup link for {setupLinkInfo.employeeKey}:</strong></p>
          <code>{setupLinkInfo.setupLink}</code>
        </div>
      )}

      {loading && <p>Loading ClickHouse employee directory…</p>}
      {!loading && error && <p className="field-error" role="alert">{error}</p>}
      {!loading && !error && items.length === 0 && (
        <p className="empty-state">No employees matched the selected ClickHouse directory filters.</p>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Employee Code</th>
                <th>Employee Name</th>
                <th>Designation</th>
                <th>Employment Status</th>
                <th>Store Code</th>
                <th>Store Name</th>
                <th>Region</th>
                <th>Zone</th>
                <th>App Account</th>
                <th>Conversion OJT</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((emp) => {
                const canCreate = !emp.accountStatus?.exists && emp.eligibility?.eligible && Boolean(emp.provisionableRole)
                const hasActiveAssignment = emp.ojtAssignmentStatus?.exists
                  && !['completed', 'expired'].includes(String(emp.ojtAssignmentStatus.status || '').toLowerCase())
                const canAssign = Boolean(emp.accountStatus?.exists && emp.accountStatus?.active && !emp.accountStatus?.passwordSetupPending)
                  && Boolean(emp.provisionableRole)
                  && !hasActiveAssignment

                let createDisabledReason = ''
                if (!emp.accountStatus?.exists) {
                  if (!emp.eligibility?.eligible) {
                    createDisabledReason = `Ineligible status (${emp.EMPLOYMENT_STATUS || 'Unknown'})`
                  } else if (!emp.provisionableRole) {
                    createDisabledReason = `Unsupported designation (${emp.DESIGNATION_NAME || 'Unknown'})`
                  }
                }

                return (
                  <tr key={emp.EMP_CODE}>
                    <td><code>{emp.EMP_CODE}</code></td>
                    <td>{emp.EMPLOYEE_NAME || '—'}</td>
                    <td>{emp.DESIGNATION_NAME || '—'}</td>
                    <td>{emp.EMPLOYMENT_STATUS || '—'}</td>
                    <td>{emp.STORE_CODE || '—'}</td>
                    <td>{emp.STORE_NAME || '—'}</td>
                    <td>{emp.REGION || '—'}</td>
                    <td>{emp.ZONE || '—'}</td>
                    <td>{accountStatusLabel(emp.accountStatus)}</td>
                    <td>{assignmentStatusLabel(emp.ojtAssignmentStatus)}</td>
                    <td>
                      <div className="row-actions">
                        {!emp.accountStatus?.exists && (
                          canCreate ? (
                            <button
                              type="button"
                              className="primary-button"
                              disabled={actionBusyKey === `create:${emp.EMP_CODE}`}
                              onClick={() => handleCreateAccount(emp)}
                            >
                              {actionBusyKey === `create:${emp.EMP_CODE}` ? 'Creating…' : 'Create Account'}
                            </button>
                          ) : (
                            <span className="muted-note" title={createDisabledReason}>{createDisabledReason}</span>
                          )
                        )}
                        {emp.accountStatus?.exists && (
                          canAssign ? (
                            <button
                              type="button"
                              className="retry-button"
                              disabled={actionBusyKey === `assign:${emp.EMP_CODE}`}
                              onClick={() => handleAssignOjt(emp)}
                            >
                              {actionBusyKey === `assign:${emp.EMP_CODE}` ? 'Assigning…' : 'Assign OJT'}
                            </button>
                          ) : (
                            <span className="muted-note">
                              {hasActiveAssignment ? 'OJT active' : (emp.accountStatus.passwordSetupPending ? 'Setup pending' : (!emp.accountStatus.active ? 'Account inactive' : 'Unsupported role'))}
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
      )}

      {totalPages > 1 && (
        <div className="user-pagination" aria-label="ClickHouse directory pagination">
          <span>Page {page} of {totalPages}</span>
          <div>
            <button type="button" className="retry-button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button type="button" className="retry-button" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}

      {storeCode && (
        <div className="panel" style={{ marginTop: '1rem' }} aria-label="Store Reviewer Provisioning">
          <h3>Store Reviewer Provisioning ({storeCode})</h3>
          <p className="panel-subtitle">
            Assign one active Store Manager / ASM (L1) for store <code>{storeCode}</code>.
          </p>
          {storeReviewers.length === 0 ? (
            <p className="empty-state">No active store reviewers assigned yet.</p>
          ) : (
            <ul>
              {storeReviewers.map((r) => (
                <li key={r.id}>
                  <strong>{r.roleCode}</strong>: <code>{r.employeeKey}</code> ({r.user?.displayName || '—'})
                </li>
              ))}
            </ul>
          )}
          <form className="user-filter-bar" onSubmit={handleAssignReviewer}>
            <div>
              <label htmlFor="rev-role">Reviewer Role</label>
              <select id="rev-role" value={reviewerRole} onChange={(e) => setReviewerRole(e.target.value)}>
                <option value="store-manager">Store Manager / ASM (L1 Associate &amp; L1 FM)</option>
              </select>
            </div>
            <div>
              <label htmlFor="rev-emp">Employee Code</label>
              <input
                id="rev-emp"
                value={reviewerEmployeeKey}
                placeholder="Active employee code"
                onChange={(e) => setReviewerEmployeeKey(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="rev-reason">Reason</label>
              <input
                id="rev-reason"
                value={reviewerReason}
                placeholder="Store reviewer assignment reason"
                onChange={(e) => setReviewerReason(e.target.value)}
                required
              />
            </div>
            <div className="filter-actions">
              <button type="submit" className="primary-button" disabled={actionBusyKey === `reviewer:${storeCode}`}>
                {actionBusyKey === `reviewer:${storeCode}` ? 'Assigning…' : 'Assign Reviewer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
