import { useCallback, useEffect, useMemo, useState } from 'react'
import { conversionApi } from '../services/api'
import { ActionableErrorBanner, PageHeader, StatusBadge, SuccessBanner } from './UiFeedback'

const queueCopy = {
  'associate-observations': {
    eyebrow: 'L1 Reviewer Workspace · Associate Conversion OJT',
    title: 'Associate OJT Approvals',
    description: 'Review Associate Conversion OJT checklists submitted in your store, add remarks, return for correction, or approve.',
  },
  'final-approvals': {
    eyebrow: 'L2 Reviewer Workspace · Associate Conversion OJT',
    title: 'Final Approvals',
    description: 'Associate checklists approved by the L1 Floor Manager and awaiting your final store-level decision.',
  },
  'floor-manager-reviews': {
    eyebrow: 'L1 Reviewer Workspace · Floor Manager Conversion OJT',
    title: 'Floor Manager Reviews',
    description: 'Floor Manager checklists submitted in your store for first-level verification and approval.',
  },
}

const fallbackCopy = {
  eyebrow: 'Assigned Reviewer Queue',
  title: 'Pending Conversion OJT Reviews',
  description: 'Select an employee below to inspect their submitted checklist and record your review decision.',
}

const RETURN_REASON_CHIPS = [
  'Needs coaching on customer greeting & DILO step',
  'Please re-verify ratings with store floor demonstration',
  'Incomplete observation context — please review and resubmit',
]

const RATING_SUBTEXT = {
  Always: 'Consistently demonstrated',
  Sometimes: 'Partially / needs coaching',
  Never: 'Not yet demonstrated',
}

function ratingButtonClass(option, selected) {
  if (!selected) return 'ojt-rating-btn'
  if (option === 'Always') return 'ojt-rating-btn is-selected-always'
  if (option === 'Sometimes') return 'ojt-rating-btn is-selected-sometimes'
  return 'ojt-rating-btn is-selected-never'
}

function levelLabel(level, designation) {
  if (level === 'L2') return 'L2 · Store Manager / ASM'
  if (designation === 'floor_manager') return 'L1 · Store Manager / ASM'
  return 'L1 · Store / Floor Reviewer'
}

function designationLabel(designation) {
  return designation === 'associate' ? 'Associate' : 'Floor Manager'
}

function serialLabel(serial) {
  return serial === null || serial === undefined ? '—' : serial
}

function flattenItems(sections) {
  return sections.flatMap((section) => section.items || [])
}

function ReviewChain({ chain, designation }) {
  if (!chain?.length) return null
  return (
    <section className="vm-card-muted" aria-label="Review progress" style={{ display: 'grid', gap: 10 }}>
      <h4 style={{ margin: 0, fontSize: 14 }}>Approval Chain Progress</h4>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        {chain.map((step) => (
          <div
            key={`${step.level}-${step.reviewerEmployeeKey}`}
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              display: 'grid',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>{levelLabel(step.level, designation)}</strong>
              <StatusBadge
                status={step.status === 'pending' ? 'submitted' : step.decision}
                label={step.status === 'pending' ? 'Waiting' : step.decision === 'returned' ? 'Returned' : 'Approved'}
              />
            </div>
            <span className="vm-mono-code" style={{ width: 'fit-content' }}>{step.reviewerEmployeeKey}</span>
            <small className="vm-help-text">
              {step.status === 'pending'
                ? 'Awaiting decision'
                : `${step.decision === 'returned' ? 'Returned' : 'Approved'}${step.reviewedAt ? ` · ${new Date(step.reviewedAt).toLocaleString()}` : ''}`}
            </small>
          </div>
        ))}
      </div>
    </section>
  )
}

