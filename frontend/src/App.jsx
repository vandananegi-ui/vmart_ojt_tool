import { useCallback, useEffect, useMemo, useState } from 'react'
import { authApi } from './services/api'
import { developmentIdentities, getNavigationItems } from './roleConfig'
import AdminDashboard from './components/AdminDashboard'
import AuditHistory from './components/AuditHistory'
import RoleCatalog from './components/RoleCatalog'
import ChecklistMaster from './components/ChecklistMaster'
import MyConversionOjt from './components/MyConversionOjt'
import ConversionDashboard from './components/ConversionDashboard'
import EmployeeHistory from './components/EmployeeHistory'
import EmployeeNotifications from './components/EmployeeNotifications'
import OjtAdministration from './components/OjtAdministration'
import ConversionApprovals from './components/ConversionApprovals'
import OjtApprovals from './components/OjtApprovals'
import ReviewerDashboard from './components/ReviewerDashboard'
import ConversionResultsReport from './components/ConversionResultsReport'
import ScopedDashboard from './components/ScopedDashboard'
import EmployeePasswordSetup from './components/EmployeePasswordSetup'
import { ActionableErrorBanner, SuccessBanner } from './components/UiFeedback'
import './App.css'

function readSetupRoute() {
  if (!window.location.hash.startsWith('#/setup')) return null
  const query = window.location.hash.slice('#/setup'.length).replace(/^\?/, '')
  const token = new URLSearchParams(query).get('token')
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  return { token }
}

function Brand({ compact = false, standalone = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <span className="brand-mark" aria-hidden="true">V</span>
      <span className="brand-copy">
        <strong>{compact ? 'V-Mart OJT' : 'V-Mart | Digital Conversion OJT'}</strong>
        <small>
          {compact
            ? 'Store & L&D Operations'
            : standalone
              ? 'Secure employee & admin sign-in'
              : 'Local training & test workspace'}
        </small>
      </span>
    </div>
  )
}

