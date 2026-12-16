import { useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import ClickHouseDirectoryPanel from './ClickHouseDirectoryPanel'

const PAGE_SIZE = 25

function Pagination({ page, totalPages, onPageChange, label }) {
  if (totalPages <= 1) return null
  return <div className="user-pagination" aria-label={label}>
    <span>Page {page} of {totalPages}</span>
    <div>
      <button type="button" className="retry-button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
      <button type="button" className="retry-button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
    </div>
  </div>
}

function formatDate(value) {
  if (!value) return 'Unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}

function scopeLabel(scope) {
  return scope?.type && scope?.id ? `${scope.type}: ${scope.id}` : '—'
}

function displayAction(action) {
  if (action === 'granted') return 'Assigned'
  if (action === 'revoked') return 'Revoked'
  return action || '—'
}

function RoleAssignmentRow({ assignment, onRevoked }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function revoke(event) {
    event.preventDefault()
    if (!window.confirm(`Revoke the ${assignment.roleCode} role assignment?`)) return
    setBusy(true)
    setError('')
    try {
      await adminApi.revokeRole(assignment.id, reason.trim())
      onRevoked()
    } catch (cause) {
      setError(cause.message || 'Role assignment could not be revoked.')
    } finally {
      setBusy(false)
    }
  }

  return <article className="active-role-assignment">
    <div className="role-history-event-title"><strong>{assignment.roleCode}</strong><span>{scopeLabel(assignment.scope)}</span></div>
    <p>Assigned {formatDate(assignment.assignedAt)} by {assignment.grantedByEmployeeKey || '—'}</p>
    {assignment.roleCode === 'super-admin'
      ? <p className="role-empty-detail">Super Admin assignments are protected from this interface.</p>
      : <form className="role-revoke-form" onSubmit={revoke}>
        <label htmlFor={`revoke-reason-${assignment.id}`}>Reason to revoke</label>
        <div>
          <input id={`revoke-reason-${assignment.id}`} value={reason} maxLength={240} required onChange={(event) => { setReason(event.target.value); setError('') }} />
          <button className="return-button" type="submit" disabled={busy || !reason.trim()}>{busy ? 'Revoking…' : 'Revoke'}</button>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </form>}
  </article>
}

export default function UserManagement({ roles = [] }) {
  const [searchInput, setSearchInput] = useState('')
  const [designationInput, setDesignationInput] = useState('')
  const [statusInput, setStatusInput] = useState('')
  const [search, setSearch] = useState('')
  const [designation, setDesignation] = useState('')
  const [status, setStatus] = useState('')
  const [users, setUsers] = useState([])
  const [userPage, setUserPage] = useState(1)
  const [userTotalPages, setUserTotalPages] = useState(0)
  const [userTotal, setUserTotal] = useState(0)
  const [usersLoading, setUsersLoading] = useState(true)
  const [usersError, setUsersError] = useState('')
  const [usersRetry, setUsersRetry] = useState(0)
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState('')
  const [employee, setEmployee] = useState(null)
  const [employeeLoading, setEmployeeLoading] = useState(false)
  const [employeeError, setEmployeeError] = useState('')
  const [employeeRetry, setEmployeeRetry] = useState(0)
  const [roleAssignments, setRoleAssignments] = useState([])
  const [roleAssignmentsLoading, setRoleAssignmentsLoading] = useState(false)
  const [roleAssignmentsError, setRoleAssignmentsError] = useState('')
  const [roleAssignmentsRetry, setRoleAssignmentsRetry] = useState(0)
  const [history, setHistory] = useState([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotalPages, setHistoryTotalPages] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRetry, setHistoryRetry] = useState(0)
  const [accountHistory, setAccountHistory] = useState([])
  const [accountHistoryPage, setAccountHistoryPage] = useState(1)
  const [accountHistoryTotalPages, setAccountHistoryTotalPages] = useState(0)
  const [accountHistoryLoading, setAccountHistoryLoading] = useState(false)
  const [accountHistoryError, setAccountHistoryError] = useState('')
  const [accountHistoryRetry, setAccountHistoryRetry] = useState(0)
  const [showCreate, setShowCreate] = useState(false)
  const [createForm, setCreateForm] = useState({ employeeKey: '', displayName: '', designation: '' })
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({ displayName: '', designation: '' })
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState('')
  const [statusBusy, setStatusBusy] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [setupLink, setSetupLink] = useState(null)
  const [copyMessage, setCopyMessage] = useState('')
  const [grantRoleCode, setGrantRoleCode] = useState('associate')
  const [grantReason, setGrantReason] = useState('')
  const [grantBusy, setGrantBusy] = useState(false)
  const [grantError, setGrantError] = useState('')
  const [grantMessage, setGrantMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    adminApi.searchUsers({ search, designation, status, page: userPage, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return
        setUsers(Array.isArray(result.items) ? result.items : [])
        setUserTotalPages(result.totalPages || 0)
        setUserTotal(result.total || 0)
      })
      .catch((cause) => { if (!cancelled) setUsersError(cause.message || 'Employee accounts could not be loaded.') })
      .finally(() => { if (!cancelled) setUsersLoading(false) })
    return () => { cancelled = true }
  }, [search, designation, status, userPage, usersRetry])

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined
    let cancelled = false
    adminApi.getUser(selectedEmployeeKey)
      .then((result) => { if (!cancelled) setEmployee(result.employee) })
      .catch((cause) => { if (!cancelled) setEmployeeError(cause.message || 'Employee details could not be loaded.') })
      .finally(() => { if (!cancelled) setEmployeeLoading(false) })
    return () => { cancelled = true }
  }, [selectedEmployeeKey, employeeRetry])

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined
    let cancelled = false
    adminApi.getUserRoleAssignments(selectedEmployeeKey)
      .then((result) => { if (!cancelled) setRoleAssignments(Array.isArray(result.items) ? result.items : []) })
      .catch((cause) => { if (!cancelled) setRoleAssignmentsError(cause.message || 'Role assignments could not be loaded.') })
      .finally(() => { if (!cancelled) setRoleAssignmentsLoading(false) })
    return () => { cancelled = true }
  }, [selectedEmployeeKey, roleAssignmentsRetry])

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined
    let cancelled = false
    adminApi.getUserRoleHistory(selectedEmployeeKey, { page: historyPage, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return
        setHistory(Array.isArray(result.items) ? result.items : [])
        setHistoryTotalPages(result.totalPages || 0)
      })
      .catch((cause) => { if (!cancelled) setHistoryError(cause.message || 'Role history could not be loaded.') })
      .finally(() => { if (!cancelled) setHistoryLoading(false) })
    return () => { cancelled = true }
  }, [selectedEmployeeKey, historyPage, historyRetry])

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined
    let cancelled = false
    adminApi.getUserAccountHistory(selectedEmployeeKey, { page: accountHistoryPage, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return
        setAccountHistory(Array.isArray(result.items) ? result.items : [])
        setAccountHistoryTotalPages(result.totalPages || 0)
      })
      .catch((cause) => { if (!cancelled) setAccountHistoryError(cause.message || 'Account history could not be loaded.') })
      .finally(() => { if (!cancelled) setAccountHistoryLoading(false) })
    return () => { cancelled = true }
  }, [selectedEmployeeKey, accountHistoryPage, accountHistoryRetry])

  function submitSearch(event) {
    event.preventDefault()
    if (searchInput.trim().length > 120 || designationInput.trim().length > 80) return
    setUsersLoading(true)
    setUsersError('')
    setSearch(searchInput.trim())
    setDesignation(designationInput.trim())
    setStatus(statusInput)
    setUserPage(1)
  }

  function selectUser(employeeKey) {
    setSelectedEmployeeKey(employeeKey)
    setEmployee(null)
    setEmployeeLoading(true)
    setEmployeeError('')
    setRoleAssignments([])
    setRoleAssignmentsLoading(true)
    setRoleAssignmentsError('')
    setHistory([])
    setHistoryPage(1)
    setHistoryLoading(true)
    setHistoryError('')
    setAccountHistory([])
    setAccountHistoryPage(1)
    setAccountHistoryLoading(true)
    setAccountHistoryError('')
    setActionMessage('')
    setStatusError('')
    setEditing(false)
  }

  function retryUsers() {
    setUsersError('')
    setUsersLoading(true)
    setUsersRetry((value) => value + 1)
  }

  function refreshSelected() {
    setEmployeeError('')
    setEmployeeLoading(true)
    setRoleAssignmentsError('')
    setRoleAssignmentsLoading(true)
    setHistoryError('')
    setHistoryLoading(true)
    setAccountHistoryError('')
    setAccountHistoryLoading(true)
    setEmployeeRetry((value) => value + 1)
    setRoleAssignmentsRetry((value) => value + 1)
    setHistoryRetry((value) => value + 1)
    setAccountHistoryRetry((value) => value + 1)
    retryUsers()
  }

  function changeUserPage(page) {
    setSelectedEmployeeKey('')
    setEmployee(null)
    setUsers([])
    setUsersLoading(true)
    setUsersError('')
    setUserPage(page)
  }

  function changeHistoryPage(page) {
    setHistoryLoading(true)
    setHistoryError('')
    setHistoryPage(page)
  }

  function changeAccountHistoryPage(page) {
    setAccountHistoryLoading(true)
    setAccountHistoryError('')
    setAccountHistoryPage(page)
  }

  async function createEmployee(event) {
    event.preventDefault()
    setCreateBusy(true)
    setCreateError('')
    try {
      const result = await adminApi.createUser({
        employeeKey: createForm.employeeKey.trim(),
        displayName: createForm.displayName.trim(),
        designation: createForm.designation.trim(),
      })
      setSetupLink({
        employeeKey: result.employee.employeeKey,
        url: `${window.location.origin}/#/setup?token=${encodeURIComponent(result.setupToken)}`,
        expiresAt: result.setupTokenExpiresAt,
      })
      setCopyMessage('')
      setCreateForm({ employeeKey: '', displayName: '', designation: '' })
      setShowCreate(false)
      setSearchInput('')
      setDesignationInput('')
      setStatusInput('')
      setSearch('')
      setDesignation('')
      setStatus('')
      setUserPage(1)
      setUsersLoading(true)
      setUsersError('')
      setUsersRetry((value) => value + 1)
      selectUser(result.employee.employeeKey)
    } catch (cause) {
      setCreateError(cause.message || 'Employee account could not be created.')
    } finally {
      setCreateBusy(false)
    }
  }

  function beginEdit() {
    if (!employee) return
    setEditForm({ displayName: employee.displayName || '', designation: employee.designation || '' })
    setEditError('')
    setEditing(true)
  }

  async function saveEdit(event) {
    event.preventDefault()
    setEditBusy(true)
    setEditError('')
    try {
      await adminApi.updateUser(selectedEmployeeKey, {
        displayName: editForm.displayName.trim(),
        designation: editForm.designation.trim(),
      })
      setEditing(false)
      setActionMessage('Employee details updated.')
      refreshSelected()
    } catch (cause) {
      setEditError(cause.message || 'Employee details could not be updated.')
    } finally {
      setEditBusy(false)
    }
  }

  async function changeStatus() {
    if (!employee) return
    const nextStatus = employee.status === 'active' ? 'disabled' : 'active'
    const action = nextStatus === 'disabled' ? 'Deactivate' : 'Activate'
    const message = nextStatus === 'disabled'
      ? 'This employee will be prevented from signing in, and their active sessions will be revoked. Continue?'
      : 'This employee will be allowed to sign in again. Continue?'
    if (!window.confirm(`${action} ${employee.displayName || employee.employeeKey}? ${message}`)) return
    setStatusBusy(true)
    setStatusError('')
    setActionMessage('')
    try {
      const result = await adminApi.setUserStatus(selectedEmployeeKey, nextStatus)
      setEmployee(result.employee)
      setActionMessage(result.warning || `Account ${nextStatus === 'disabled' ? 'deactivated' : 'activated'}.${result.sessionsInvalidated ? '' : ' Session revocation needs follow-up.'}`)
      refreshSelected()
    } catch (cause) {
      setStatusError(cause.message || 'Account status could not be changed.')
    } finally {
      setStatusBusy(false)
    }
  }

  async function issueSetupLink() {
    if (!employee) return
    const reissuing = employee.setupLinkActive
    if (reissuing && !window.confirm('This replaces the current setup link. The previous link will stop working. Continue?')) return
    setStatusError('')
    setActionMessage('')
    try {
      const result = await adminApi.issueSetupLink(selectedEmployeeKey)
      setSetupLink({
        employeeKey: result.employeeKey,
        url: `${window.location.origin}/#/setup?token=${encodeURIComponent(result.setupToken)}`,
        expiresAt: result.setupTokenExpiresAt,
      })
      setCopyMessage('')
      setActionMessage('A new password setup link was issued. It is shown only in this screen.')
      refreshSelected()
    } catch (cause) {
      setStatusError(cause.message || 'Password setup link could not be issued.')
    }
  }

  async function copySetupLink() {
    try {
      await navigator.clipboard.writeText(setupLink.url)
      setCopyMessage('Setup link copied. Share it only through an approved private channel.')
    } catch {
      setCopyMessage('Copy was unavailable. Select and copy the link manually, and share it only through an approved private channel.')
    }
  }

  const selectedUser = employee || users.find((user) => user.employeeKey === selectedEmployeeKey)
  const designationKey = selectedUser?.designation?.trim().toLowerCase()
  const expectedEmployeeRoleCode = designationKey === 'associate' ? 'associate'
    : designationKey === 'floor manager' ? 'floor-manager' : null
  const grantableRoles = roles.filter((role) => role.code !== 'super-admin'
    && role.code === expectedEmployeeRoleCode
    && role.scopeTypes?.includes('self')
    && role.permissions?.includes('conversion.assignment.submit.self')
    && !roleAssignments.some((assignment) => assignment.roleCode === role.code
      && assignment.scope?.type === 'self'
      && assignment.scope?.id === selectedEmployeeKey))
  const selectedGrantRoleCode = grantableRoles.some((role) => role.code === grantRoleCode)
    ? grantRoleCode
    : grantableRoles[0]?.code || ''

  async function grantSelectedRole(event) {
    event.preventDefault()
    if (!selectedUser || selectedUser.status !== 'active' || !selectedUser.hasLinkedIdentity
      || roleAssignmentsLoading || !selectedGrantRoleCode) return
    setGrantBusy(true)
    setGrantError('')
    setGrantMessage('')
    try {
      await adminApi.grantRole({
        employeeKey: selectedEmployeeKey,
        roleCode: selectedGrantRoleCode,
        scope: { type: 'self', id: selectedEmployeeKey },
        reason: grantReason.trim(),
      })
      setGrantReason('')
      setGrantMessage('Role assigned through the existing permission-controlled workflow.')
      refreshSelected()
    } catch (cause) {
      setGrantError(cause.message || 'Role could not be assigned.')
    } finally {
      setGrantBusy(false)
    }
  }

  function refreshAfterRevocation() {
    setGrantMessage('')
    refreshSelected()
  }

  return <section className="user-management" aria-labelledby="user-management-title">
    <div className="user-management-heading">
      <div>
        <p className="eyebrow">Platform administration</p>
        <h2 id="user-management-title">Employee Management</h2>
        <p className="role-catalog-copy">Manage application accounts only. This is not an authoritative employee directory; store and reporting relationships are not recorded here.</p>
      </div>
      <button className="ojt-save-button" type="button" onClick={() => { setShowCreate((visible) => !visible); setCreateError('') }}>
        {showCreate ? 'Close form' : 'Create employee'}
      </button>
    </div>

    <ClickHouseDirectoryPanel onAccountCreated={() => setReloadTick((tick) => tick + 1)} />

    {showCreate && <form className="employee-form-panel" onSubmit={createEmployee}>
      <div>
        <h3>Create employee account</h3>
        <p className="role-catalog-copy">The employee identifier is also their standalone login name. Associate and Floor Manager accounts receive the matching self-scoped workspace role automatically. Reviewer authority, store access and manager relationships are not granted.</p>
      </div>
      <label htmlFor="new-employee-key">Employee identifier / login name</label>
      <input id="new-employee-key" autoComplete="off" maxLength={120} required value={createForm.employeeKey} onChange={(event) => setCreateForm((form) => ({ ...form, employeeKey: event.target.value }))} />
      <label htmlFor="new-employee-name">Employee name</label>
      <input id="new-employee-name" autoComplete="name" maxLength={120} required value={createForm.displayName} onChange={(event) => setCreateForm((form) => ({ ...form, displayName: event.target.value }))} />
      <label htmlFor="new-employee-designation">Designation</label>
      <select id="new-employee-designation" required value={createForm.designation} onChange={(event) => setCreateForm((form) => ({ ...form, designation: event.target.value }))}>
        <option value="">Select a supported designation</option>
        <option value="Associate">Associate</option>
        <option value="Floor Manager">Floor Manager</option>
        <option value="Store Manager / ASM">Store Manager / ASM</option>
      </select>
      {createError && <p className="field-error" role="alert">{createError}</p>}
      <button className="ojt-save-button" type="submit" disabled={createBusy}>{createBusy ? 'Creating account…' : 'Create account and setup link'}</button>
    </form>}

    {setupLink && <section className="setup-link-panel" aria-labelledby="setup-link-title">
      <div>
        <p className="eyebrow">Shown once</p>
        <h3 id="setup-link-title">Password setup link for {setupLink.employeeKey}</h3>
        <p className="setup-link-warning">Share this link with the employee through an approved private channel. Anyone with the link can set the initial password. It expires {formatDate(setupLink.expiresAt)}. The link is not stored in the account screen; if lost, issue a replacement.</p>
      </div>
      <div className="setup-link-controls">
        <input aria-label="One-time password setup link" readOnly value={setupLink.url} onFocus={(event) => event.target.select()} />
        <button className="retry-button" type="button" onClick={copySetupLink}>Copy link</button>
        <button className="retry-button" type="button" onClick={() => { setSetupLink(null); setCopyMessage('') }}>Hide link</button>
      </div>
      {copyMessage && <p className="permission-update-message" role="status">{copyMessage}</p>}
    </section>}

    <form className="employee-search-form" onSubmit={submitSearch}>
      <div className="employee-filter">
        <label htmlFor="employee-search">Search by employee name, identifier or login name</label>
        <input id="employee-search" autoComplete="off" maxLength={120} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} />
      </div>
      <div className="employee-filter">
        <label htmlFor="employee-designation-filter">Designation (exact match)</label>
        <input id="employee-designation-filter" maxLength={80} value={designationInput} onChange={(event) => setDesignationInput(event.target.value)} />
      </div>
      <div className="employee-filter">
        <label htmlFor="employee-status-filter">Account status</label>
        <select id="employee-status-filter" value={statusInput} onChange={(event) => setStatusInput(event.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="disabled">Deactivated</option>
        </select>
      </div>
      <button className="retry-button search-button" type="submit" disabled={usersLoading}>Search / filter</button>
    </form>

    {usersLoading && <div className="role-catalog-state" role="status">Loading employee accounts…</div>}
    {!usersLoading && usersError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{usersError}</span><button className="retry-button" type="button" onClick={retryUsers}>Retry</button></div>}
    {!usersLoading && !usersError && users.length === 0 && <div className="role-catalog-state">No application accounts match these filters.</div>}

    {!usersLoading && !usersError && users.length > 0 && <section className="employee-table-panel" aria-label="Employee application accounts">
      <div className="user-results-summary">{userTotal} application account{userTotal === 1 ? '' : 's'}</div>
      <div className="employee-table-wrap">
        <table className="employee-table">
          <thead><tr><th>Employee</th><th>Identifier / login</th><th>Designation</th><th>Status</th><th>Password</th><th>Created</th><th>Action</th></tr></thead>
          <tbody>{users.map((user) => <tr key={user.employeeKey} className={selectedEmployeeKey === user.employeeKey ? 'employee-row-selected' : ''}>
            <td>{user.displayName || 'Name not recorded'}</td>
            <td>{user.employeeKey}</td>
            <td>{user.designation || 'Not recorded'}</td>
            <td><span className={`account-status ${user.status === 'active' ? 'account-status-active' : 'account-status-disabled'}`}>{user.status === 'active' ? 'Active' : 'Deactivated'}</span></td>
            <td>{user.hasPassword ? 'Configured' : 'Setup required'}</td>
            <td>{formatDate(user.createdAt)}</td>
            <td><button className="retry-button" type="button" aria-pressed={selectedEmployeeKey === user.employeeKey} onClick={() => selectUser(user.employeeKey)}>View / edit</button></td>
          </tr>)}</tbody>
        </table>
      </div>
      <Pagination page={userPage} totalPages={userTotalPages} onPageChange={changeUserPage} label="Employee account pages" />
    </section>}

    {selectedEmployeeKey && <section className="employee-details-layout" aria-label={`Details for ${selectedEmployeeKey}`}>
      {employeeLoading && <div className="role-catalog-state" role="status">Loading employee details…</div>}
      {!employeeLoading && employeeError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{employeeError}</span><button className="retry-button" type="button" onClick={() => { setEmployeeError(''); setEmployeeLoading(true); setEmployeeRetry((value) => value + 1) }}>Retry</button></div>}
      {!employeeLoading && !employeeError && employee && <section className="employee-details-panel">
        <div className="employee-details-heading">
          <div><p className="eyebrow">{employee.employeeKey}</p><h3>{employee.displayName || 'Name not recorded'}</h3></div>
          <span className={`account-status ${employee.status === 'active' ? 'account-status-active' : 'account-status-disabled'}`}>{employee.status === 'active' ? 'Active' : 'Deactivated'}</span>
        </div>
        {editing ? <form className="employee-edit-form" onSubmit={saveEdit}>
          <label htmlFor="edit-employee-key">Employee identifier / login name (cannot be changed)</label>
          <input id="edit-employee-key" value={employee.employeeKey} readOnly />
          <label htmlFor="edit-employee-name">Employee name</label>
          <input id="edit-employee-name" maxLength={120} required value={editForm.displayName} onChange={(event) => setEditForm((form) => ({ ...form, displayName: event.target.value }))} />
          <label htmlFor="edit-employee-designation">Designation</label>
          <input id="edit-employee-designation" maxLength={80} required value={editForm.designation} onChange={(event) => setEditForm((form) => ({ ...form, designation: event.target.value }))} />
          {roleAssignments.some((assignment) => assignment.grantSource === 'designation-mapping') && <p className="role-empty-detail">This employee's designation is linked to their workspace role. A role-changing designation update requires an approved role-mapping change.</p>}
          {editError && <p className="field-error" role="alert">{editError}</p>}
          <div className="employee-action-row">
            <button className="ojt-save-button" type="submit" disabled={editBusy}>{editBusy ? 'Saving…' : 'Save details'}</button>
            <button className="retry-button" type="button" onClick={() => setEditing(false)} disabled={editBusy}>Cancel</button>
          </div>
        </form> : <>
          <dl className="employee-details-grid">
            <div><dt>Employee identifier / login name</dt><dd>{employee.employeeKey}</dd></div>
            <div><dt>Designation</dt><dd>{employee.designation || 'Not recorded'}</dd></div>
            <div><dt>Account created</dt><dd>{formatDate(employee.createdAt)}</dd></div>
            <div><dt>Last account update</dt><dd>{formatDate(employee.updatedAt)}</dd></div>
            <div><dt>Initial password</dt><dd>{employee.hasPassword ? 'Configured' : 'Not configured'}</dd></div>
            <div><dt>Store / reporting manager</dt><dd>Not recorded in this application account</dd></div>
          </dl>
          {employee.status === 'active' && !employee.hasPassword && <div className="employee-setup-actions">
            <p className="role-catalog-copy">{employee.setupLinkActive ? 'An unexpired setup link exists. Issuing another will invalidate it.' : 'No active setup link exists.'}</p>
            <button className="retry-button" type="button" onClick={issueSetupLink}>{employee.setupLinkActive ? 'Replace setup link' : 'Issue setup link'}</button>
          </div>}
          {employee.status === 'active' && employee.hasPassword && <p className="role-empty-detail">Password reset is not available in this module.</p>}
          <div className="employee-action-row">
            <button className="retry-button" type="button" onClick={beginEdit}>Edit permitted details</button>
            <button className={employee.status === 'active' ? 'return-button' : 'retry-button'} type="button" disabled={statusBusy} onClick={changeStatus}>{statusBusy ? 'Updating…' : employee.status === 'active' ? 'Deactivate account' : 'Activate account'}</button>
          </div>
          {statusError && <p className="field-error" role="alert">{statusError}</p>}
          {actionMessage && <p className="permission-update-message" role="status">{actionMessage}</p>}
        </>}
        {!editing && <>
          <section className="employee-history-section">
            <h4>Account history</h4>
            {accountHistoryLoading && <div className="role-catalog-state" role="status">Loading account history…</div>}
            {!accountHistoryLoading && accountHistoryError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{accountHistoryError}</span><button className="retry-button" type="button" onClick={() => { setAccountHistoryError(''); setAccountHistoryLoading(true); setAccountHistoryRetry((value) => value + 1) }}>Retry</button></div>}
            {!accountHistoryLoading && !accountHistoryError && accountHistory.length === 0 && <p className="role-empty-detail">No account history is available.</p>}
            {!accountHistoryLoading && !accountHistoryError && accountHistory.length > 0 && <>
              <ul className="employee-history-list">{accountHistory.map((event, index) => <li key={`${event.eventType}-${event.occurredAt}-${index}`}>
                <strong>{event.eventType.replaceAll('_', ' ')}</strong>
                <span>{formatDate(event.occurredAt)} · by {event.actorEmployeeKey || 'employee'}</span>
              </li>)}</ul>
              <Pagination page={accountHistoryPage} totalPages={accountHistoryTotalPages} onPageChange={changeAccountHistoryPage} label="Employee account history pages" />
            </>}
          </section>

          <section className="active-role-list" aria-label="Active role assignments">
            <h4>Current role assignments</h4>
            {roleAssignmentsLoading && <div className="role-catalog-state" role="status">Loading active assignments…</div>}
            {!roleAssignmentsLoading && roleAssignmentsError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{roleAssignmentsError}</span><button className="retry-button" type="button" onClick={() => { setRoleAssignmentsError(''); setRoleAssignmentsLoading(true); setRoleAssignmentsRetry((value) => value + 1) }}>Retry</button></div>}
            {!roleAssignmentsLoading && !roleAssignmentsError && roleAssignments.length === 0 && <p className="role-empty-detail">No active role assignments.</p>}
            {!roleAssignmentsLoading && !roleAssignmentsError && roleAssignments.map((assignment) => <RoleAssignmentRow key={assignment.id} assignment={assignment} onRevoked={refreshAfterRevocation} />)}
          </section>
          <form className="role-grant-form" onSubmit={grantSelectedRole}>
            <h4>Assign a supported self-scoped role</h4>
            <p className="role-catalog-copy">Use this only to restore the matching self-scoped workspace role to an older incomplete account. Reviewer and organisation scopes are not granted here.</p>
            <label htmlFor="grant-role-code">Role</label>
            <select id="grant-role-code" value={selectedGrantRoleCode} onChange={(event) => setGrantRoleCode(event.target.value)} disabled={grantBusy || roleAssignmentsLoading || grantableRoles.length === 0}>
              {grantableRoles.map((role) => <option value={role.code} key={role.code}>{role.label}</option>)}
            </select>
            {selectedUser?.status === 'active' && selectedUser.hasLinkedIdentity && !roleAssignmentsLoading && grantableRoles.length === 0 && <p className="role-empty-detail">This account already has its mapped workspace role, or its designation has no supported self-role mapping.</p>}
            <label htmlFor="grant-role-reason">Reason for assignment</label>
            <textarea id="grant-role-reason" value={grantReason} maxLength={240} required onChange={(event) => { setGrantReason(event.target.value); setGrantError(''); setGrantMessage('') }} />
            {selectedUser?.status !== 'active' && <p className="field-error">Roles can only be assigned to an active account.</p>}
            {selectedUser?.status === 'active' && !selectedUser.hasLinkedIdentity && <p className="field-error">This account has no linked identity and cannot receive application roles.</p>}
            {selectedUser?.status === 'active' && selectedUser.hasLinkedIdentity && grantableRoles.length === 0 && <p className="role-empty-detail">All supported self-scoped roles are already assigned to this account.</p>}
            {grantError && <p className="field-error" role="alert">{grantError}</p>}
            {grantMessage && <p className="permission-update-message" role="status">{grantMessage}</p>}
            <button className="ojt-save-button" type="submit" disabled={grantBusy || roleAssignmentsLoading || !grantReason.trim() || selectedUser?.status !== 'active' || !selectedUser.hasLinkedIdentity || grantableRoles.length === 0}>{grantBusy ? 'Assigning…' : 'Assign role'}</button>
          </form>
          <section className="employee-history-section">
            <h4>Role assignment history</h4>
            {historyLoading && <div className="role-catalog-state" role="status">Loading role history…</div>}
            {!historyLoading && historyError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{historyError}</span><button className="retry-button" type="button" onClick={() => { setHistoryError(''); setHistoryLoading(true); setHistoryRetry((value) => value + 1) }}>Retry</button></div>}
            {!historyLoading && !historyError && history.length === 0 && <p className="role-empty-detail">No role history is available.</p>}
            {!historyLoading && !historyError && history.length > 0 && <>
              <div className="role-history-list">{history.map((event) => <article className="role-history-event" key={event.id}>
                <div className="role-history-event-title"><strong>{event.roleCode}</strong><span className={`history-action history-action-${event.action}`}>{displayAction(event.action)}</span></div>
                <dl>
                  <div><dt>Scope</dt><dd>{scopeLabel(event.newScope || event.previousScope)}</dd></div>
                  <div><dt>Actor</dt><dd>{event.actorEmployeeKey || '—'}</dd></div>
                  <div><dt>Reason</dt><dd>{event.reason || 'No reason recorded'}</dd></div>
                  <div><dt>Timestamp</dt><dd>{formatDate(event.occurredAt)}</dd></div>
                </dl>
              </article>)}</div>
              <Pagination page={historyPage} totalPages={historyTotalPages} onPageChange={changeHistoryPage} label="Role history pages" />
            </>}
          </section>
        </>}
      </section>}
    </section>}
  </section>
}
