import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../services/api'
import UserManagement from './UserManagement'
import ClickHouseDirectoryPanel from './ClickHouseDirectoryPanel'
import LeadershipAssignmentPanel from './LeadershipAssignmentPanel'
import { PERMISSION_LABELS, ROLE_GUIDES, getScopeLabel } from '../utils/plainLanguage'
import { ActionableErrorBanner, PageHeader, StatusBadge, SuccessBanner } from './UiFeedback'

const QUICK_REASONS = [
  'Updated L&D team duties for current OJT cycle',
  'Temporarily paused template editing during store audit',
  'Restored report export access for L&D coordinator',
]

function RoleCard({ role }) {
  const guide = ROLE_GUIDES[role.code]
  const permissions = role.permissions || []

  return (
    <article className="role-card">
      <div className="role-card-header">
        <div>
          <h3>{role.label}</h3>
          <p className="vm-help-text" style={{ margin: '2px 0 6px' }}>
            {guide?.summary || 'Assigned workspace access role.'}
          </p>
          <span className="vm-mono-code">{role.code}</span>
        </div>
        {role.sensitive ? (
          <StatusBadge status="pending" label="High-Privilege Role" tone="warning" />
        ) : (
          <StatusBadge status="active" label="Standard Role" tone="neutral" />
        )}
      </div>

      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 6 }}>
          WHERE THIS ROLE APPLIES
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(role.scopeTypes || []).length > 0 ? (
            role.scopeTypes.map((scope) => (
              <span className="vm-badge vm-badge-info" key={scope}>
                {getScopeLabel(scope)}
              </span>
            ))
          ) : (
            <span className="vm-help-text">No scope configured</span>
          )}
        </div>
      </div>

      {guide ? (
        <div className="vm-can-cannot-grid">
          <div className="vm-can-box">
            <h4>
              <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
              What they CAN do
            </h4>
            <ul>
              {guide.canDo.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
          <div className="vm-cannot-box">
            <h4>
              <span className="material-symbols-outlined" aria-hidden="true">block</span>
              What they CANNOT do
            </h4>
            <ul>
              {guide.cannotDo.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </div>
      ) : null}

      <details className="vm-card-muted">
        <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
          View exact granted capabilities ({permissions.length})
        </summary>
        <ul style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 6, fontSize: 13 }}>
          {permissions.map((perm) => {
            const info = PERMISSION_LABELS[perm]
            return (
              <li key={perm}>
                <strong>{info?.label || perm}</strong>
                {info?.description && <div className="vm-help-text">{info.description}</div>}
                <span className="vm-mono-code">{perm}</span>
              </li>
            )
          })}
        </ul>
      </details>
    </article>
  )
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
  const [activeTab, setActiveTab] = useState('accounts')

  const loadCatalog = useCallback(async () => {
    try {
      const result = await adminApi.getRoleCatalog()
      const nextRoles = Array.isArray(result.roles) ? result.roles : []
      const options = Array.isArray(result.trainingPermissions) ? result.trainingPermissions : []
      const ldRole = nextRoles.find((role) => role.code === 'ld-admin')
      setRoles(nextRoles)
      setTrainingPermissions(options)
      setSelectedTrainingPermissions((ldRole?.permissions || []).filter((permission) => options.includes(permission)))
      setError('')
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
      setPermissionError('Please select a quick reason or write a brief note explaining why L&D permissions are changing.')
      return
    }
    if (!window.confirm('Save these L&D Admin permissions? Active L&D Admin users will be asked to sign in again so the new permissions take effect immediately.')) return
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
        ? 'L&D Admin permissions saved. Existing L&D sessions were refreshed and this change is logged in Audit History.'
        : `Permissions saved, but ${[
          !result.sessionsInvalidated && 'active L&D sessions should sign out and back in',
          !result.auditPersisted && 'audit log confirmation is pending',
        ].filter(Boolean).join(' and ')}.`)
    } catch (cause) {
      setPermissionError(cause.message || 'L&D permissions could not be updated.')
    } finally {
      setPermissionBusy(false)
    }
  }

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="role-catalog-title" aria-live="polite">
      <PageHeader
        eyebrow="Super Admin Governance"
        title="People, Roles & Plain-Language Permissions"
        subtitle="Manage employee logins, appoint store reviewers, assign or revoke roles, and see in plain English what every role can and cannot do."
      />

      <nav className="vm-tab-bar" aria-label="Employee Management sections">
        <button
          type="button"
          className={`vm-tab ${activeTab === 'accounts' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('accounts')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">manage_accounts</span>
          <span>Accounts &amp; Role Access</span>
        </button>
        <button
          type="button"
          className={`vm-tab ${activeTab === 'directory' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('directory')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">storefront</span>
          <span>Store Directory &amp; Reviewers</span>
        </button>
        <button
          type="button"
          className={`vm-tab ${activeTab === 'leadership' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('leadership')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
          <span>Leadership &amp; Admin Roles</span>
        </button>
        <button
          type="button"
          className={`vm-tab ${activeTab === 'roles' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('roles')}
        >
          <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
          <span>Roles &amp; What They Can Do</span>
        </button>
      </nav>

      {activeTab === 'accounts' && <UserManagement roles={roles} showDirectory={false} />}
      {activeTab === 'directory' && <ClickHouseDirectoryPanel />}
      {activeTab === 'leadership' && <LeadershipAssignmentPanel />}

      {activeTab === 'roles' && (
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="vm-info-callout">
            <span className="material-symbols-outlined" aria-hidden="true">info</span>
            <div>
              <strong>How V-Mart roles work:</strong> Each role is designed around real store and L&amp;D responsibilities so no single user accidentally reviews their own checklist or alters company pass thresholds. Use the cards below to check what a role allows before assigning or revoking it on an employee’s account.
            </div>
          </div>

          {loading && <div className="vm-card" role="status">Loading role guide and permissions…</div>}
          {!loading && error && (
            <ActionableErrorBanner
              error={error}
              context="loading the role guide"
              onRetry={() => { setError(''); setLoading(true); void loadCatalog() }}
            />
          )}

          {!loading && !error && trainingPermissions.length > 0 && (
            <form className="vm-card" onSubmit={saveTrainingPermissions} style={{ display: 'grid', gap: 16 }}>
              <div className="vm-card-head" style={{ marginBottom: 0 }}>
                <div>
                  <p className="vm-eyebrow">Interactive Permission Control</p>
                  <h3 id="role-catalog-title">Customize L&amp;D Admin Permissions</h3>
                  <p>Turn training capabilities on or off for L&amp;D Admins. User accounts, store approvals, and audit logs always remain restricted to Super Admins.</p>
                </div>
                <StatusBadge status="active" label={`${selectedTrainingPermissions.length} of ${trainingPermissions.length} enabled`} tone="info" />
              </div>

              <div style={{ display: 'grid', gap: 10 }}>
                {trainingPermissions.map((permission) => {
                  const info = PERMISSION_LABELS[permission]
                  const checked = selectedTrainingPermissions.includes(permission)
                  return (
                    <label key={permission} className="permission-toggle-row">
                      <input
                        type="checkbox"
                        disabled={permissionBusy}
                        checked={checked}
                        onChange={(event) => {
                          setSelectedTrainingPermissions((current) => event.target.checked
                            ? [...current, permission]
                            : current.filter((value) => value !== permission))
                          setPermissionError('')
                          setPermissionMessage('')
                        }}
                      />
                      <div style={{ display: 'grid', gap: 3 }}>
                        <strong>{info?.label || permission}</strong>
                        {info?.description && <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{info.description}</span>}
                        {info?.cannotDo && <span style={{ fontSize: 12, color: 'var(--muted)' }}>Limit: {info.cannotDo}</span>}
                        <span className="vm-mono-code" style={{ width: 'fit-content' }}>{permission}</span>
                      </div>
                    </label>
                  )
                })}
              </div>

              <div className="vm-field">
                <label htmlFor="training-permission-reason">Why are you making this change? (Required for audit log)</label>
                <div className="vm-reason-chips">
                  {QUICK_REASONS.map((chip) => (
                    <button
                      type="button"
                      key={chip}
                      className="vm-reason-chip"
                      onClick={() => { setPermissionReason(chip); setPermissionError('') }}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <textarea
                  id="training-permission-reason"
                  className="vm-textarea"
                  placeholder="Write a plain-language reason (e.g. Enabled report export for quarterly store review)"
                  value={permissionReason}
                  maxLength={240}
                  required
                  onChange={(event) => {
                    setPermissionReason(event.target.value)
                    setPermissionError('')
                    setPermissionMessage('')
                  }}
                />
              </div>

              <ActionableErrorBanner error={permissionError} context="saving L&D permissions" onDismiss={() => setPermissionError('')} />
              <SuccessBanner message={permissionMessage} onDismiss={() => setPermissionMessage('')} />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                <button className="vm-btn-primary" type="submit" disabled={permissionBusy || !permissionReason.trim()}>
                  <span className="material-symbols-outlined" aria-hidden="true">save</span>
                  <span>{permissionBusy ? 'Saving permissions…' : 'Save L&D Admin permissions'}</span>
                </button>
                <span className="vm-help-text">
                  Existing L&amp;D Admin sessions will refresh automatically when saved.
                </span>
              </div>
            </form>
          )}

          {!loading && !error && roles.length > 0 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18 }}>All V-Mart OJT Roles Explained</h3>
                <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
                  Reference guide showing what each role can do and cannot do across store operations and administration.
                </p>
              </div>
              <div className="role-grid">
                {roles.map((role) => <RoleCard key={role.code} role={role} />)}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
