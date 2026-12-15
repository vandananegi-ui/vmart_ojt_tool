import { useEffect, useState } from 'react'
import { authApi } from '../services/api'

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true">V</span><span className="brand-copy"><strong>V-Mart | Digital Conversion OJT</strong><small>Secure password setup</small></span></div>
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
      setError('Password must be between 12 and 1024 characters.')
      return
    }
    if (password !== confirmation) {
      setError('The passwords do not match.')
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

  return <main className="login-page"><section className="login-card">
    <Brand />
    <span className="dev-banner">ONE-TIME PASSWORD SETUP</span>
    <h1>Create your password</h1>
    {verification === 'checking' && <p role="status">Checking your setup link…</p>}
    {verification === 'invalid' && <>
      <div className="auth-error" role="alert">{error || 'This setup link is invalid, expired, or already used.'}</div>
      <p>Ask your administrator to issue a new setup link.</p>
      <button className="retry-button" type="button" onClick={onBack}>Back to sign in</button>
    </>}
    {verification === 'valid' && <>
      <p>Choose a password with at least 12 characters. Your password is stored securely as a hash.</p>
      {error && <div className="auth-error" role="alert">{error}</div>}
      <form className="dev-admin-login" onSubmit={submit}>
        <label htmlFor="new-password">New password</label>
        <input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={password} onChange={(event) => setPassword(event.target.value)} />
        <label htmlFor="confirm-password">Confirm new password</label>
        <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
        <button type="submit" disabled={busy || password.length < 12 || !confirmation}>{busy ? 'Saving password…' : 'Set password'}</button>
      </form>
    </>}
  </section></main>
}
