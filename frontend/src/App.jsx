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
import EmployeePasswordSetup from './components/EmployeePasswordSetup'
import './App.css'

function readSetupRoute() {
  if (!window.location.hash.startsWith('#/setup')) return null
  const query = window.location.hash.slice('#/setup'.length).replace(/^\?/, '')
  const token = new URLSearchParams(query).get('token')
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  return { token }
}

function Brand({ compact = false, standalone = false }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}><span className="brand-mark" aria-hidden="true">V</span><span className="brand-copy"><strong>{compact ? 'V-Mart OJT' : 'V-Mart | Digital Conversion OJT'}</strong><small>{compact ? 'Conversion Module' : standalone ? 'Standalone secure sign-in' : 'Development Authentication'}</small></span></div>
}

function Login({ onLogin, busy, error, mode, notice }) {
  const [adminEmail, setAdminEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  if (mode === 'unavailable') return <main className="login-page"><section className="login-card"><Brand /><span className="dev-banner">AUTHENTICATION NOT CONFIGURED</span><h1>Sign in unavailable</h1><p>Standalone authentication has not been configured for this application.</p>{error && <div className="auth-error" role="alert">{error}</div>}</section></main>
  if (mode === 'standalone-password') return <main className="login-page"><section className="login-card"><Brand standalone /><span className="dev-banner">STANDALONE SIGN-IN</span><h1>Sign in to your account</h1><p>Use your individual employee code or username and password.</p>{notice && <div className="permission-update-message" role="status">{notice}</div>}{error && <div className="auth-error" role="alert">{error}</div>}<form className="dev-admin-login" onSubmit={(event) => { event.preventDefault(); onLogin(username.trim(), password) }}><label htmlFor="standalone-username">Employee code or username</label><input id="standalone-username" autoComplete="username" required maxLength={120} value={username} onChange={(event) => setUsername(event.target.value)} /><label htmlFor="standalone-password">Password</label><input id="standalone-password" type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} /><button disabled={busy || !username.trim() || !password} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button></form></section></main>
  return <main className="login-page"><section className="login-card"><Brand /><span className="dev-banner">DEVELOPMENT LOGIN · NOT PEOPLESTRONG</span><h1>Choose a synthetic test identity</h1><p>Local development access only. These identities are synthetic and have no production access.</p>{error && <div className="auth-error" role="alert">{error}</div>}<div className="identity-list">{developmentIdentities.map((identity) => <button key={identity.identityKey} disabled={busy} onClick={() => onLogin(identity.identityKey)}><span><strong>{identity.label}</strong><small>{identity.designation}</small></span><span aria-hidden="true">→</span></button>)}</div><form className="dev-admin-login" onSubmit={(event) => { event.preventDefault(); onLogin(`development-super-admin:${adminEmail.trim().toLowerCase()}`) }}><label htmlFor="dev-super-admin-email">Development Super Admin test account</label><div><input id="dev-super-admin-email" type="email" autoComplete="email" required maxLength={254} value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="Use the email provisioned locally" /><button disabled={busy || !adminEmail.trim()} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button></div><small>Only an email already provisioned in the local development database will work. This is not email verification or production sign-in.</small></form></section></main>
}

