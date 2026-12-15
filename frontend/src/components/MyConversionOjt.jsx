import { useCallback, useEffect, useMemo, useState } from 'react'
import { conversionApi } from '../services/api'

function serialLabel(serial) {
  return serial === null || serial === undefined ? '—' : serial
}

function QuestionRow({ item, options, response, disabled, onChange }) {
  return <tr>
    <th scope="row" className="ojt-question-cell">
      <span className="checklist-serial">{serialLabel(item.originalSerial)}</span>
      {item.diloSlot && <strong className="checklist-dilo-slot">{item.diloSlot}</strong>}
      <p>{item.wording}</p>
    </th>
    {options.map((option) => <td className="ojt-rating-cell" key={option}>
      <label aria-label={`${option} for checklist item ${serialLabel(item.originalSerial)}`}>
        <input
          type="radio"
          name={`rating-${item.itemKey}`}
          value={option}
          checked={response.rating === option}
          disabled={disabled}
          onChange={() => onChange({ ...response, rating: option })}
        />
      </label>
    </td>)}
    <td className="ojt-approver-remarks">
      {response.remarks
        ? <div><span>{response.remarks}</span>{response.remarkedByEmployeeKey && <small>By {response.remarkedByEmployeeKey}</small>}</div>
        : <span className="ojt-remarks-pending">Awaiting L1 / approver</span>}
    </td>
  </tr>
}

