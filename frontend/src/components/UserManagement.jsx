import { useEffect, useState } from 'react'
import { adminApi } from '../services/api'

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

export default function UserManagement() {
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [searchError, setSearchError] = useState('')
  const [users, setUsers] = useState([])
  const [userPage, setUserPage] = useState(1)
  const [userTotalPages, setUserTotalPages] = useState(0)
  const [userTotal, setUserTotal] = useState(0)
  const [usersLoading, setUsersLoading] = useState(false)
  const [usersError, setUsersError] = useState('')
  const [usersRetry, setUsersRetry] = useState(0)
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState('')
  const [history, setHistory] = useState([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotalPages, setHistoryTotalPages] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRetry, setHistoryRetry] = useState(0)

  useEffect(() => {
    if (!search) return undefined
    let cancelled = false
    setUsersLoading(true)
    setUsersError('')
    adminApi.searchUsers({ search, page: userPage, limit: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return
        setUsers(Array.isArray(result.items) ? result.items : [])
        setUserTotalPages(result.totalPages || 0)
        setUserTotal(result.total || 0)
      })
      .catch((cause) => { if (!cancelled) setUsersError(cause.message || 'Application user search failed.') })
      .finally(() => { if (!cancelled) setUsersLoading(false) })
    return () => { cancelled = true }
  }, [search, userPage, usersRetry])

  useEffect(() => {
    if (!selectedEmployeeKey) return undefined
    let cancelled = false
    setHistoryLoading(true)
    setHistoryError('')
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

  function submitSearch(event) {
    event.preventDefault()
    const value = input.trim()
    if (value.length < 2 || value.length > 64) {
      setSearchError('Enter an employee key with 2 to 64 characters.')
      return
    }
    setSearchError('')
    setSelectedEmployeeKey('')
    setHistory([])
    setHistoryPage(1)
    setSearch(value)
    setUserPage(1)
    setUsersRetry((retry) => retry + 1)
  }

  function selectUser(employeeKey) {
    setSelectedEmployeeKey(employeeKey)
    setHistory([])
    setHistoryPage(1)
    setHistoryRetry((retry) => retry + 1)
  }

  function changeUserPage(page) {
    setSelectedEmployeeKey('')
    setUsers([])
    setUserPage(page)
  }

  return <section className="user-management" aria-labelledby="user-management-title">
    <div className="user-management-heading">
      <div>
        <p className="eyebrow">Read-only application records</p>
        <h2 id="user-management-title">User Management</h2>
        <p className="role-catalog-copy">Searches existing application accounts by employee key. This does not search all V-Mart employees.</p>
      </div>
    </div>

    <form className="user-search-form" onSubmit={submitSearch}>
      <label htmlFor="employee-key-search">Employee code / application employee key</label>
      <div className="user-search-controls">
        <input
          id="employee-key-search"
          value={input}
          onChange={(event) => { setInput(event.target.value); setSearchError('') }}
          maxLength={64}
          autoComplete="off"
          placeholder="Enter at least 2 characters"
          aria-describedby={searchError ? 'user-search-error' : undefined}
        />
        <button className="retry-button search-button" type="submit" disabled={usersLoading}>Search</button>
      </div>
      {searchError && <p id="user-search-error" className="field-error" role="alert">{searchError}</p>}
    </form>

    {usersLoading && <div className="role-catalog-state" role="status">Searching application accounts…</div>}
    {!usersLoading && usersError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{usersError}</span><button className="retry-button" onClick={() => setUsersRetry((retry) => retry + 1)}>Retry</button></div>}
    {!usersLoading && !usersError && search && users.length === 0 && <div className="role-catalog-state">No application accounts matched this employee key.</div>}
    {!usersLoading && !usersError && !search && <div className="role-catalog-state">Search by employee key to view matching application accounts.</div>}

    {!usersLoading && !usersError && users.length > 0 && <div className="user-results-layout">
      <div className="user-results-panel">
        <div className="user-results-summary">{userTotal} application account{userTotal === 1 ? '' : 's'} found</div>
        <ul className="user-results-list">
          {users.map((user) => <li key={user.employeeKey}>
            <button type="button" className={`user-result ${selectedEmployeeKey === user.employeeKey ? 'user-result-selected' : ''}`} aria-pressed={selectedEmployeeKey === user.employeeKey} onClick={() => selectUser(user.employeeKey)}>
              <strong>{user.employeeKey}</strong>
              <span className={`account-status ${user.status === 'active' ? 'account-status-active' : 'account-status-disabled'}`}>{user.status}</span>
              <span className="user-role-summary">{user.roles?.length ? user.roles.map((role) => role.label || role.roleCode).join(', ') : 'No effective roles'}</span>
              <small>Account created {formatDate(user.createdAt)}</small>
            </button>
          </li>)}
        </ul>
        <Pagination page={userPage} totalPages={userTotalPages} onPageChange={changeUserPage} label="Application user search pages" />
      </div>

      {selectedEmployeeKey && <section className="role-history-panel" aria-labelledby="role-history-title">
        <div className="role-history-heading"><div><p className="eyebrow">{selectedEmployeeKey}</p><h3 id="role-history-title">Role History</h3></div></div>
        {historyLoading && <div className="role-catalog-state" role="status">Loading role history…</div>}
        {!historyLoading && historyError && <div className="role-catalog-state role-catalog-error" role="alert"><span>{historyError}</span><button className="retry-button" onClick={() => setHistoryRetry((retry) => retry + 1)}>Retry</button></div>}
        {!historyLoading && !historyError && history.length === 0 && <div className="role-catalog-state">No role history is available for this account.</div>}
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
          <Pagination page={historyPage} totalPages={historyTotalPages} onPageChange={setHistoryPage} label="Role history pages" />
        </>}
      </section>}
    </div>}
  </section>
}