function Sidebar({ profile, roles, items, activePage, onNavigate, mobileOpen, onClose }) {
  const mockIdentity = profile.authenticationMode === 'development-mock'
  return <><button className={`sidebar-backdrop ${mobileOpen ? 'is-visible' : ''}`} aria-label="Close navigation" onClick={onClose} /><aside className={`sidebar ${mobileOpen ? 'sidebar-open' : ''}`}><div className="sidebar-brand"><Brand compact /><button className="icon-button sidebar-close" onClick={onClose} aria-label="Close navigation">×</button></div><div className="identity"><span className="eyebrow">{profile.designation}</span><strong>{profile.displayName}</strong><span className="identity-meta">{profile.employeeKey} · {roles.map((role) => role.label).join(', ')}</span></div><nav className="side-nav" aria-label="Primary navigation">{items.map((item) => <button key={item.id} className={`nav-item ${activePage === item.id ? 'nav-active' : ''}`} onClick={() => { onNavigate(item.id); onClose() }}><span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span><span>{item.label}</span></button>)}</nav><div className="sidebar-footer"><span className="demo-badge">{mockIdentity ? 'DEVELOPMENT · SYNTHETIC IDENTITY' : 'STANDALONE ACCOUNT'}</span></div></aside></>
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
    : import.meta.env.VITE_AUTH_MODE === 'disabled' ? 'unavailable' : 'development-mock'

  const restore = useCallback(async () => {
    try {
      const [profile, access] = await Promise.all([authApi.getProfile(), authApi.getAccess()])
      setSession({ profile, roles: access.roles || [] })
      setError('')
    } catch (cause) {
      setSession(null)
      if (cause.status !== 401 && cause.status !== 404) setError(cause.message)
    } finally { setLoading(false) }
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
    setBusy(true); setError(''); setLoginNotice('')
    try {
      await authApi.login(username, password)
      await restore()
      setActivePage('dashboard')
    } catch (cause) { setError(cause.message) } finally { setBusy(false) }
  }

  async function logout() {
    setBusy(true); setError('')
    try { await authApi.logout(); setSession(null); setActivePage('dashboard') }
    catch (cause) { if (cause.status === 401) setSession(null); setError(cause.message) }
    finally { setBusy(false) }
  }

  if (setupRoute) return <EmployeePasswordSetup
    token={setupRoute.token}
    onBack={() => setSetupRoute(null)}
    onComplete={() => {
      setSetupRoute(null)
      setLoginNotice('Your password has been set. You can now sign in with your employee identifier.')
    }}
  />
  if (loading) return <main className="login-page"><section className="login-card"><Brand /><p>Checking your development sessionâ€¦</p></section></main>
  if (!session) return <Login onLogin={login} busy={busy} error={error} mode={authMode} notice={loginNotice} />
  if (!page) return <Login onLogin={login} busy={busy} error="Your account has no available application permissions." mode={authMode} notice={loginNotice} />

  const learnerDesignation = session.roles.some((role) => role.roleCode === 'associate') ? 'Associate'
    : session.roles.some((role) => role.roleCode === 'floor-manager') ? 'Floor Manager' : null

  const mockIdentity = session.profile.authenticationMode === 'development-mock'
  const pageContent = page.id === 'dashboard' && roleCodes.has('super-admin') ? <AdminDashboard />
    : page.id === 'dashboard' && learnerDesignation ? <ConversionDashboard designation={learnerDesignation} />
      : page.id === 'dashboard' && roleCodes.has('store-manager') ? <ReviewerDashboard />
      : page.id === 'super-admin' ? <RoleCatalog />
        : page.id === 'ojt-admin' ? <OjtAdministration />
        : page.id === 'audit-history' ? <AuditHistory />
          : page.id === 'checklist' ? <ChecklistMaster />
            : page.id === 'my-ojt' ? <MyConversionOjt />
              : page.id === 'history' ? <EmployeeHistory />
                : page.id === 'notifications' ? <EmployeeNotifications />
              : page.id === 'associate-observations' ? <ConversionApprovals queue="associate-observations" />
                : page.id === 'ojt-approvals' ? <OjtApprovals />
                  : page.id === 'store-results' ? <ConversionResultsReport mode="store" />
                    : page.id === 'reports' ? <ConversionResultsReport mode="organisation" />
                      : null
  return <div className="app-shell"><Sidebar profile={session.profile} roles={displayRoles} items={items} activePage={page.id} onNavigate={setActivePage} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} /><div className="main-column"><header className="app-header"><div className="header-title-group"><button className="icon-button menu-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><span className="material-symbols-outlined">menu</span></button><div><h1>{page.label}</h1><p>{displayRoles.map((role) => role.label).join(' · ')}</p></div></div><div className="header-actions"><span className="phase-badge">{mockIdentity ? 'DEVELOPMENT' : 'STANDALONE'}</span><span className="avatar" aria-hidden="true">{session.profile.displayName.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span><button className="logout-button" disabled={busy} onClick={logout}>Log out</button></div></header>{error && <div className="auth-error session-error" role="alert">{error}</div>}<main className="page-content">{pageContent}</main></div></div>
}

export default App

