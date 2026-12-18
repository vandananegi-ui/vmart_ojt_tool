import { useEffect, useState } from 'react'
import { authApi } from '../services/api'
import { ActionableErrorBanner } from './UiFeedback'

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">V</span>
      <span className="brand-copy">
        <strong>V-Mart | Digital Conversion OJT</strong>
        <small>First-time password setup</small>
      </span>
    </div>
  )
}

export default function EmployeePasswordSetup({ token, onComplete, onBack }) {
  const [verification, setVerification] = useState(token ? 'checking' : 'invalid')
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    authApi.verifySetupToken(token)
      .then(() => { if (!cancelled) setVerification('valid') })
      .catch((cause) => {
        if (!cancelled) {
          setVerification('invalid')
          setError(cause.message || 'This setup link is invalid, expired, or already used.')
        }
      })
    return () => { cancelled = true }
  }, [token])

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (password.length < 12 || password.length > 1024) {
      setError('Please choose a password that is at least 12 characters long.')
      return
    }
    if (password !== confirmation) {
      setError('Both password fields must match exactly.')
      return
    }
    setBusy(true)
    try {
      await authApi.setInitialPassword(token, password)
      onComplete()
    } catch (cause) {
      setError(cause.message || 'Password setup could not be completed.')
      if (cause.status === 400 || cause.status === 429 || cause.status === 503) setVerification('invalid')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <Brand />
        <span className="dev-banner">ONE-TIME PASSWORD SETUP</span>
        <h1>Create your account password</h1>
        {verification === 'checking' && <p role="status">Verifying your one-time setup link…</p>}
        {verification === 'invalid' && (
          <>
            <ActionableErrorBanner
              error={error || 'This setup link has expired or has already been used.'}
              context="your password setup link"
            />
            <p style={{ marginTop: 14 }}>
              Ask your Super Admin to open <strong>Employee Management → Accounts &amp; Roles</strong> and click <strong>Issue Setup Link</strong> to send you a fresh link.
            </p>
            <button className="vm-btn" type="button" onClick={onBack}>Back to sign in</button>
          </>
        )}
        {verification === 'valid' && (
          <>
            <p>Choose a password with at least <strong>12 characters</strong> (for example, a 3-word phrase you remember easily).</p>
            <ActionableErrorBanner error={error} context="saving your password" onDismiss={() => setError('')} />
            <form className="dev-admin-login" onSubmit={submit}>
              <label htmlFor="new-password">New password (minimum 12 characters)</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={1024}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <small>Current length: {password.length} / 12 characters minimum</small>
              <label htmlFor="confirm-password">Re-enter new password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={1024}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <button type="submit" disabled={busy || password.length < 12 || !confirmation}>
                {busy ? 'Saving password…' : 'Save password & continue'}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}
