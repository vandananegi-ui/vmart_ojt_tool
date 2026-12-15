import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import UserManagement from './UserManagement'

function RoleCard({ role }) {
  return <article className="role-card">
    <div className="role-card-header">
      <div>
        <h3>{role.label}</h3>
        <code>{role.code}</code>
      </div>
      {role.sensitive && <span className="role-sensitive">Sensitive role</span>}
    </div>
    <div className="role-card-section">
      <h4>Supported scope types</h4>
      {role.scopeTypes?.length
        ? <ul className="role-chip-list">{role.scopeTypes.map((scope) => <li className="role-chip" key={scope}>{scope}</li>)}</ul>
        : <p className="role-empty-detail">No scope types configured.</p>}
    </div>
    <div className="role-card-section">
      <h4>Available permissions</h4>
      {role.permissions?.length
        ? <ul className="permission-list">{role.permissions.map((permission) => <li key={permission}><code>{permission}</code></li>)}</ul>
        : <p className="role-empty-detail">No permissions configured.</p>}
    </div>
  </article>
}

export default function RoleCatalog() {
  const [roles, setRoles] = useState([])
  const [trainingPermissions, setTrainingPermissions] = useState([])
  const [selectedTrainingPermissions, setSelectedTrainingPermissions] = useState([])
  const [permissionReason, setPermissionReason] = useState('')
  const [permissionBusy, setPermissionBusy] = useState(false)
  const [permissionError, setPermissionError] = useState('')
  const [permissionMessage, setPermissionMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadCatalog = useCallback(async () => {
    try {
      const result = await adminApi.getRoleCatalog()
      const nextRoles = Array.isArray(result.roles) ? result.roles : []
      const options = Array.isArray(result.trainingPermissions) ? result.trainingPermissions : []
      const ldRole = nextRoles.find((role) => role.code === 'ld-admin')
      setRoles(nextRoles)
      setTrainingPermissions(options)
      setSelectedTrainingPermissions((ldRole?.permissions || []).filter((permission) => options.includes(permission)))
    } catch (cause) {
      setError(cause.message || 'Role catalog could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const task = window.setTimeout(() => { void loadCatalog() }, 0)
    return () => window.clearTimeout(task)
  }, [loadCatalog])

  async function saveTrainingPermissions(event) {
    event.preventDefault()
    const reason = permissionReason.trim()
    if (!reason) {
      setPermissionError('A reason is required for every permission change.')
      return
    }
    if (!window.confirm('Save these L&D Admin permissions? Existing L&D sessions will be invalidated.')) return
    setPermissionBusy(true)
    setPermissionError('')
    setPermissionMessage('')
    try {
      const result = await adminApi.updateTrainingPermissions(selectedTrainingPermissions, reason)
      setRoles((current) => current.map((role) => role.code === 'ld-admin'
        ? { ...role, permissions: result.permissions }
        : role))
      setPermissionReason('')
      setPermissionMessage(result.sessionsInvalidated && result.auditPersisted
        ? 'L&D permissions updated and the change recorded.'
        : `Permissions updated, but ${[
          !result.sessionsInvalidated && 'some L&D sessions could not be invalidated',
          !result.auditPersisted && 'the audit projection could not be confirmed',
        ].filter(Boolean).join(' and ')}. Review the audit history and session status.`)
    } catch (cause) {
      setPermissionError(cause.message || 'L&D permissions could not be updated.')
    } finally {
      setPermissionBusy(false)
    }
  }

  return <section className="role-catalog" aria-labelledby="role-catalog-title" aria-live="polite">
    <UserManagement roles={roles} />
    <div className="role-catalog-heading">
      <div>
        <p className="eyebrow">Platform administration</p>
        <h2 id="role-catalog-title">Role &amp; Permission Catalog</h2>
        <p className="role-catalog-copy">Available application roles, permissions, and supported scope types.</p>
      </div>
    </div>

    {loading && <div className="role-catalog-state" role="status">Loading role catalog…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => { setError(''); setLoading(true); void loadCatalog() }}>Try again</button></div>}
    {!loading && !error && roles.length === 0 && <div className="role-catalog-state">No active roles are available.</div>}
    {!loading && !error && roles.length > 0 && <div className="role-grid">{roles.map((role) => <RoleCard key={role.code} role={role} />)}</div>}
    {!loading && !error && trainingPermissions.length > 0 && <form className="role-permission-editor" onSubmit={saveTrainingPermissions}>
      <div>
        <p className="eyebrow">Supported L&D permission controls</p>
        <h3>Manage L&D Admin permissions</h3>
        <p className="role-catalog-copy">Only documented training permissions can be changed. Platform permissions are never delegated here.</p>
      </div>
      <fieldset disabled={permissionBusy}>
        <legend>Allowed training permissions</legend>
        {trainingPermissions.map((permission) => <label key={permission}>
          <input
            type="checkbox"
            checked={selectedTrainingPermissions.includes(permission)}
            onChange={(event) => setSelectedTrainingPermissions((current) => event.target.checked
              ? [...current, permission]
              : current.filter((value) => value !== permission))}
          />
          <code>{permission}</code>
        </label>)}
      </fieldset>
      <label className="permission-reason-label" htmlFor="training-permission-reason">Reason for change</label>
      <textarea id="training-permission-reason" value={permissionReason} maxLength={240} required onChange={(event) => { setPermissionReason(event.target.value); setPermissionError(''); setPermissionMessage('') }} />
      {permissionError && <p className="field-error" role="alert">{permissionError}</p>}
      {permissionMessage && <p className="permission-update-message" role="status">{permissionMessage}</p>}
      <button className="ojt-save-button" type="submit" disabled={permissionBusy || !permissionReason.trim()}>{permissionBusy ? 'Saving…' : 'Save permissions'}</button>
    </form>}
  </section>
}
