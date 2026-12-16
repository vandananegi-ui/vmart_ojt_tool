import { useCallback, useEffect, useMemo, useState } from 'react'
import { conversionApi } from '../services/api'

const queueCopy = {
  'associate-observations': {
    eyebrow: 'L1 reviewer workspace · Associate Conversion OJT',
    title: 'Associate OJT Approvals',
    description: 'Associate checklists submitted to you for Store Manager / ASM (L1) review and approval.',
  },
  'final-approvals': {
    eyebrow: 'L2 reviewer workspace · Associate Conversion OJT',
    title: 'Final Approvals',
    description: 'Associate checklists approved by the L1 Floor Manager and awaiting your final decision. Review the L1 outcome before approving.',
  },
  'floor-manager-reviews': {
    eyebrow: 'L1 reviewer workspace · Floor Manager Conversion OJT',
    title: 'Floor Manager Reviews',
    description: 'Floor Manager checklists submitted to you for first-level approval.',
  },
}

const fallbackCopy = {
  eyebrow: 'Assigned reviewer queue',
  title: 'Pending Conversion OJT Reviews',
  description: 'Select an employee to open and review their submitted checklist.',
}

function levelLabel(level, designation) {
  if (level === 'L2') return 'L2 - Store Manager / ASM'
  if (designation === 'floor_manager') return 'L1 - Store Manager / ASM'
  return 'L1 - Floor Manager'
}

function designationLabel(designation) {
  return designation === 'associate' ? 'Associate' : 'Floor Manager'
}

function serialLabel(serial) {
  return serial === null || serial === undefined ? '-' : serial
}

function flattenItems(sections) {
  return sections.flatMap((section) => section.items || [])
}

function ReviewChain({ chain, designation }) {
  if (!chain?.length) return null
  return <section className="approval-chain" aria-label="Review progress">
    <h4>Review progress</h4>
    <ol>
      {chain.map((step) => <li key={`${step.level}-${step.reviewerEmployeeKey}`}>
        <strong>{levelLabel(step.level, designation)}</strong>
        <span>{step.reviewerEmployeeKey}</span>
        <small>{step.status === 'pending' ? 'Awaiting decision' : `${step.decision === 'returned' ? 'Returned' : 'Approved'}${step.reviewedAt ? ` · ${new Date(step.reviewedAt).toLocaleString()}` : ''}`}</small>
      </li>)}
    </ol>
  </section>
}