export default function ConversionApprovals({ queue }) {
  const copy = queueCopy[queue] || fallbackCopy
  const isFinalApproval = queue === 'final-approvals'
  const [items, setItems] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [comment, setComment] = useState('')
  const [remarks, setRemarks] = useState({})
  const [correctedResponses, setCorrectedResponses] = useState({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await conversionApi.getPendingReviews(queue)
      setItems(result.items || [])
      setSelectedId(null)
      setComment('')
      setRemarks({})
      setCorrectedResponses({})
    } catch (cause) {
      setError(cause.message || 'Pending reviews could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [queue])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  const selected = items.find((item) => item.assignmentId === selectedId)
  const selectedItems = useMemo(() => flattenItems(selected?.sections || []), [selected])
  const previousReview = selected?.reviewChain?.find((step) => step.status !== 'pending') || null

  function openChecklist(item) {
    setSelectedId(item.assignmentId)
    setComment('')
    setRemarks({})
    setCorrectedResponses({})
    setMessage('')
    setError('')
  }

  function closeChecklist() {
    setSelectedId(null)
    setComment('')
    setRemarks({})
    setCorrectedResponses({})
  }

  async function review(decision) {
    if (!selected) return
    if (decision === 'returned' && !comment.trim()) {
      setError('Please write or pick a short correction note below before returning this checklist to the employee.')
      return
    }
    const confirmText = decision === 'returned'
      ? `Return ${selected.employeeKey}’s checklist for correction? They will be notified to update and resubmit.`
      : `Approve ${selected.employeeKey}’s Conversion OJT checklist?`
    if (!window.confirm(confirmText)) return

    setBusy(true)
    setError('')
    setMessage('')
    try {
      const itemRemarks = selectedItems
        .map((entry) => ({ itemKey: entry.itemKey, comment: (remarks[entry.itemKey] || '').trim() }))
        .filter((entry) => entry.comment)
      await conversionApi.submitReview(selected.assignmentId, {
        decision,
        comment: comment.trim(),
        remarks: itemRemarks,
        ...(Object.keys(correctedResponses).length > 0 ? { correctedResponses } : {}),
      })
      setMessage(decision === 'returned'
        ? 'Checklist returned to the employee with your feedback.'
        : 'Review saved! The checklist has been approved.')
      await load()
    } catch (cause) {
      setError(cause.message || 'Your review could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="conversion-approvals-title" aria-live="polite">
      <PageHeader
        eyebrow={copy.eyebrow}
        titleId="conversion-approvals-title"
        title={copy.title}
        subtitle={copy.description}
        actions={
          <button className="vm-btn" type="button" onClick={() => void load()} disabled={loading || busy}>
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
            <span>Refresh Queue</span>
          </button>
        }
      />

      {loading && <div className="vm-card" role="status">Loading pending store reviews…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="reviewing OJT submissions" onRetry={() => void load()} onDismiss={() => setError('')} />
      )}
      <SuccessBanner message={message} onDismiss={() => setMessage('')} />

      {!loading && !error && !selected && items.length === 0 && (
        <div className="vm-card" style={{ display: 'grid', gap: 6 }}>
          <strong>No checklists waiting for your review</strong>
          <p className="vm-help-text" style={{ margin: 0 }}>
            All submitted Conversion OJT checklists in this queue have been processed. Click Refresh anytime to check for new submissions.
          </p>
        </div>
      )}

      {!loading && !error && !selected && items.length > 0 && (
        <nav style={{ display: 'grid', gap: 10 }} aria-label="Employees awaiting checklist review">
          {items.map((item) => (
            <button
              key={item.assignmentId}
              type="button"
              className="vm-card"
              onClick={() => openChecklist(item)}
              style={{
                textAlign: 'left',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'grid', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 16 }}>{item.employeeKey}</strong>
                  <StatusBadge status="submitted" label={levelLabel(item.reviewLevel, item.designation)} />
                </div>
                <div style={{ fontSize: 14, color: 'var(--ink-secondary)' }}>
                  {designationLabel(item.designation)} · {item.templateTitle} · Attempt {item.attemptNumber}
                </div>
                <small className="vm-help-text">Submitted {new Date(item.submittedAt).toLocaleString()}</small>
              </div>
              <span className="vm-btn-primary" style={{ pointerEvents: 'none' }}>
                <span>Review Checklist</span>
                <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
              </span>
            </button>
          ))}
        </nav>
      )}

      {!loading && !error && selected && (
        <article style={{ display: 'grid', gap: 18 }}>
          <div>
            <button type="button" className="vm-btn" onClick={closeChecklist} disabled={busy}>
              <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Queue ({items.length})</span>
            </button>
          </div>

          <section className="vm-card" style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <p className="vm-eyebrow">{levelLabel(selected.reviewLevel, selected.designation)} · Store {selected.storeKey}</p>
                <h3 style={{ margin: 0, fontSize: 20 }}>{selected.templateTitle}</h3>
                <p className="vm-help-text" style={{ margin: '4px 0 0', fontSize: 14 }}>
                  Employee <span className="vm-mono-code">{selected.employeeKey}</span> · Attempt {selected.attemptNumber} · Submitted {new Date(selected.submittedAt).toLocaleString()}
                </p>
              </div>
              <StatusBadge status="submitted" label="Waiting for Your Decision" />
            </div>

            <div className="vm-info-callout">
              <span className="material-symbols-outlined" aria-hidden="true">rule</span>
              <span>
                Verify each observation rating below and adjust any rating if needed based on floor observation. Numeric marks and percentages stay hidden until final approval.
              </span>
            </div>

            {previousReview && previousReview.status !== 'pending' && (
              <div className="vm-warning-callout" aria-label="L1 outcome">
                <span className="material-symbols-outlined" aria-hidden="true">history_edu</span>
                <div>
                  <strong>L1 Decision: {previousReview.decision === 'returned' ? 'Returned' : 'Approved'}</strong> by{' '}
                  <span className="vm-mono-code">{previousReview.reviewerEmployeeKey}</span>
                  {previousReview.reviewedAt ? ` · ${new Date(previousReview.reviewedAt).toLocaleString()}` : ''}
                  {previousReview.comment && <p style={{ margin: '4px 0 0' }}>“{previousReview.comment}”</p>}
                </div>
              </div>
            )}

            <ReviewChain chain={selected.reviewChain} designation={selected.designation} />
          </section>

          {selected.sections.map((section) => (
            <section key={`${section.order}-${section.name}`} style={{ display: 'grid', gap: 12 }}>
              {selected.sections.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{section.name}</h3>
                  <span className="vm-badge vm-badge-neutral">{section.items.length} items</span>
                </div>
              )}

              {section.items.map((entry) => {
                const activeRating = correctedResponses[entry.itemKey] || entry.rating
                const adjusted = Boolean(correctedResponses[entry.itemKey] && correctedResponses[entry.itemKey] !== entry.rating)
                return (
                  <article key={entry.itemKey} className="ojt-question-card is-answered">
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="vm-mono-code">Item #{serialLabel(entry.originalSerial)}</span>
                        {entry.diloSlot && <span className="vm-badge vm-badge-neutral">{entry.diloSlot}</span>}
                      </div>
                      <StatusBadge
                        status={adjusted ? 'pending' : 'active'}
                        label={adjusted ? `Adjusted: ${activeRating} (Employee: ${entry.rating})` : `Employee Rating: ${activeRating}`}
                      />
                    </div>

                    <p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{entry.wording}</p>

                    <div className="ojt-rating-group" role="radiogroup" aria-label={`Review rating for item ${serialLabel(entry.originalSerial)}`}>
                      {['Always', 'Sometimes', 'Never'].map((option) => {
                        const isSelected = activeRating === option
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            disabled={busy}
                            className={ratingButtonClass(option, isSelected)}
                            onClick={() => setCorrectedResponses((current) => ({ ...current, [entry.itemKey]: option }))}
                          >
                            <span>{option}</span>
                            <small>{RATING_SUBTEXT[option]}</small>
                          </button>
                        )
                      })}
                    </div>

                    {entry.remarks && (
                      <div className="vm-card-muted" style={{ padding: '8px 12px', fontSize: 13 }}>
                        <strong>Employee Note:</strong> {entry.remarks}
                      </div>
                    )}

                    {(entry.reviewerRemarks || []).length > 0 && (
                      <div className="vm-card-muted" style={{ padding: '8px 12px', fontSize: 13, display: 'grid', gap: 4 }}>
                        {entry.reviewerRemarks.map((remark, index) => (
                          <div key={`${remark.reviewerEmployeeKey}-${index}`}>
                            <strong>{remark.level} Remark:</strong> {remark.comment}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="vm-field">
                      <label htmlFor={`remark-${entry.itemKey}`} style={{ fontSize: 12 }}>
                        Optional reviewer feedback for item #{serialLabel(entry.originalSerial)}
                      </label>
                      <input
                        id={`remark-${entry.itemKey}`}
                        className="vm-input"
                        maxLength={1000}
                        value={remarks[entry.itemKey] || ''}
                        onChange={(event) => setRemarks((current) => ({ ...current, [entry.itemKey]: event.target.value }))}
                        placeholder="Add coaching note or observation remark (optional)"
                        disabled={busy}
                      />
                    </div>
                  </article>
                )
              })}
            </section>
          ))}

          <section className="vm-card" style={{ display: 'grid', gap: 12 }}>
            <div className="vm-field">
              <label htmlFor="approval-comment">Overall review comment (required if returning for correction)</label>
              <div className="vm-reason-chips">
                {RETURN_REASON_CHIPS.map((chip) => (
                  <button key={chip} type="button" className="vm-reason-chip" onClick={() => setComment(chip)}>
                    + {chip}
                  </button>
                ))}
              </div>
              <textarea
                id="approval-comment"
                className="vm-textarea"
                maxLength={500}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder={isFinalApproval
                  ? 'Summarise your final decision or explain what needs correction.'
                  : 'Explain what the employee should review if returning this checklist.'}
                disabled={busy}
              />
            </div>

            <footer className="vm-sticky-footer" style={{ position: 'static', boxShadow: 'none', padding: 0, border: 0 }}>
              <span className="vm-help-text">
                Approving locks in the final review step; returning sends the checklist back to the employee.
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button type="button" className="vm-btn vm-btn-danger" disabled={busy} onClick={() => void review('returned')}>
                  <span className="material-symbols-outlined" aria-hidden="true">reply</span>
                  <span>{busy ? 'Saving…' : 'Return for Correction'}</span>
                </button>
                <button type="button" className="vm-btn-primary" disabled={busy} onClick={() => void review('approved')}>
                  <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                  <span>{busy ? 'Saving…' : 'Approve Assessment'}</span>
                </button>
              </div>
            </footer>
          </section>
        </article>
      )}
    </section>
  )
}
