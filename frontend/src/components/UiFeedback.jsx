import { describeError } from '../utils/plainLanguage'

export function PageHeader({ eyebrow, title, titleId, subtitle, actions }) {
  return (
    <header className="vm-page-header">
      <div className="vm-page-header-copy">
        {eyebrow && <p className="vm-eyebrow">{eyebrow}</p>}
        <h2 id={titleId}>{title}</h2>
        {subtitle && <p className="vm-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="vm-page-header-actions">{actions}</div>}
    </header>
  )
}

export function ActionableErrorBanner({ error, context = '', onRetry, onDismiss }) {
  if (!error) return null
  const info = describeError(error, context)
  return (
    <div className="vm-error-card" role="alert">
      <span className="material-symbols-outlined vm-error-icon" aria-hidden="true">error_outline</span>
      <div className="vm-error-body">
        <strong>{info.title}</strong>
        <p className="vm-error-what"><span>What happened:</span> {info.whatHappened}</p>
        <p className="vm-error-fix"><span>How to fix it:</span> {info.howToFix}</p>
      </div>
      {(onRetry || onDismiss) && (
        <div className="vm-error-actions">
          {onRetry && <button type="button" className="vm-btn vm-btn-secondary" onClick={onRetry}>Try again</button>}
          {onDismiss && <button type="button" className="vm-btn vm-btn-ghost" onClick={onDismiss} aria-label="Dismiss message">Dismiss</button>}
        </div>
      )}
    </div>
  )
}

export function SuccessBanner({ message, onDismiss }) {
  if (!message) return null
  return (
    <div className="vm-success-card" role="status">
      <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="vm-btn vm-btn-ghost" onClick={onDismiss} aria-label="Dismiss notice">Dismiss</button>
      )}
    </div>
  )
}

const TONE_MAP = {
  approved: { tone: 'success', icon: 'check_circle', text: 'Approved' },
  completed: { tone: 'success', icon: 'check_circle', text: 'Completed' },
  pass: { tone: 'success', icon: 'verified', text: 'Passed' },
  active: { tone: 'success', icon: 'check_circle', text: 'Active' },
  published: { tone: 'success', icon: 'public', text: 'Published' },
  configured: { tone: 'success', icon: 'lock', text: 'Password set' },

  in_progress: { tone: 'info', icon: 'edit_note', text: 'In Progress' },
  submitted: { tone: 'info', icon: 'hourglass_top', text: 'Submitted for Review' },
  draft: { tone: 'info', icon: 'draft', text: 'Draft' },
  assigned: { tone: 'neutral', icon: 'assignment', text: 'Not Started' },

  returned: { tone: 'warning', icon: 'reply', text: 'Returned for Correction' },
  pending: { tone: 'warning', icon: 'schedule', text: 'Setup Pending' },
  'on notice period': { tone: 'warning', icon: 'warning', text: 'On Notice Period' },

  overdue: { tone: 'danger', icon: 'event_busy', text: 'Overdue' },
  fail: { tone: 'danger', icon: 'cancel', text: 'Failed' },
  disabled: { tone: 'danger', icon: 'block', text: 'Deactivated' },
  deactivated: { tone: 'danger', icon: 'block', text: 'Deactivated' },
  retired: { tone: 'neutral', icon: 'archive', text: 'Deactivated' },
  inactive: { tone: 'neutral', icon: 'pause_circle', text: 'Inactive' },
}

export function StatusBadge({ status, label, tone }) {
  const key = String(status || '').trim().toLowerCase()
  const mapped = TONE_MAP[key] || { tone: 'neutral', icon: 'info', text: status || 'Unknown' }
  const resolvedTone = tone || mapped.tone
  const resolvedLabel = label || mapped.text
  return (
    <span className={`vm-badge vm-badge-${resolvedTone}`}>
      <span className="material-symbols-outlined vm-badge-icon" aria-hidden="true">{mapped.icon}</span>
      <span>{resolvedLabel}</span>
    </span>
  )
}

export function StepProgressRail({ steps = [], currentStep = 1 }) {
  return (
    <ol className="vm-step-rail" aria-label="Workflow steps">
      {steps.map((step, idx) => {
        const num = idx + 1
        const done = num < currentStep || step.done
        const active = num === currentStep && !done
        return (
          <li key={step.title} className={`vm-step-item ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
            <span className="vm-step-num" aria-hidden="true">
              {done ? <span className="material-symbols-outlined">check</span> : num}
            </span>
            <div>
              <strong>{step.title}</strong>
              {step.subtitle && <small>{step.subtitle}</small>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
