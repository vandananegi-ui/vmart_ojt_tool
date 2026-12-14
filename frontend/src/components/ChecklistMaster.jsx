import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

const designationLabels = { associate: 'Associate', floor_manager: 'Floor Manager' }

function serialLabel(serial) {
  return serial === null || serial === undefined ? '—' : serial
}

function ChecklistTemplate({ template }) {
  const sections = template.sections?.length
    ? template.sections
    : [{ name: 'Checklist', order: 1, items: template.items || [] }]
  const count = sections.reduce((total, section) => total + section.items.length, 0)

  return <article className="checklist-template-card">
    <header className="checklist-template-heading">
      <div>
        <p className="eyebrow">{designationLabels[template.designation] || template.designation} · Version {template.version}</p>
        <h3>{template.title}</h3>
        <p className="role-catalog-copy">Source worksheet: {template.sourceSheet} · {count} observations</p>
      </div>
      <span className="checklist-readonly-badge">Read only</span>
    </header>

    <div className="checklist-evaluation">
      <strong>Evaluation scale</strong>
      <div className="checklist-rating-options">
        {template.evaluationScale.map((option) => <span key={option}>{option}</span>)}
      </div>
    </div>

    {template.sourceColumns?.length > 0 && <div className="checklist-source-fields">
      <strong>Workbook columns</strong>
      <span>{template.sourceColumns.join(' · ')}</span>
      {template.designation === 'associate' && <small>Workbook response headers are shown for reference. The application scale above replaces 1–5; Yes/No response handling remains unconfirmed.</small>}
    </div>}

    {template.evaluatorFields?.length > 0 && <div className="checklist-source-fields">
      <strong>Workbook evaluator fields</strong>
      <span>{template.evaluatorFields.join(' · ')}</span>
    </div>}

    {sections.map((section) => <section className="checklist-section" key={section.name}>
      <h4>{section.name}</h4>
      <ol>
        {section.items.map((item) => <li key={item.itemKey}>
          <span className="checklist-serial">{serialLabel(item.originalSerial)}</span>
          <div>
            {item.diloSlot && <strong className="checklist-dilo-slot">{item.diloSlot}</strong>}
            <p>{item.wording}</p>
            {item.hasRemarks && <small>Remarks field in workbook</small>}
          </div>
        </li>)}
      </ol>
    </section>)}

    {!template.scoredObservationCountConfirmed && <p className="checklist-confirmation-note">Scored observation count is awaiting business confirmation; no result is calculated on this screen.</p>}
  </article>
}

export default function ChecklistMaster() {
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await conversionApi.getChecklistTemplates()
      setTemplates(Array.isArray(result.templates) ? result.templates : [])
    } catch (cause) {
      setError(cause.message || 'Conversion checklists could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  return <section className="checklist-master" aria-labelledby="checklist-master-title" aria-live="polite">
    <div className="role-catalog-heading">
      <div>
        <p className="eyebrow">Training content · Read-only preview</p>
        <h2 id="checklist-master-title">Conversion Checklists</h2>
        <p className="role-catalog-copy">Workbook-based templates for Associates and Floor Managers. No employee assessment data is shown.</p>
      </div>
    </div>

    {loading && <div className="role-catalog-state" role="status">Loading conversion checklists…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && templates.length === 0 && <div className="role-catalog-state">No published conversion checklists are available.</div>}
    {!loading && !error && templates.length > 0 && <div className="checklist-template-list">{templates.map((template) => <ChecklistTemplate key={template.code} template={template} />)}</div>}
  </section>
}
