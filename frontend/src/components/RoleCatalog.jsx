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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadCatalog = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await adminApi.getRoleCatalog()
      setRoles(Array.isArray(result.roles) ? result.roles : [])
    } catch (cause) {
      setError(cause.message || 'Role catalog could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadCatalog() }, [loadCatalog])

  return <section className="role-catalog" aria-labelledby="role-catalog-title" aria-live="polite">
    <div className="role-catalog-heading">
      <div>
        <p className="eyebrow">Platform administration</p>
        <h2 id="role-catalog-title">Role Catalog</h2>
        <p className="role-catalog-copy">Available application roles, permissions, and supported scope types.</p>
      </div>
    </div>

    {loading && <div className="role-catalog-state" role="status">Loading role catalog…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void loadCatalog()}>Try again</button></div>}
    {!loading && !error && roles.length === 0 && <div className="role-catalog-state">No active roles are available.</div>}
    {!loading && !error && roles.length > 0 && <div className="role-grid">{roles.map((role) => <RoleCard key={role.code} role={role} />)}</div>}
    <UserManagement />
  </section>
}
