import { useCallback, useEffect, useMemo, useState } from 'react'
import { conversionApi } from '../services/api'
import { formatOjtStatus } from '../utils/statusLabels'
import { ActionableErrorBanner, PageHeader, StatusBadge, SuccessBanner } from './UiFeedback'

function serialLabel(serial) {
  return serial === null || serial === undefined ? '—' : serial
}

const OPTION_SUBTEXT = {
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

function QuestionCard({ item, options, response, disabled, onChange }) {
  const answered = Boolean(response.rating)
  return (
    <article className={`ojt-question-card ${answered ? 'is-answered' : 'is-unanswered'}`}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="vm-mono-code">Item #{serialLabel(item.originalSerial)}</span>
          {item.diloSlot && <span className="vm-badge vm-badge-neutral">{item.diloSlot}</span>}
        </div>
        <StatusBadge
          status={answered ? 'active' : 'pending'}
          label={answered ? `Selected: ${response.rating}` : 'Needs rating'}
        />
      </div>

      <p style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>{item.wording}</p>

      <div className="ojt-rating-group" role="radiogroup" aria-label={`Rating for item ${serialLabel(item.originalSerial)}`}>
        {options.map((option) => {
          const isSelected = response.rating === option
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              className={ratingButtonClass(option, isSelected)}
              onClick={() => onChange({ ...response, rating: option })}
            >
              <span>{option}</span>
              <small>{OPTION_SUBTEXT[option] || 'Select rating'}</small>
            </button>
          )
        })}
      </div>

      {response.remarks && (
        <div className="vm-card-muted" style={{ padding: '10px 12px', fontSize: 13 }}>
          <strong>Reviewer Remark{response.remarkedByEmployeeKey ? ` (${response.remarkedByEmployeeKey})` : ''}:</strong>{' '}
          {response.remarks}
        </div>
      )}
    </article>
  )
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

  const sections = useMemo(() => (checklist?.template.sections?.length
    ? checklist.template.sections
    : checklist?.template.items?.length
      ? [{ name: 'Checklist Observations', items: checklist.template.items }]
      : []), [checklist])
  const questionCount = useMemo(() => sections.reduce((count, section) => count + section.items.length, 0), [sections])
  const ratedCount = useMemo(() => Object.values(responses).filter((response) => response.rating).length, [responses])
  const items = useMemo(() => sections.flatMap((section) => section.items), [sections])
  const incompleteItems = items.filter((item) => !responses[item.itemKey]?.rating)
  const submitted = checklist?.assignment.status === 'submitted'
  const disabled = submitted || checklist?.assignment.status === 'completed'

  function updateResponse(itemKey, response) {
    setResponses((current) => ({
      ...current,
      [itemKey]: {
        itemKey,
        rating: response.rating ?? null,
        remarks: response.remarks ?? '',
        remarkedByEmployeeKey: response.remarkedByEmployeeKey ?? null,
      },
    }))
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
      setSaveMessage('Progress saved! You can safely close this page and finish later.')
    } catch (cause) {
      setError(cause.message || 'Your draft could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function submitChecklist() {
    if (incompleteItems.length) {
      setSubmitError(`Please answer all observations before submitting. ${incompleteItems.length} item${incompleteItems.length === 1 ? '' : 's'} still need a rating.`)
      return
    }
    if (!window.confirm('Submit your Conversion OJT checklist for review? After submitting, you cannot edit answers unless a reviewer returns it.')) return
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
      setSubmitMessage('Checklist submitted! Your reviewer will verify it next.')
    } catch (cause) {
      setSubmitError(cause.message || 'Your checklist could not be submitted. Your saved draft is safe.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="my-conversion-ojt-title" aria-live="polite">
      {loading && <div className="vm-card" role="status">Loading your Conversion OJT checklist…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading your checklist" onRetry={() => void loadChecklist()} />
      )}
      {!loading && !error && notAssigned && (
        <div className="vm-card" style={{ display: 'grid', gap: 8 }}>
          <h2 id="my-conversion-ojt-title" style={{ margin: 0 }}>No Conversion OJT Assigned Yet</h2>
          <p className="vm-help-text" style={{ margin: 0, fontSize: 15 }}>
            When your Super Admin assigns your Conversion OJT checklist, it will appear right here with your 7-day due date.
          </p>
        </div>
      )}

      {!loading && !error && checklist && (
        <>
          <PageHeader
            eyebrow={`${checklist.template.designation === 'associate' ? 'Associate' : 'Floor Manager'} · ${checklist.assignment.assignmentType === 'refresher' ? 'Refresher Cycle' : 'Initial Cycle'}`}
            titleId="my-conversion-ojt-title"
            title={checklist.template.title}
            subtitle={`Assigned ${checklist.assignment.assignedAt ? new Date(checklist.assignment.assignedAt).toLocaleDateString() : '—'} · Due ${checklist.assignment.dueAt ? new Date(checklist.assignment.dueAt).toLocaleDateString() : '—'}`}
            actions={
              <StatusBadge
                status={checklist.assignment.status}
                label={`${ratedCount} of ${questionCount} answered · ${formatOjtStatus(checklist.assignment.status)}`}
              />
            }
          />

          {checklist.assignment.status === 'returned' && (
            <div className="vm-warning-callout" role="status">
              <span className="material-symbols-outlined" aria-hidden="true">reply</span>
              <div>
                <strong>Returned for Correction:</strong> Read the reviewer feedback below, update any ratings needed, and submit again.
                {(checklist.assignment.reviewHistory || [])
                  .filter((entry) => entry.decision === 'returned')
                  .slice(-1)
                  .map((entry) => (
                    <p key={`${entry.reviewerEmployeeKey}-${entry.occurredAt}`} style={{ margin: '6px 0 0' }}>
                      “{entry.comment}”
                    </p>
                  ))}
              </div>
            </div>
          )}

          {submitted && (
            <div className="vm-info-callout">
              <span className="material-symbols-outlined" aria-hidden="true">hourglass_top</span>
              <span>
                <strong>Submitted &amp; waiting for {checklist.assignment.reviewLevel || 'reviewer'} approval.</strong>{' '}
                Your answers are locked while your Store Manager / reviewer checks them.
              </span>
            </div>
          )}

          {checklist.assignment.status === 'completed' && (
            <div className="vm-success-card">
              <span className="material-symbols-outlined" aria-hidden="true">verified</span>
              <span>
                Review workflow complete! Final result: <strong>{formatOjtStatus(checklist.assignment.result || 'Approved')}</strong>
                {checklist.assignment.assessmentResult && (
                  <> · Score: <strong>{checklist.assignment.assessmentResult.percentage}%</strong> ({checklist.assignment.assessmentResult.totalMarks}/{checklist.assignment.assessmentResult.maxMarks})</>
                )}
              </span>
            </div>
          )}

          {sections.map((section) => (
            <section key={section.name} style={{ display: 'grid', gap: 12 }}>
              {sections.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 6 }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{section.name}</h3>
                  <span className="vm-badge vm-badge-neutral">{section.items.length} items</span>
                </div>
              )}
              <div style={{ display: 'grid', gap: 12 }}>
                {section.items.map((item) => (
                  <QuestionCard
                    key={item.itemKey}
                    item={item}
                    options={checklist.template.ratingOptions}
                    response={responses[item.itemKey] || { rating: null, remarks: '', remarkedByEmployeeKey: null }}
                    disabled={disabled}
                    onChange={(response) => updateResponse(item.itemKey, response)}
                  />
                ))}
              </div>
            </section>
          ))}

          <SuccessBanner message={saveMessage} onDismiss={() => setSaveMessage('')} />
          <SuccessBanner message={submitMessage} onDismiss={() => setSubmitMessage('')} />
          <ActionableErrorBanner error={submitError} context="submitting your checklist" onDismiss={() => setSubmitError('')} />

          {!disabled && (
            <footer className="vm-sticky-footer">
              <div>
                <strong>{ratedCount} of {questionCount} observations answered</strong>
                <div className="vm-help-text">
                  {incompleteItems.length > 0
                    ? `${incompleteItems.length} item${incompleteItems.length === 1 ? '' : 's'} remaining before you can submit`
                    : 'All observations answered — ready to submit for review!'}
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="vm-btn"
                  disabled={saving || submitting}
                  onClick={() => void saveDraft()}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">save</span>
                  <span>{saving ? 'Saving draft…' : 'Save Draft'}</span>
                </button>
                <button
                  type="button"
                  className="vm-btn-primary"
                  disabled={saving || submitting || incompleteItems.length > 0}
                  onClick={() => void submitChecklist()}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">send</span>
                  <span>{submitting ? 'Submitting…' : 'Submit for Review'}</span>
                </button>
              </div>
            </footer>
          )}
        </>
      )}
    </section>
  )
}