export default function MyConversionOjt() {
  const [checklist, setChecklist] = useState(null)
  const [responses, setResponses] = useState({})
  const [loading, setLoading] = useState(true)
  const [notAssigned, setNotAssigned] = useState(false)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [submitMessage, setSubmitMessage] = useState('')
  const [submitError, setSubmitError] = useState('')

  const loadChecklist = useCallback(async () => {
    setLoading(true)
    setError('')
    setSaveMessage('')
    setSubmitMessage('')
    setSubmitError('')
    setNotAssigned(false)
    try {
      const result = await conversionApi.getMyChecklist()
      setChecklist(result)
      setResponses(Object.fromEntries((result.assignment.responses || []).map((response) => [response.itemKey, response])))
    } catch (cause) {
      if (cause.status === 404) {
        setNotAssigned(true)
      } else {
        setError(cause.message || 'Your Conversion OJT checklist could not be loaded.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const task = window.setTimeout(() => { void loadChecklist() }, 0)
    return () => window.clearTimeout(task)
  }, [loadChecklist])

  const sections = useMemo(() => checklist?.template.sections?.length
    ? checklist.template.sections
    : checklist?.template.items?.length ? [{ name: 'Checklist', items: checklist.template.items }] : [], [checklist])
  const questionCount = useMemo(() => sections.reduce((count, section) => count + section.items.length, 0), [sections])
  const ratedCount = useMemo(() => Object.values(responses).filter((response) => response.rating).length, [responses])
  const items = useMemo(() => sections.flatMap((section) => section.items), [sections])
  const incompleteItems = items.filter((item) => !responses[item.itemKey]?.rating)
  const submitted = checklist?.assignment.status === 'submitted'
  const disabled = submitted || checklist?.assignment.status === 'completed'

  function updateResponse(itemKey, response) {
    setResponses((current) => ({ ...current, [itemKey]: { itemKey, rating: response.rating ?? null, remarks: response.remarks ?? '' } }))
    setSaveMessage('')
    setSubmitMessage('')
    setSubmitError('')
  }

  async function saveDraft() {
    setSaving(true)
    setError('')
    setSaveMessage('')
    try {
      const allResponses = sections.flatMap((section) => section.items).map((item) => ({
        itemKey: item.itemKey,
        rating: responses[item.itemKey]?.rating ?? null,
      }))
      const result = await conversionApi.saveMyChecklistDraft(allResponses)
      setChecklist((current) => ({ ...current, assignment: { ...current.assignment, status: result.status } }))
      setSaveMessage('Draft saved. You can return to this checklist later.')
    } catch (cause) {
      setError(cause.message || 'Your draft could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function submitChecklist() {
    if (incompleteItems.length) {
      setSubmitError(`Complete all observations before submitting. ${incompleteItems.length} observation${incompleteItems.length === 1 ? '' : 's'} still need a rating.`)
      return
    }
    if (!window.confirm('Submit this Conversion OJT checklist for review? You will not be able to edit it after submission.')) return
    setSubmitting(true)
    setSubmitError('')
    setSubmitMessage('')
    try {
      const submittedResponses = items.map((item) => ({ itemKey: item.itemKey, rating: responses[item.itemKey].rating }))
      const result = await conversionApi.submitMyChecklist(submittedResponses)
      setChecklist((current) => ({
        ...current,
        assignment: {
          ...current.assignment,
          status: result.status,
          reviewLevel: result.reviewLevel,
          responses: submittedResponses.map((entry) => ({
            ...entry,
            remarks: current.assignment.responses.find((previous) => previous.itemKey === entry.itemKey)?.remarks ?? '',
          })),
        },
      }))
      setSubmitMessage('Checklist submitted and awaiting review.')
    } catch (cause) {
      setSubmitError(cause.message || 'Your checklist could not be submitted. Your saved draft is unchanged.')
    } finally {
      setSubmitting(false)
    }
  }

  return <section className="my-conversion-ojt" aria-labelledby="my-conversion-ojt-title" aria-live="polite">
    {loading && <div className="role-catalog-state" role="status">Loading your checklist…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void loadChecklist()}>Retry</button></div>}
    {!loading && !error && notAssigned && <div className="role-catalog-state">No Conversion OJT has been assigned to you yet. Your checklist will appear here once it is created.</div>}
    {!loading && !error && checklist && <>
      <header className="my-ojt-heading">
        <div>
          <p className="eyebrow">{checklist.template.designation === 'associate' ? 'Associate' : 'Floor Manager'} · {checklist.assignment.assignmentType === 'refresher' ? 'Refresher cycle' : 'Initial cycle'}</p>
          <h2 id="my-conversion-ojt-title">{checklist.template.title}</h2>
          <p className="role-catalog-copy">Select one rating for each observation. Remarks are entered by your L1 or approver and are read-only here. Save your draft to resume later.</p>
          <p className="role-catalog-copy">Assigned: {checklist.assignment.assignedAt ? new Date(checklist.assignment.assignedAt).toLocaleDateString() : 'Not available'} · Due: {checklist.assignment.dueAt ? new Date(checklist.assignment.dueAt).toLocaleDateString() : 'Not available'}</p>
        </div>
        <span className="ojt-progress">Ratings selected: {ratedCount} of {questionCount}</span>
      </header>

      {sections.map((section) => <section className="ojt-checklist-section" key={section.name}>
        {sections.length > 1 && <h3>{section.name}</h3>}
        <div className="ojt-table-wrap"><table className="ojt-checklist-table">
          <thead><tr><th scope="col">Question</th>{checklist.template.ratingOptions.map((option) => <th scope="col" key={option}>{option}</th>)}<th scope="col">Remarks</th></tr></thead>
          <tbody>{section.items.map((item) => <QuestionRow
            key={item.itemKey}
            item={item}
            options={checklist.template.ratingOptions}
            response={responses[item.itemKey] || { rating: null, remarks: '', remarkedByEmployeeKey: null }}
            disabled={disabled}
            onChange={(response) => updateResponse(item.itemKey, response)}
          />)}</tbody>
        </table></div>
      </section>)}

      <footer className="ojt-save-footer">
        <div>
          {saveMessage && <p className="ojt-save-success" role="status">{saveMessage}</p>}
          {submitMessage && <p className="ojt-save-success" role="status">{submitMessage}</p>}
          {submitError && <p className="auth-error" role="alert">{submitError}</p>}
          {submitted && <p className="role-catalog-copy">Submitted and awaiting {checklist.assignment.reviewLevel || 'review'}. This checklist is no longer editable.</p>}
          {checklist.assignment.status === 'completed' && <p className="role-catalog-copy">Review workflow complete. Final result: <strong>{checklist.assignment.result || 'Pending scoring'}</strong>{checklist.assignment.assessmentResult && ` · ${checklist.assignment.assessmentResult.percentage}% (${checklist.assignment.assessmentResult.totalMarks}/${checklist.assignment.assessmentResult.maxMarks})`}.</p>}
          {checklist.assignment.status === 'returned' && <div className="auth-error" role="status">
            <strong>Returned for correction.</strong>
            {(checklist.assignment.reviewHistory || []).filter((entry) => entry.decision === 'returned').slice(-1).map((entry) => <p key={`${entry.reviewerEmployeeKey}-${entry.occurredAt}`}>{entry.comment}</p>)}
            Update the checklist and submit a new attempt.
          </div>}
          {disabled && !submitted && <p className="role-catalog-copy">This checklist is no longer editable.</p>}
          {!disabled && incompleteItems.length > 0 && <div className="role-catalog-copy">
            <p>{incompleteItems.length} observation{incompleteItems.length === 1 ? '' : 's'} need a rating before submission:</p>
            <ul className="ojt-incomplete-list">{incompleteItems.map((item) => <li key={item.itemKey}>#{serialLabel(item.originalSerial)} — {item.wording}</li>)}</ul>
          </div>}
        </div>
        {!disabled && <div className="ojt-action-buttons">
          <button className="ojt-save-button" disabled={saving || submitting} onClick={() => void saveDraft()}>{saving ? 'Saving…' : 'Save draft'}</button>
          <button className="ojt-save-button" disabled={saving || submitting || incompleteItems.length > 0} onClick={() => void submitChecklist()}>{submitting ? 'Submitting…' : 'Submit checklist'}</button>
        </div>}
      </footer>
    </>}
  </section>
}
