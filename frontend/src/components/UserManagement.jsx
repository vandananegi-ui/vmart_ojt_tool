import { useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import ClickHouseDirectoryPanel from './ClickHouseDirectoryPanel'
import { ROLE_GUIDES, getAuditEventLabel, getScopeLabel } from '../utils/plainLanguage'
import { ActionableErrorBanner, StatusBadge, SuccessBanner } from './UiFeedback'

const PAGE_SIZE = 25

const REVOKE_QUICK_REASONS = [
  'Employee transferred to a different store or role',
  'Temporary access no longer required',
  'Correcting duplicate or outdated role assignment',
]

function Pagination({ page, totalPages, onPageChange, label }) {
  if (totalPages <= 1) return null
  return (
    <div className="user-pagination" aria-label={label}>
      <span>Page {page} of {totalPages}</span>
      <div>
        <button type="button" className="retry-button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
        <button type="button" className="retry-button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </div>
  )
}

function formatDate(value) {
  if (!value) return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString()
}

function scopeLabel(scope) {
  if (!scope?.type) return 'Standard'
  return scope.id ? `${getScopeLabel(scope.type)} (${scope.id})` : getScopeLabel(scope.type)
}

function displayAction(action) {
  if (action === 'granted') return 'Role Assigned'
  if (action === 'revoked') return 'Role Removed'
  return action || 'Updated'
}

function RoleAssignmentRow({ assignment, onRevoked }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const guide = ROLE_GUIDES[assignment.roleCode]

  async function revoke(event) {
    event.preventDefault()
    if (!window.confirm(`Remove the ${assignment.roleCode} role from this employee? They will immediately lose access to those features.`)) return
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

  return (
    <article className="vm-card-muted" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <div>
          <strong>{guide?.audience || assignment.roleCode}</strong>{' '}
          <span className="vm-mono-code">{assignment.roleCode}</span>
          <div className="vm-help-text" style={{ marginTop: 2 }}>
            Applies to: <strong>{scopeLabel(assignment.scope)}</strong> · Assigned {formatDate(assignment.assignedAt)}
            {assignment.grantedByEmployeeKey ? ` by ${assignment.grantedByEmployeeKey}` : ''}
          </div>
        </div>
        <StatusBadge status="active" label="Active Role" />
      </div>

      {guide && (
        <p className="vm-help-text" style={{ margin: 0 }}>
          <strong>Allows:</strong> {guide.summary}
        </p>
      )}

      {assignment.roleCode === 'super-admin' ? (
        <div className="vm-info-callout" style={{ padding: '10px 12px', fontSize: 13 }}>
          <span className="material-symbols-outlined" aria-hidden="true">lock</span>
          <span>Super Admin access is protected so you do not accidentally lock yourself out.</span>
        </div>
      ) : (
        <form onSubmit={revoke} style={{ display: 'grid', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
          <label htmlFor={`revoke-reason-${assignment.id}`} style={{ fontSize: 13, fontWeight: 700 }}>
            Remove this role (reason required)
          </label>
          <div className="vm-reason-chips">
            {REVOKE_QUICK_REASONS.map((chip) => (
              <button
                type="button"
                key={chip}
                className="vm-reason-chip"
                onClick={() => { setReason(chip); setError('') }}
              >
                {chip}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input
              id={`revoke-reason-${assignment.id}`}
              className="vm-input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="Explain why this role is being removed"
              value={reason}
              maxLength={240}
              required
              onChange={(event) => { setReason(event.target.value); setError('') }}
            />
            <button className="vm-btn vm-btn-danger" type="submit" disabled={busy || !reason.trim()}>
              {busy ? 'Removing…' : 'Remove Role'}
            </button>
          </div>
          <ActionableErrorBanner error={error} context="removing role" onDismiss={() => setError('')} />
        </form>
      )}
    </article>
  )
}

export default function UserManagement({ roles = [], showDirectory = true }) {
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
  const [createForm, setCreateForm] = useState({
    employeeKey: '',
    displayName: '',
    designation: '',
    homeStoreKey: '',
    regionKey: '',
    zoneKey: '',
  })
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
    setGrantError('')
    setGrantMessage('')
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
        ...(createForm.homeStoreKey.trim() ? { homeStoreKey: createForm.homeStoreKey.trim() } : {}),
        ...(createForm.regionKey.trim() ? { regionKey: createForm.regionKey.trim() } : {}),
        ...(createForm.zoneKey.trim() ? { zoneKey: createForm.zoneKey.trim() } : {}),
      })
      const createdDesignation = createForm.designation.trim()
      const createdKey = result.employee.employeeKey
      if (createdDesignation === 'Associate' || createdDesignation === 'Floor Manager') {
        try {
          await adminApi.createOjtAssignment({ employeeKey: createdKey })
        } catch {
          // Account creation succeeded; OJT can be assigned manually in OJT Assignments if prerequisites apply.
        }
      }
      setSetupLink({
        employeeKey: createdKey,
        url: `${window.location.origin}/#/setup?token=${encodeURIComponent(result.setupToken)}`,
        expiresAt: result.setupTokenExpiresAt,
      })
      setCopyMessage('')
      setCreateForm({ employeeKey: '', displayName: '', designation: '', homeStoreKey: '', regionKey: '', zoneKey: '' })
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
      setActionMessage('Employee details saved.')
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
      ? 'They will be signed out right away and unable to log in until reactivated.'
      : 'They will be allowed to sign in again.'
    if (!window.confirm(`${action} account for ${employee.displayName || employee.employeeKey}? ${message}`)) return
    setStatusBusy(true)
    setStatusError('')
    setActionMessage('')
    try {
      const result = await adminApi.setUserStatus(selectedEmployeeKey, nextStatus)
      setEmployee(result.employee)
      setActionMessage(result.warning || `Account ${nextStatus === 'disabled' ? 'deactivated' : 'reactivated'}.`)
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
    if (reissuing && !window.confirm('Creating a new setup link will cancel the older link. Continue?')) return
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
      setActionMessage('New one-time password setup link created. Copy and share it privately with the employee.')
      refreshSelected()
    } catch (cause) {
      setStatusError(cause.message || 'Password setup link could not be issued.')
    }
  }

  async function copySetupLink() {
    try {
      await navigator.clipboard.writeText(setupLink.url)
      setCopyMessage('Link copied! Share it privately with the employee (for example, via direct chat or email).')
    } catch {
      setCopyMessage('Automatic copy is blocked by this browser. Click inside the link box, copy manually, and share privately.')
    }
  }

  const selectedUser = employee || users.find((user) => user.employeeKey === selectedEmployeeKey)
  const designationKey = selectedUser?.designation?.trim().toLowerCase()
  const expectedEmployeeRoleCode = designationKey === 'associate'
    ? 'associate'
    : designationKey === 'floor manager'
      ? 'floor-manager'
      : null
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
      setGrantMessage('Role assigned and recorded in Audit History.')
      refreshSelected()
    } catch (cause) {
      setGrantError(cause.message || 'Role could not be assigned.')
    } finally {
      setGrantBusy(false)
    }
  }

  function refreshAfterRevocation() {
    setGrantMessage('Role removed and recorded in Audit History.')
    refreshSelected()
  }

  const previewGuide = createForm.designation === 'Associate'
    ? ROLE_GUIDES.associate
    : createForm.designation === 'Floor Manager'
      ? ROLE_GUIDES['floor-manager']
      : createForm.designation === 'Store Manager / ASM'
        ? ROLE_GUIDES['store-manager']
        : createForm.designation === 'Regional Manager'
          ? ROLE_GUIDES['regional-manager']
          : createForm.designation === 'Zonal Trainer'
            ? ROLE_GUIDES['zonal-trainer']
            : createForm.designation === 'L&D Admin'
              ? ROLE_GUIDES['ld-admin']
              : null

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="user-management-title">
      <div className="vm-card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14, alignItems: 'center' }}>
        <div>
          <p className="vm-eyebrow" style={{ marginBottom: 2 }}>Step 1 of Access Governance</p>
          <h3 id="user-management-title" style={{ margin: 0, fontSize: 19 }}>Employee Login Accounts &amp; Role Access</h3>
          <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
            Create accounts, send password setup links, activate/deactivate logins, or review/remove a user’s assigned roles.
          </p>
        </div>
        <button
          className="vm-btn-primary"
          type="button"
          onClick={() => { setShowCreate((visible) => !visible); setCreateError('') }}
        >
          <span className="material-symbols-outlined" aria-hidden="true">{showCreate ? 'close' : 'person_add'}</span>
          <span>{showCreate ? 'Close new account form' : 'Create new employee account'}</span>
        </button>
      </div>

      {showDirectory && <ClickHouseDirectoryPanel onAccountCreated={retryUsers} />}

      {showCreate && (
        <form className="vm-card" onSubmit={createEmployee} style={{ display: 'grid', gap: 16 }}>
          <div className="vm-card-head" style={{ marginBottom: 0 }}>
            <div>
              <h3>Create Employee Account</h3>
              <p>Choose their designation to automatically assign the right V-Mart role and generate a one-time password setup link.</p>
            </div>
          </div>

          <div className="vm-form-grid">
            <div className="vm-field">
              <label htmlFor="new-employee-key">Employee Code / Login ID</label>
              <input
                id="new-employee-key"
                className="vm-input"
                placeholder="e.g. EMP1042"
                autoComplete="off"
                maxLength={120}
                required
                value={createForm.employeeKey}
                onChange={(event) => setCreateForm((form) => ({ ...form, employeeKey: event.target.value }))}
              />
              <small>The employee will type this code to sign in.</small>
            </div>

            <div className="vm-field">
              <label htmlFor="new-employee-name">Full Name</label>
              <input
                id="new-employee-name"
                className="vm-input"
                placeholder="e.g. Aarav Verma"
                autoComplete="name"
                maxLength={120}
                required
                value={createForm.displayName}
                onChange={(event) => setCreateForm((form) => ({ ...form, displayName: event.target.value }))}
              />
            </div>

            <div className="vm-field">
              <label htmlFor="new-employee-designation">Job Role / Designation</label>
              <select
                id="new-employee-designation"
                className="vm-select"
                required
                value={createForm.designation}
                onChange={(event) => setCreateForm((form) => ({ ...form, designation: event.target.value }))}
              >
                <option value="">Choose a role…</option>
                <option value="Associate">Associate (Conversion Champ learner)</option>
                <option value="Floor Manager">Floor Manager (FM Coach learner &amp; L1 reviewer)</option>
                <option value="Store Manager / ASM">Store Manager / ASM (Store approver)</option>
                <option value="Regional Manager">Regional Manager (Region monitor)</option>
                <option value="Zonal Trainer">Zonal Trainer (Zone monitor)</option>
                <option value="L&D Admin">L&amp;D Admin (Templates &amp; org reports)</option>
              </select>
            </div>

            {['Associate', 'Floor Manager', 'Store Manager / ASM'].includes(createForm.designation) && (
              <div className="vm-field">
                <label htmlFor="new-employee-store">Store Code (optional)</label>
                <input
                  id="new-employee-store"
                  className="vm-input"
                  placeholder="e.g. VM001"
                  maxLength={60}
                  value={createForm.homeStoreKey}
                  onChange={(event) => setCreateForm((form) => ({ ...form, homeStoreKey: event.target.value }))}
                />
                <small>Needed for store-scoped approvals.</small>
              </div>
            )}

            {createForm.designation === 'Regional Manager' && (
              <div className="vm-field">
                <label htmlFor="new-employee-region">Region Name (optional)</label>
                <input
                  id="new-employee-region"
                  className="vm-input"
                  placeholder="e.g. North"
                  maxLength={60}
                  value={createForm.regionKey}
                  onChange={(event) => setCreateForm((form) => ({ ...form, regionKey: event.target.value }))}
                />
              </div>
            )}

            {createForm.designation === 'Zonal Trainer' && (
              <div className="vm-field">
                <label htmlFor="new-employee-zone">Zone Name (optional)</label>
                <input
                  id="new-employee-zone"
                  className="vm-input"
                  placeholder="e.g. North"
                  maxLength={60}
                  value={createForm.zoneKey}
                  onChange={(event) => setCreateForm((form) => ({ ...form, zoneKey: event.target.value }))}
                />
              </div>
            )}
          </div>

          {previewGuide && (
            <div className="vm-can-cannot-grid">
              <div className="vm-can-box">
                <h4>What this employee will be able to do</h4>
                <ul>{previewGuide.canDo.slice(0, 2).map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
              <div className="vm-cannot-box">
                <h4>What remains restricted</h4>
                <ul>{previewGuide.cannotDo.slice(0, 2).map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            </div>
          )}

          <ActionableErrorBanner error={createError} context="creating employee account" onDismiss={() => setCreateError('')} />

          <div>
            <button className="vm-btn-primary" type="submit" disabled={createBusy}>
              {createBusy ? 'Creating account…' : 'Create account & generate setup link'}
            </button>
          </div>
        </form>
      )}

      {setupLink && (
        <section className="vm-card" style={{ borderColor: '#F59E0B', background: '#FFFBEB' }} aria-labelledby="setup-link-title">
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <p className="vm-eyebrow" style={{ color: '#92400E' }}>Shown Only Once — Copy Now</p>
                <h3 id="setup-link-title" style={{ margin: 0 }}>One-Time Password Setup Link for {setupLink.employeeKey}</h3>
              </div>
              <StatusBadge status="pending" label={`Expires ${formatDate(setupLink.expiresAt)}`} />
            </div>
            <p style={{ margin: 0, fontSize: 14, color: '#78350F' }}>
              Send this link privately to the employee so they can choose their own password. For security, V-Mart does not save this link after you close this box.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input
                aria-label="One-time password setup link"
                className="vm-input"
                style={{ flex: 1, minWidth: 260, fontFamily: 'var(--font-mono)', fontSize: 12 }}
                readOnly
                value={setupLink.url}
                onFocus={(event) => event.target.select()}
              />
              <button className="vm-btn-primary" type="button" onClick={copySetupLink}>
                <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
                <span>Copy setup link</span>
              </button>
              <button className="vm-btn" type="button" onClick={() => { setSetupLink(null); setCopyMessage('') }}>
                Done / Hide
              </button>
            </div>
            <SuccessBanner message={copyMessage} />
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <form className="vm-card" onSubmit={submitSearch} style={{ display: 'grid', gap: 14 }}>
        <div className="vm-form-grid">
          <div className="vm-field">
            <label htmlFor="employee-search">Search employee name or code</label>
            <input
              id="employee-search"
              className="vm-input"
              placeholder="Name or employee code"
              autoComplete="off"
              maxLength={120}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="vm-field">
            <label htmlFor="employee-designation-filter">Designation (exact)</label>
            <input
              id="employee-designation-filter"
              className="vm-input"
              placeholder="e.g. Associate, Floor Manager"
              maxLength={80}
              value={designationInput}
              onChange={(event) => setDesignationInput(event.target.value)}
            />
          </div>
          <div className="vm-field">
            <label htmlFor="employee-status-filter">Login Status</label>
            <select
              id="employee-status-filter"
              className="vm-select"
              value={statusInput}
              onChange={(event) => setStatusInput(event.target.value)}
            >
              <option value="">All account statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Deactivated</option>
            </select>
          </div>
          <div className="vm-field" style={{ alignSelf: 'end' }}>
            <button className="vm-btn-primary" type="submit" disabled={usersLoading}>
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <span>Find Accounts</span>
            </button>
          </div>
        </div>
      </form>

      {usersLoading && <div className="vm-card" role="status">Loading employee accounts…</div>}
      {!usersLoading && usersError && (
        <ActionableErrorBanner error={usersError} context="loading employee accounts" onRetry={retryUsers} />
      )}
      {!usersLoading && !usersError && users.length === 0 && (
        <div className="vm-card">
          <strong>No matching employee accounts found</strong>
          <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
            Clear your search filters or click <strong>Create new employee account</strong> above (or provision staff from the Store Directory tab).
          </p>
        </div>
      )}

      {!usersLoading && !usersError && users.length > 0 && (
        <section className="vm-card" aria-label="Employee application accounts" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>{userTotal} application account{userTotal === 1 ? '' : 's'}</strong>
            <span className="vm-help-text">Click “Manage Account &amp; Roles” on any row to inspect details or revoke roles.</span>
          </div>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Login Code</th>
                  <th>Role / Designation</th>
                  <th>Account Status</th>
                  <th>Password Status</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr
                    key={user.employeeKey}
                    style={selectedEmployeeKey === user.employeeKey ? { background: 'var(--primary-tint)' } : undefined}
                  >
                    <td><strong>{user.displayName || 'Name not recorded'}</strong></td>
                    <td><span className="vm-mono-code">{user.employeeKey}</span></td>
                    <td>{user.designation || 'Not set'}</td>
                    <td>
                      <StatusBadge
                        status={user.status === 'active' ? 'active' : 'disabled'}
                        label={user.status === 'active' ? 'Active' : 'Deactivated'}
                      />
                    </td>
                    <td>
                      <StatusBadge
                        status={user.hasPassword ? 'configured' : 'pending'}
                        label={user.hasPassword ? 'Password Ready' : 'Needs Setup Link'}
                      />
                    </td>
                    <td className="vm-help-text">{formatDate(user.createdAt)}</td>
                    <td>
                      <button
                        className={selectedEmployeeKey === user.employeeKey ? 'vm-btn-primary' : 'vm-btn'}
                        type="button"
                        aria-pressed={selectedEmployeeKey === user.employeeKey}
                        onClick={() => selectUser(user.employeeKey)}
                      >
                        {selectedEmployeeKey === user.employeeKey ? 'Selected' : 'Manage Account & Roles'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={userPage} totalPages={userTotalPages} onPageChange={changeUserPage} label="Employee account pages" />
        </section>
      )}

      {selectedEmployeeKey && (
        <section className="vm-card" aria-label={`Details for ${selectedEmployeeKey}`} style={{ display: 'grid', gap: 18 }}>
          {employeeLoading && <div role="status">Loading account &amp; role details…</div>}
          {!employeeLoading && employeeError && (
            <ActionableErrorBanner
              error={employeeError}
              context="loading employee details"
              onRetry={() => { setEmployeeError(''); setEmployeeLoading(true); setEmployeeRetry((value) => value + 1) }}
            />
          )}

          {!employeeLoading && !employeeError && employee && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingBottom: 14, borderBottom: '1px solid var(--border)' }}>
                <div>
                  <span className="vm-mono-code">{employee.employeeKey}</span>
                  <h3 style={{ margin: '6px 0 2px', fontSize: 21 }}>{employee.displayName || 'Name not recorded'}</h3>
                  <p className="vm-help-text" style={{ margin: 0 }}>
                    Designation: <strong>{employee.designation || 'Not recorded'}</strong> · Created {formatDate(employee.createdAt)}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <StatusBadge
                    status={employee.status === 'active' ? 'active' : 'disabled'}
                    label={employee.status === 'active' ? 'Active Login' : 'Deactivated'}
                  />
                  <StatusBadge
                    status={employee.hasPassword ? 'configured' : 'pending'}
                    label={employee.hasPassword ? 'Password Ready' : 'Password Not Set'}
                  />
                </div>
              </div>

              {editing ? (
                <form onSubmit={saveEdit} className="vm-card-muted" style={{ display: 'grid', gap: 14 }}>
                  <h4 style={{ margin: 0 }}>Edit Employee Details</h4>
                  <div className="vm-form-grid">
                    <div className="vm-field">
                      <label htmlFor="edit-employee-key">Login Code (locked)</label>
                      <input id="edit-employee-key" className="vm-input" value={employee.employeeKey} readOnly />
                    </div>
                    <div className="vm-field">
                      <label htmlFor="edit-employee-name">Full Name</label>
                      <input
                        id="edit-employee-name"
                        className="vm-input"
                        maxLength={120}
                        required
                        value={editForm.displayName}
                        onChange={(event) => setEditForm((form) => ({ ...form, displayName: event.target.value }))}
                      />
                    </div>
                    <div className="vm-field">
                      <label htmlFor="edit-employee-designation">Designation</label>
                      <input
                        id="edit-employee-designation"
                        className="vm-input"
                        maxLength={80}
                        required
                        value={editForm.designation}
                        onChange={(event) => setEditForm((form) => ({ ...form, designation: event.target.value }))}
                      />
                    </div>
                  </div>
                  {roleAssignments.some((assignment) => assignment.grantSource === 'designation-mapping') && (
                    <div className="vm-info-callout" style={{ fontSize: 13 }}>
                      <span className="material-symbols-outlined" aria-hidden="true">info</span>
                      <span>This account’s role is linked to their designation. Changing designation to another role type may be blocked unless role mapping permits it.</span>
                    </div>
                  )}
                  <ActionableErrorBanner error={editError} context="saving employee details" onDismiss={() => setEditError('')} />
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="vm-btn-primary" type="submit" disabled={editBusy}>{editBusy ? 'Saving…' : 'Save changes'}</button>
                    <button className="vm-btn" type="button" onClick={() => setEditing(false)} disabled={editBusy}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <button className="vm-btn" type="button" onClick={beginEdit}>
                      <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                      <span>Edit Name / Designation</span>
                    </button>
                    {employee.status === 'active' && !employee.hasPassword && (
                      <button className="vm-btn-primary" type="button" onClick={issueSetupLink}>
                        <span className="material-symbols-outlined" aria-hidden="true">link</span>
                        <span>{employee.setupLinkActive ? 'Replace Password Setup Link' : 'Generate Password Setup Link'}</span>
                      </button>
                    )}
                    <button
                      className={employee.status === 'active' ? 'vm-btn vm-btn-danger' : 'vm-btn-primary'}
                      type="button"
                      disabled={statusBusy}
                      onClick={changeStatus}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">
                        {employee.status === 'active' ? 'block' : 'check_circle'}
                      </span>
                      <span>{statusBusy ? 'Updating…' : employee.status === 'active' ? 'Deactivate Account' : 'Reactivate Account'}</span>
                    </button>
                  </div>

                  {employee.status === 'active' && !employee.hasPassword && (
                    <div className="vm-warning-callout" style={{ fontSize: 13 }}>
                      <span className="material-symbols-outlined" aria-hidden="true">schedule</span>
                      <div>
                        <strong>Waiting for employee to set their password:</strong>{' '}
                        {employee.setupLinkActive
                          ? 'An active setup link was already issued. You can replace it above if they lost it.'
                          : 'Click "Generate Password Setup Link" above and share it privately with them before assigning OJT.'}
                      </div>
                    </div>
                  )}

                  <ActionableErrorBanner error={statusError} context="updating account status" onDismiss={() => setStatusError('')} />
                  <SuccessBanner message={actionMessage} onDismiss={() => setActionMessage('')} />
                </>
              )}

              {!editing && (
                <div style={{ display: 'grid', gap: 20 }}>
                  {/* Active Roles */}
                  <section style={{ display: 'grid', gap: 12 }} aria-label="Active role assignments">
                    <h4 style={{ margin: 0, fontSize: 16 }}>Active Roles on This Account</h4>
                    {roleAssignmentsLoading && <div role="status">Loading active roles…</div>}
                    {!roleAssignmentsLoading && roleAssignmentsError && (
                      <ActionableErrorBanner
                        error={roleAssignmentsError}
                        context="loading active roles"
                        onRetry={() => { setRoleAssignmentsError(''); setRoleAssignmentsLoading(true); setRoleAssignmentsRetry((value) => value + 1) }}
                      />
                    )}
                    {!roleAssignmentsLoading && !roleAssignmentsError && roleAssignments.length === 0 && (
                      <div className="vm-warning-callout">
                        <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                        <span>This employee currently has no active roles and cannot open any OJT pages until a role is assigned below.</span>
                      </div>
                    )}
                    {!roleAssignmentsLoading && !roleAssignmentsError && roleAssignments.map((assignment) => (
                      <RoleAssignmentRow key={assignment.id} assignment={assignment} onRevoked={refreshAfterRevocation} />
                    ))}
                  </section>

                  {/* Restore / Grant Self Role */}
                  <form className="vm-card-muted" onSubmit={grantSelectedRole} style={{ display: 'grid', gap: 12 }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: 16 }}>Restore Learner Access Role</h4>
                      <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
                        Assigns the personal Associate or Floor Manager checklist role matching this employee’s designation. To appoint a Store Manager / ASM reviewer for a store, use the <strong>Store Directory &amp; Reviewers</strong> tab.
                      </p>
                    </div>
                    <div className="vm-form-grid">
                      <div className="vm-field">
                        <label htmlFor="grant-role-code">Eligible Role</label>
                        <select
                          id="grant-role-code"
                          className="vm-select"
                          value={selectedGrantRoleCode}
                          onChange={(event) => setGrantRoleCode(event.target.value)}
                          disabled={grantBusy || roleAssignmentsLoading || grantableRoles.length === 0}
                        >
                          {grantableRoles.length === 0 && <option value="">No missing learner role to restore</option>}
                          {grantableRoles.map((role) => <option value={role.code} key={role.code}>{role.label}</option>)}
                        </select>
                      </div>
                      <div className="vm-field">
                        <label htmlFor="grant-role-reason">Reason for assigning</label>
                        <input
                          id="grant-role-reason"
                          className="vm-input"
                          placeholder="e.g. Restoring Associate checklist access"
                          value={grantReason}
                          maxLength={240}
                          required
                          onChange={(event) => { setGrantReason(event.target.value); setGrantError(''); setGrantMessage('') }}
                        />
                      </div>
                    </div>

                    {selectedUser?.status !== 'active' && (
                      <div className="vm-warning-callout" style={{ fontSize: 13 }}>
                        <span className="material-symbols-outlined" aria-hidden="true">info</span>
                        <span>Reactivate this account first before assigning a role.</span>
                      </div>
                    )}
                    {selectedUser?.status === 'active' && !selectedUser.hasLinkedIdentity && (
                      <div className="vm-warning-callout" style={{ fontSize: 13 }}>
                        <span className="material-symbols-outlined" aria-hidden="true">info</span>
                        <span>This account does not have a linked sign-in identity yet.</span>
                      </div>
                    )}
                    {selectedUser?.status === 'active' && selectedUser.hasLinkedIdentity && !roleAssignmentsLoading && grantableRoles.length === 0 && (
                      <p className="vm-help-text" style={{ margin: 0 }}>
                        All eligible learner roles for this designation are already active.
                      </p>
                    )}

                    <ActionableErrorBanner error={grantError} context="assigning role" onDismiss={() => setGrantError('')} />
                    <SuccessBanner message={grantMessage} onDismiss={() => setGrantMessage('')} />

                    <div>
                      <button
                        className="vm-btn-primary"
                        type="submit"
                        disabled={grantBusy || roleAssignmentsLoading || !grantReason.trim() || selectedUser?.status !== 'active' || !selectedUser.hasLinkedIdentity || grantableRoles.length === 0}
                      >
                        {grantBusy ? 'Assigning…' : 'Assign Role'}
                      </button>
                    </div>
                  </form>

                  {/* Account & Role History */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                    <section className="vm-card-muted" style={{ display: 'grid', gap: 10 }}>
                      <h4 style={{ margin: 0 }}>Account Activity</h4>
                      {accountHistoryLoading && <div role="status">Loading account activity…</div>}
                      {!accountHistoryLoading && accountHistoryError && (
                        <ActionableErrorBanner
                          error={accountHistoryError}
                          context="loading account history"
                          onRetry={() => { setAccountHistoryError(''); setAccountHistoryLoading(true); setAccountHistoryRetry((value) => value + 1) }}
                        />
                      )}
                      {!accountHistoryLoading && !accountHistoryError && accountHistory.length === 0 && (
                        <p className="vm-help-text" style={{ margin: 0 }}>No account changes recorded yet.</p>
                      )}
                      {!accountHistoryLoading && !accountHistoryError && accountHistory.length > 0 && (
                        <>
                          <ul className="employee-history-list" style={{ margin: 0, paddingLeft: 18 }}>
                            {accountHistory.map((event, index) => (
                              <li key={`${event.eventType}-${event.occurredAt}-${index}`} style={{ fontSize: 13 }}>
                                <strong>{getAuditEventLabel(event.eventType)}</strong>
                                <div className="vm-help-text">
                                  {formatDate(event.occurredAt)} · by {event.actorEmployeeKey || 'employee'}
                                </div>
                              </li>
                            ))}
                          </ul>
                          <Pagination page={accountHistoryPage} totalPages={accountHistoryTotalPages} onPageChange={changeAccountHistoryPage} label="Employee account history pages" />
                        </>
                      )}
                    </section>

                    <section className="vm-card-muted" style={{ display: 'grid', gap: 10 }}>
                      <h4 style={{ margin: 0 }}>Role Change History</h4>
                      {historyLoading && <div role="status">Loading role history…</div>}
                      {!historyLoading && historyError && (
                        <ActionableErrorBanner
                          error={historyError}
                          context="loading role history"
                          onRetry={() => { setHistoryError(''); setHistoryLoading(true); setHistoryRetry((value) => value + 1) }}
                        />
                      )}
                      {!historyLoading && !historyError && history.length === 0 && (
                        <p className="vm-help-text" style={{ margin: 0 }}>No role changes recorded yet.</p>
                      )}
                      {!historyLoading && !historyError && history.length > 0 && (
                        <>
                          <div style={{ display: 'grid', gap: 8 }}>
                            {history.map((event) => (
                              <article key={event.id} style={{ padding: 10, borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border)', fontSize: 13 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                  <strong>{ROLE_GUIDES[event.roleCode]?.audience || event.roleCode}</strong>
                                  <StatusBadge
                                    status={event.action === 'revoked' ? 'fail' : 'active'}
                                    label={displayAction(event.action)}
                                  />
                                </div>
                                <div className="vm-help-text" style={{ marginTop: 4 }}>
                                  Scope: {scopeLabel(event.newScope || event.previousScope)} · By {event.actorEmployeeKey || '—'}
                                </div>
                                <div style={{ marginTop: 4 }}>
                                  <strong>Reason:</strong> {event.reason || 'No reason recorded'}
                                </div>
                                <div className="vm-help-text" style={{ marginTop: 2 }}>{formatDate(event.occurredAt)}</div>
                              </article>
                            ))}
                          </div>
                          <Pagination page={historyPage} totalPages={historyTotalPages} onPageChange={changeHistoryPage} label="Role history pages" />
                        </>
                      )}
                    </section>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </section>
  )
}