function Login({ onLogin, busy, error, mode, notice }) {
  const [adminEmail, setAdminEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  if (mode === 'unavailable') {
    return (
      <main className="login-page">
        <section className="login-card">
          <Brand />
          <span className="dev-banner">SIGN-IN NOT CONFIGURED</span>
          <h1>Sign in is currently unavailable</h1>
          <p>Account sign-in has not been enabled for this environment yet. Contact your IT or L&amp;D administrator for assistance.</p>
          <ActionableErrorBanner error={error} context="sign-in setup" />
        </section>
      </main>
    )
  }

  if (mode === 'standalone-password') {
    return (
      <main className="login-page">
        <section className="login-card">
          <Brand standalone />
          <span className="dev-banner">V-MART CONVERSION OJT SIGN-IN</span>
          <h1>Sign in to continue</h1>
          <p>Enter your employee code or full name. If your Super Admin gave you a one-time setup link, open that link first to choose your password.</p>
          <SuccessBanner message={notice} />
          <ActionableErrorBanner error={error} context="sign in" />
          <form
            className="dev-admin-login"
            onSubmit={(event) => {
              event.preventDefault()
              onLogin(username.trim(), password)
            }}
          >
            <label htmlFor="standalone-username">Employee code or name</label>
            <input
              id="standalone-username"
              autoComplete="username"
              required
              maxLength={120}
              placeholder="e.g. EMP1042 or Priya Sharma"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            <label htmlFor="standalone-password">Password (optional for Store Staff; required for Admins)</label>
            <input
              id="standalone-password"
              type="password"
              autoComplete="current-password"
              maxLength={1024}
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button disabled={busy || !username.trim()} type="submit">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <Brand />
        <span className="dev-banner">LOCAL PRACTICE &amp; TEST SIGN-IN</span>
        <h1>Choose a store or admin role</h1>
        <p>Pick any sample profile below to preview how V-Mart staff and administrators experience Digital Conversion OJT.</p>
        <SuccessBanner message={notice} />
        <ActionableErrorBanner error={error} context="test sign-in" />
        <div className="identity-list">
          {developmentIdentities.map((identity) => (
            <button key={identity.identityKey} disabled={busy} onClick={() => onLogin(identity.identityKey)}>
              <span>
                <strong>{identity.label}</strong>
                <small>{identity.designation}</small>
              </span>
              <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </button>
          ))}
        </div>
        <form
          className="dev-admin-login"
          onSubmit={(event) => {
            event.preventDefault()
            onLogin(`development-super-admin:${adminEmail.trim().toLowerCase()}`)
          }}
        >
          <label htmlFor="dev-super-admin-email">Or sign in as a provisioned Super Admin</label>
          <div>
            <input
              id="dev-super-admin-email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={adminEmail}
              onChange={(event) => setAdminEmail(event.target.value)}
              placeholder="admin@vmart.example"
            />
            <button disabled={busy || !adminEmail.trim()} type="submit">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
          <small>Only Super Admin email addresses already set up in your local database can sign in here.</small>
        </form>
      </section>
    </main>
  )
}

function Sidebar({ profile, roles, items, activePage, onNavigate, mobileOpen, onClose }) {
  const mockIdentity = profile.authenticationMode === 'development-mock'
  return (
    <>
      <button
        type="button"
        className={`sidebar-backdrop ${mobileOpen ? 'is-visible' : ''}`}
        aria-label="Close navigation"
        onClick={onClose}
      />
      <aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <Brand compact />
          <button type="button" className="sidebar-close" onClick={onClose} aria-label="Close navigation">
            ×
          </button>
        </div>
        <div className="identity">
          <span className="eyebrow">{profile.designation || 'V-Mart Team Member'}</span>
          <strong>{profile.displayName}</strong>
          <span className="identity-meta">
            {profile.employeeKey} · {roles.map((role) => role.label).join(', ')}
            {profile.homeStoreKey ? ` · Store ${profile.homeStoreKey}` : ''}
          </span>
        </div>
        <nav className="side-nav" aria-label="Primary navigation">
          {items.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`nav-item ${activePage === item.id ? 'nav-active' : ''}`}
              onClick={() => {
                onNavigate(item.id)
                onClose()
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
              <span className="nav-item-text">
                <span>{item.label}</span>
                {item.subtitle && <small>{item.subtitle}</small>}
              </span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="demo-badge">
            {mockIdentity ? 'LOCAL TEST MODE' : 'V-MART STANDALONE ACCOUNT'}
          </span>
        </div>
      </aside>
    </>
  )
}

function App() {
  const [setupRoute, setSetupRoute] = useState(readSetupRoute)
  const [skipRestore] = useState(Boolean(setupRoute))
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(!setupRoute)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loginNotice, setLoginNotice] = useState('')
  const [activePage, setActivePage] = useState('dashboard')
  const [mobileOpen, setMobileOpen] = useState(false)

  const production = !import.meta.env.DEV
  const authMode = production || import.meta.env.VITE_AUTH_MODE === 'standalone'
    ? 'standalone-password'
    : import.meta.env.VITE_AUTH_MODE === 'disabled'
      ? 'unavailable'
      : 'development-mock'

  const restore = useCallback(async () => {
    try {
      const [profile, access] = await Promise.all([authApi.getProfile(), authApi.getAccess()])
      setSession({ profile, roles: access.roles || [] })
      setError('')
    } catch (cause) {
      setSession(null)
      if (cause.status !== 401 && cause.status !== 404) setError(cause.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (setupRoute || skipRestore) return undefined
    const task = window.setTimeout(() => { void restore() }, 0)
    return () => window.clearTimeout(task)
  }, [restore, setupRoute, skipRestore])

  useEffect(() => {
    if (!session?.profile.expiresAt) return undefined
    const remaining = new Date(session.profile.expiresAt).getTime() - Date.now()
    const timeout = window.setTimeout(() => setSession(null), Math.max(0, remaining))
    return () => window.clearTimeout(timeout)
  }, [session])

  const roleCodes = useMemo(() => new Set(session?.roles.map((role) => role.roleCode) || []), [session])
  const items = getNavigationItems(session?.roles || [])
  const displayRoles = [...new Map((session?.roles || []).map((role) => [role.roleCode, role])).values()]
  const page = items.find((item) => item.id === activePage) || items[0]

  async function login(username, password) {
    setBusy(true)
    setError('')
    setLoginNotice('')
    try {
      await authApi.login(username, password)
      await restore()
      setActivePage('dashboard')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await authApi.logout()
      setSession(null)
      setActivePage('dashboard')
    } catch (cause) {
      if (cause.status === 401) setSession(null)
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  if (setupRoute) {
    return (
      <EmployeePasswordSetup
        token={setupRoute.token}
        onBack={() => setSetupRoute(null)}
        onComplete={() => {
          setSetupRoute(null)
          setLoginNotice('Your password is ready. Sign in below using your employee code or name.')
        }}
      />
    )
  }

  if (loading) {
    return (
      <main className="login-page">
        <section className="login-card">
          <Brand />
          <p style={{ marginTop: 18 }}>Opening your V-Mart Conversion OJT workspace…</p>
        </section>
      </main>
    )
  }

  if (!session) return <Login onLogin={login} busy={busy} error={error} mode={authMode} notice={loginNotice} />
  if (!page) {
    return (
      <Login
        onLogin={login}
        busy={busy}
        error="Your account does not have an active role yet. Ask your Super Admin to assign your role in Employee Management."
        mode={authMode}
        notice={loginNotice}
      />
    )
  }

  const learnerDesignation = session.roles.some((role) => role.roleCode === 'associate')
    ? 'Associate'
    : session.roles.some((role) => role.roleCode === 'floor-manager')
      ? 'Floor Manager'
      : null

  const scopedRole = session.roles.find((role) => ['regional-manager', 'zonal-trainer', 'ld-admin'].includes(role.roleCode))
  const mockIdentity = session.profile.authenticationMode === 'development-mock'
  const pageContent = page.id === 'dashboard' && roleCodes.has('super-admin') ? (
    <AdminDashboard onNavigate={setActivePage} />
  ) : page.id === 'dashboard' && learnerDesignation ? (
    <ConversionDashboard designation={learnerDesignation} onNavigate={setActivePage} />
  ) : page.id === 'dashboard' && roleCodes.has('store-manager') ? (
    <ReviewerDashboard onOpenApprovals={() => setActivePage('ojt-approvals')} onNavigate={setActivePage} />
  ) : page.id === 'dashboard' && scopedRole ? (
    <ScopedDashboard
      roleCode={scopedRole.roleCode}
      scopeLabel={scopedRole.scope?.id ? `${scopedRole.scope.type}: ${scopedRole.scope.id}` : ''}
      onNavigate={setActivePage}
    />
  ) : page.id === 'super-admin' ? (
    <RoleCatalog />
  ) : page.id === 'ojt-admin' ? (
    <OjtAdministration />
  ) : page.id === 'audit-history' ? (
    <AuditHistory />
  ) : page.id === 'checklist' ? (
    <ChecklistMaster />
  ) : page.id === 'my-ojt' ? (
    <MyConversionOjt />
  ) : page.id === 'history' ? (
    <EmployeeHistory />
  ) : page.id === 'notifications' ? (
    <EmployeeNotifications onNavigate={setActivePage} />
  ) : page.id === 'associate-observations' ? (
    <ConversionApprovals queue="associate-observations" />
  ) : page.id === 'ojt-approvals' ? (
    <OjtApprovals />
  ) : page.id === 'store-results' ? (
    <ConversionResultsReport mode="store" />
  ) : page.id === 'scoped-results' ? (
    <ConversionResultsReport mode="region" />
  ) : page.id === 'zone-results' ? (
    <ConversionResultsReport mode="zone" />
  ) : page.id === 'reports' ? (
    <ConversionResultsReport mode="organisation" />
  ) : null

  return (
    <div className="app-shell">
      <Sidebar
        profile={session.profile}
        roles={displayRoles}
        items={items}
        activePage={page.id}
        onNavigate={setActivePage}
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
      />
      <div className="main-column">
        <header className="app-header">
          <div className="header-title-group">
            <button
              type="button"
              className="menu-button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>
            <div>
              <h1>{page.label}</h1>
              <p>
                Signed in as {displayRoles.map((role) => role.label).join(' · ')}
                {session.profile.homeStoreKey ? ` · Store ${session.profile.homeStoreKey}` : ''}
              </p>
            </div>
          </div>
          <div className="header-actions">
            <span className="phase-badge">{mockIdentity ? 'TEST MODE' : 'LIVE'}</span>
            <span className="avatar" aria-hidden="true">
              {session.profile.displayName.split(' ').map((part) => part[0]).join('').slice(0, 2)}
            </span>
            <button type="button" className="logout-button" disabled={busy} onClick={logout}>
              <span className="material-symbols-outlined" aria-hidden="true">logout</span>
              <span>Log out</span>
            </button>
          </div>
        </header>
        {error && (
          <div style={{ padding: '16px 28px 0' }}>
            <ActionableErrorBanner error={error} context="your session" onDismiss={() => setError('')} />
          </div>
        )}
        <main className="page-content">{pageContent}</main>
      </div>
    </div>
  )
}

export default App