export default function ConversionApprovals({ queue }) {
  const copy = queueCopy[queue] || fallbackCopy
  const isFinalApproval = queue === 'final-approvals'
  const [items, setItems] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [comment, setComment] = useState('')
  const [remarks, setRemarks] = useState({})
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
    } catch (cause) {
      setError(cause.message || 'Pending reviews could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [queue])

  useEffect(() => {
    let cancelled = false
    // Defer the initial fetch so the effect completes before the loading
    // state is updated, avoiding a cascading render.
    const run = async () => {
      await Promise.resolve()
      if (!cancelled) await load()
    }
    void run()
    return () => { cancelled = true }
  }, [load])

  const selected = items.find((item) => item.assignmentId === selectedId)
  const selectedItems = useMemo(() => flattenItems(selected?.sections || []), [selected])
  const previousReview = selected?.reviewChain?.find((step) => step.status !== 'pending') || null

  function openChecklist(item) {
    setSelectedId(item.assignmentId)
    setComment('')
    setRemarks({})
    setMessage('')
    setError('')
  }

  function closeChecklist() {
    setSelectedId(null)
    setComment('')
    setRemarks({})
  }

  async function review(decision) {
    if (!selected) return
    if (decision === 'returned' && !comment.trim()) {
      setError('Add a correction comment before returning this checklist.')
      return
    }
    const prompt = decision === 'approved'
      ? (isFinalApproval
        ? 'Approve this checklist as the final decision? The employee will see the final result.'
        : 'Approve this checklist and send it to the next review level, if required?')
      : 'Return this checklist to the employee for correction?'
    if (!window.confirm(prompt)) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const itemRemarks = selectedItems
        .map((entry) => ({ itemKey: entry.itemKey, comment: (remarks[entry.itemKey] || '').trim() }))
        .filter((entry) => entry.comment)
      const result = await conversionApi.submitReview(selected.assignmentId, {
        decision,
        comment: comment.trim(),
        remarks: itemRemarks,
      })
      setMessage(decision === 'returned'
        ? 'Checklist returned to the employee with your comments.'
        : 'Review complete. The checklist is approved.')
      await load()
    } catch (cause) {
      setError(cause.message || 'Your review could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="conversion-approvals" aria-labelledby="conversion-approvals-title" aria-live="polite">
    <header className="conversion-approvals-heading">
      <div>
        <p className="eyebrow">{copy.eyebrow}</p>
        <h2 id="conversion-approvals-title">{copy.title}</h2>
        <p className="role-catalog-copy">{copy.description}</p>
      </div>
      <button className="retry-button" onClick={() => void load()} disabled={loading || busy}>Refresh</button>
    </header>
    {loading && <div className="role-catalog-state" role="status">Loading pending reviews...</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && message && <p className="ojt-save-success" role="status">{message}</p>}
    {!loading && !error && !selected && items.length === 0 && <div className="role-catalog-state">There are no checklists waiting for your review.</div>}
    {!loading && !error && !selected && items.length > 0 && <nav className="approval-list" aria-label="Employees awaiting checklist review">
      {items.map((item) => <button key={item.assignmentId} className="approval-list-item" onClick={() => openChecklist(item)}>
        <strong>{item.employeeKey}</strong>
        <span>{designationLabel(item.designation)} - {levelLabel(item.reviewLevel, item.designation)}</span>
        <small>{item.templateTitle} - Attempt {item.attemptNumber} - Submitted {new Date(item.submittedAt).toLocaleString()}</small>
      </button>)}
    </nav>}
    {!loading && !error && selected && <article className="approval-detail">
      <button className="retry-button" onClick={closeChecklist} disabled={busy}>Back to employee list</button>
      <header>
        <p className="eyebrow">{levelLabel(selected.reviewLevel, selected.designation)} - {selected.storeKey}</p>
        <h3>{selected.templateTitle}</h3>
        <p className="role-catalog-copy">Employee {selected.employeeKey} - Attempt {selected.attemptNumber} - Submitted {new Date(selected.submittedAt).toLocaleString()}</p>
        <p className="role-catalog-copy">Recheck each employee rating against the original checklist observations. Numeric marks are not displayed before the final decision.</p>
      </header>
      {previousReview && previousReview.status !== 'pending' && <section className="approval-previous" aria-label="L1 outcome">
        <h4>L1 outcome</h4>
        <p><strong>{previousReview.decision === 'returned' ? 'Returned' : 'Approved'}</strong> by {previousReview.reviewerEmployeeKey}{previousReview.reviewedAt ? ` · ${new Date(previousReview.reviewedAt).toLocaleString()}` : ''}</p>
        {previousReview.comment && <p>{previousReview.comment}</p>}
      </section>}
      <ReviewChain chain={selected.reviewChain} designation={selected.designation} />
      {selected.sections.map((section) => <section className="ojt-checklist-section" key={`${section.order}-${section.name}`}>
        {selected.sections.length > 1 && <h3>{section.name}</h3>}
        <div className="ojt-table-wrap"><table className="ojt-checklist-table">
          <thead><tr><th scope="col">Question</th>{['Always', 'Sometimes', 'Never'].map((option) => <th scope="col" key={option}>{option}</th>)}<th scope="col">Remarks</th></tr></thead>
          <tbody>{section.items.map((entry) => <tr key={entry.itemKey}>
            <th scope="row" className="ojt-question-cell">
              <span className="checklist-serial">{serialLabel(entry.originalSerial)}</span>
              {entry.diloSlot && <strong className="checklist-dilo-slot">{entry.diloSlot}</strong>}
              <p>{entry.wording}</p>
            </th>
            {['Always', 'Sometimes', 'Never'].map((option) => <td className="ojt-rating-cell" key={option}>
              <label aria-label={`${entry.rating === option ? 'Selected' : 'Not selected'} ${option} for item ${serialLabel(entry.originalSerial)}`}>
                <input type="radio" name={`review-${selected.assignmentId}-${entry.itemKey}`} checked={entry.rating === option} readOnly tabIndex={-1} />
              </label>
            </td>)}
            <td className="ojt-approver-remarks">
              {entry.remarks && <p>{entry.remarks}</p>}
              {(entry.reviewerRemarks || []).map((remark, index) => <small key={`${remark.reviewerEmployeeKey}-${index}`}>{remark.level} - {remark.comment}</small>)}
              <textarea aria-label={`Approver remark for item ${serialLabel(entry.originalSerial)}`} maxLength={1000} value={remarks[entry.itemKey] || ''} onChange={(event) => setRemarks((current) => ({ ...current, [entry.itemKey]: event.target.value }))} placeholder="Add observation feedback" disabled={busy} />
            </td>
          </tr>)}</tbody>
        </table></div>
      </section>)}
      <label className="approval-comment-label" htmlFor="approval-comment">Overall review comment (required when returning)</label>
      <textarea id="approval-comment" maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} placeholder={isFinalApproval ? 'Summarise your final decision or the correction required.' : 'Explain the correction required when returning the checklist.'} disabled={busy} />
      <footer className="approval-actions">
        <button className="return-button" disabled={busy} onClick={() => void review('returned')}>{busy ? 'Saving...' : 'Return for correction'}</button>
        <button className="ojt-save-button" disabled={busy} onClick={() => void review('approved')}>{busy ? 'Saving...' : isFinalApproval ? 'Approve final decision' : `Approve ${selected.reviewLevel}`}</button>
      </footer>
    </article>}
  </section>
}
