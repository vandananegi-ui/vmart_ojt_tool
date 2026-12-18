import { useCallback, useEffect, useState } from 'react'
import { adminApi, conversionApi } from '../services/api'
import { getAuditEventLabel } from '../utils/plainLanguage'
import { ActionableErrorBanner, PageHeader, StatusBadge, StepProgressRail, SuccessBanner } from './UiFeedback'

function parseCsvLines(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length < 2) {
    throw new Error('CSV file must include a header row and at least one observation row.')
  }
  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase())
  const wordingIdx = headers.findIndex((h) => ['wording', 'question', 'observation', 'text'].includes(h))
  if (wordingIdx === -1) {
    throw new Error('CSV header must include a "wording" (or "question" / "observation") column.')
  }
  const slotIdx = headers.findIndex((h) => ['diloslot', 'slot', 'section'].includes(h))
  return lines.slice(1).map((line, index) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''))
    const wording = cols[wordingIdx] || ''
    if (!wording) {
      throw new Error(`Row ${index + 2} is missing observation wording.`)
    }
    return {
      itemKey: `obs-${index + 1}`,
      order: index + 1,
      diloSlot: slotIdx >= 0 && cols[slotIdx] ? cols[slotIdx] : null,
      wording,
      hasRemarks: true,
    }
  })
}

function normalizeTemplate(raw) {
  const sectionItems = (raw.sections || []).flatMap((section) => section.items || [])
  const items = (raw.items && raw.items.length > 0) ? raw.items : sectionItems
  return {
    ...raw,
    id: raw.id || raw._id || raw.code,
    status: raw.status || 'published',
    items,
    scoredObservationCount: raw.scoredObservationCount ?? items.length,
    passThresholdPercentage: raw.passThresholdPercentage ?? 80,
  }
}

function downloadSampleCsv() {
  const sample = [
    'section,wording',
    'Before Shift,"Checks store opening readiness and floor cleanliness"',
    'During Shift,"Greets every walk-in customer warmly within 30 seconds"',
    'Post Shift,"Completes daily closing stock & handover checklist"',
  ].join('\n')
  const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'vmart-ojt-template-sample.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export default function ChecklistMaster() {
  const [templates, setTemplates] = useState([])
  const [draftCache, setDraftCache] = useState([])
  const [auditEvents, setAuditEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [previewTemplate, setPreviewTemplate] = useState(null)
  const [editingId, setEditingId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
    title: 'Conversion OJT',
    designation: 'associate',
    passThresholdPercentage: 80,
    observationsText: '',
  })
  const [uploadPreview, setUploadPreview] = useState(null)
  const [uploadError, setUploadError] = useState('')

  const loadTemplates = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [adminChecklists, publishedChecklists, auditData] = await Promise.all([
        adminApi.getOjtChecklists().catch(() => null),
        conversionApi.getChecklistTemplates().catch(() => null),
        adminApi.getOjtTemplateAudit().catch(() => ({ items: [] })),
      ])

      const sourceList = adminChecklists?.templates ?? publishedChecklists?.templates
      if (!sourceList) {
        throw new Error('Unable to load assessment templates from the server.')
      }

      const normalizedServer = sourceList.map(normalizeTemplate)
      const serverById = new Map(normalizedServer.map((t) => [t.id || t.code, t]))
      const merged = [
        ...draftCache.filter((d) => !serverById.has(d.id) && !serverById.has(d.code)),
        ...normalizedServer,
      ]
      setTemplates(merged)
      setAuditEvents(auditData?.items ?? [])
    } catch (err) {
      setError(err.message || 'Unable to load assessment templates.')
    } finally {
      setLoading(false)
    }
  }, [draftCache])

  useEffect(() => {
    const task = window.setTimeout(() => { void loadTemplates() }, 0)
    return () => window.clearTimeout(task)
  }, [loadTemplates])

  function openCreate() {
    setEditingId('')
    setForm({ title: 'Conversion OJT', designation: 'associate', passThresholdPercentage: 80, observationsText: '' })
    setUploadPreview(null)
    setUploadError('')
    setShowForm(true)
  }

  function openEdit(template) {
    setEditingId(template.id || template._id)
    setForm({
      title: template.title || 'Conversion OJT',
      designation: template.designation,
      passThresholdPercentage: template.passThresholdPercentage ?? 80,
      observationsText: (template.items || []).map((item) => item.wording).join('\n'),
    })
    setUploadPreview(null)
    setUploadError('')
    setShowForm(true)
  }

  async function handleFileUpload(event) {
    const file = event.target.files?.[0]
    setUploadError('')
    setUploadPreview(null)
    if (!file) return
    try {
      const text = await file.text()
      let items
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = JSON.parse(text)
        const rawItems = Array.isArray(parsed) ? parsed : parsed.items
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
          throw new Error('JSON must contain a non-empty "items" list.')
        }
        items = rawItems.map((item, idx) => ({
          itemKey: item.itemKey || `obs-${idx + 1}`,
          order: idx + 1,
          diloSlot: item.diloSlot || null,
          wording: String(item.wording || item.question || '').trim(),
          hasRemarks: item.hasRemarks !== false,
        }))
        if (items.some((i) => !i.wording)) {
          throw new Error('Every JSON item must include non-empty wording.')
        }
      } else if (file.name.toLowerCase().endsWith('.csv')) {
        items = parseCsvLines(text)
      } else {
        throw new Error('Unsupported file format. Upload a .csv or .json file.')
      }
      setUploadPreview({ fileName: file.name, items })
      setForm((current) => ({ ...current, observationsText: items.map((i) => i.wording).join('\n') }))
    } catch (err) {
      setUploadError(err.message || 'Unable to read uploaded file.')
    }
  }

  async function saveDraft(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const lines = form.observationsText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      const items = lines.map((wording, idx) => ({ itemKey: `obs-${idx + 1}`, wording, hasRemarks: true }))
      if (editingId) {
        const res = await adminApi.updateOjtTemplate(editingId, {
          title: form.title.trim(),
          passThresholdPercentage: Number(form.passThresholdPercentage),
          items,
        })
        const updated = normalizeTemplate(res.template)
        setDraftCache((prev) => [updated, ...prev.filter((d) => d.id !== updated.id)])
        setFeedback('Draft checklist updated. Preview it below or click Publish when ready for store use.')
      } else {
        const res = await adminApi.createOjtTemplate({
          title: form.title.trim(),
          designation: form.designation,
          passThresholdPercentage: Number(form.passThresholdPercentage),
          items,
        })
        const created = normalizeTemplate(res.template)
        setDraftCache((prev) => [created, ...prev.filter((d) => d.id !== created.id)])
        setFeedback('Draft checklist saved. Preview it below and click Publish to make it live.')
      }
      setShowForm(false)
      await loadTemplates()
    } catch (err) {
      setError(err.message || 'Unable to save template.')
    } finally {
      setBusy(false)
    }
  }

  async function publishTemplate(id) {
    if (!window.confirm('Publish this checklist template? Future OJT assignments will use this version.')) return
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const res = await adminApi.publishOjtTemplate(id)
      const published = normalizeTemplate(res.template)
      setDraftCache((prev) => prev.filter((d) => d.id !== published.id))
      setFeedback('Template published! Future OJT assignments for this role can use this version.')
      await loadTemplates()
    } catch (err) {
      setError(err.message || 'Unable to publish template.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleStatus(template) {
    const nextStatus = template.status === 'retired' ? 'published' : 'retired'
    const actionWord = nextStatus === 'published' ? 'Reactivate' : 'Deactivate'
    if (!window.confirm(`${actionWord} "${template.title}" (v${template.version})? Existing active assignments are never changed.`)) return
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      const res = await adminApi.setOjtTemplateStatus(template.id || template._id, nextStatus)
      const updated = normalizeTemplate(res.template)
      setDraftCache((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
      setFeedback(`Template ${nextStatus === 'published' ? 'reactivated' : 'deactivated'}.`)
      await loadTemplates()
    } catch (err) {
      setError(err.message || 'Unable to update template status.')
    } finally {
      setBusy(false)
    }
  }

  function moveObservationLine(index, direction) {
    const lines = form.observationsText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const target = index + direction
    if (target < 0 || target >= lines.length) return
    const next = [...lines]
    ;[next[index], next[target]] = [next[target], next[index]]
    setForm((current) => ({ ...current, observationsText: next.join('\n') }))
  }

  const parsedLines = form.observationsText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const builderStep = !form.title.trim() ? 1 : parsedLines.length === 0 ? 2 : 3

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="assessment-templates-title">
      <PageHeader
        eyebrow="L&D Content Governance"
        titleId="assessment-templates-title"
        title="Assessment Templates"
        subtitle="Build, upload (CSV or JSON), preview, and publish Conversion OJT checklists safely without affecting ongoing employee attempts."
        actions={
          <>
            <button className="vm-btn-primary" type="button" onClick={openCreate}>
              <span className="material-symbols-outlined" aria-hidden="true">add_circle</span>
              <span>Create New Template</span>
            </button>
            <button className="vm-btn" type="button" onClick={() => void loadTemplates()} disabled={loading}>
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
          </>
        }
      />

      <div className="vm-info-callout">
        <span className="material-symbols-outlined" aria-hidden="true">verified</span>
        <div>
          <strong>Scoring standard locked for consistency:</strong> Every observation uses V-Mart’s 3-point scale (<strong>Always = 2</strong>, <strong>Sometimes = 1</strong>, <strong>Never = 0</strong>) with a default <strong>80% Pass threshold</strong>. Already-assigned OJT checklists keep their original snapshot.
        </div>
      </div>

      <ActionableErrorBanner error={error} context="managing assessment templates" onRetry={() => void loadTemplates()} onDismiss={() => setError('')} />
      <SuccessBanner message={feedback} onDismiss={() => setFeedback('')} />

      {showForm && (
        <form className="vm-card" onSubmit={saveDraft} style={{ display: 'grid', gap: 18 }}>
          <div className="vm-card-head" style={{ marginBottom: 0 }}>
            <div>
              <p className="vm-eyebrow" style={{ marginBottom: 2 }}>Interactive Template Builder</p>
              <h3>{editingId ? 'Edit Draft Template' : 'Create Assessment Template (Saved as Draft First)'}</h3>
              <p>Follow the 3 steps below. Drafts can be edited and previewed before publishing.</p>
            </div>
            <button className="vm-btn vm-btn-ghost" type="button" onClick={() => setShowForm(false)}>Close</button>
          </div>

          <StepProgressRail
            currentStep={builderStep}
            steps={[
              { title: '1. Name & Pass Rule', subtitle: 'Role and 80% target' },
              { title: '2. Upload or Type Items', subtitle: 'CSV/JSON or one per line' },
              { title: '3. Reorder & Save Draft', subtitle: 'Preview before publishing' },
            ]}
          />

          <div className="vm-form-grid">
            <div className="vm-field">
              <label htmlFor="tpl-title">Checklist Title</label>
              <input
                id="tpl-title"
                className="vm-input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
              />
            </div>
            <div className="vm-field">
              <label htmlFor="tpl-designation">Target Role</label>
              <select
                id="tpl-designation"
                className="vm-select"
                value={form.designation}
                disabled={Boolean(editingId)}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
              >
                <option value="associate">Associate (Conversion Champ)</option>
                <option value="floor_manager">Floor Manager (FM Conversion Coach)</option>
              </select>
            </div>
            <div className="vm-field">
              <label htmlFor="tpl-pass">Pass Percentage Required (%)</label>
              <input
                id="tpl-pass"
                className="vm-input"
                type="number"
                min={1}
                max={100}
                value={form.passThresholdPercentage}
                onChange={(e) => setForm({ ...form, passThresholdPercentage: e.target.value })}
                required
              />
              <small>Standard V-Mart pass mark is 80%.</small>
            </div>
          </div>

          <div className="vm-card-muted" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <strong>Optional: Upload observations from CSV or JSON</strong>
                <div className="vm-help-text">Your CSV needs a header column named <code>wording</code> (or <code>question</code>).</div>
              </div>
              <button type="button" className="vm-btn" onClick={downloadSampleCsv}>
                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                <span>Download Sample CSV</span>
              </button>
            </div>
            <input type="file" accept=".csv,.json" onChange={handleFileUpload} />
            <ActionableErrorBanner error={uploadError} context="reading uploaded template file" onDismiss={() => setUploadError('')} />
            {uploadPreview && (
              <SuccessBanner message={`Loaded ${uploadPreview.items.length} observation(s) from ${uploadPreview.fileName}. Review the order below before saving.`} />
            )}
          </div>

          <div className="vm-field">
            <label htmlFor="tpl-observations">Observations (write one checklist question per line)</label>
            <textarea
              id="tpl-observations"
              className="vm-textarea"
              rows={7}
              placeholder="Greets customers warmly within 30 seconds&#10;Follows DILO opening store readiness checks"
              value={form.observationsText}
              onChange={(e) => setForm({ ...form, observationsText: e.target.value })}
              required
            />
          </div>

          {parsedLines.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: 14 }}>Live Order Preview ({parsedLines.length} observations)</strong>
              <div className="vm-table-wrap">
                <table className="vm-table">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>#</th>
                      <th>Observation Wording</th>
                      <th style={{ width: 170 }}>Move Order</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedLines.map((line, idx, arr) => (
                      <tr key={`${idx}-${line.slice(0, 12)}`}>
                        <td><strong>{idx + 1}</strong></td>
                        <td>{line}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="vm-btn" disabled={idx === 0} onClick={() => moveObservationLine(idx, -1)}>Up</button>
                            <button type="button" className="vm-btn" disabled={idx === arr.length - 1} onClick={() => moveObservationLine(idx, 1)}>Down</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button className="vm-btn-primary" type="submit" disabled={busy || parsedLines.length === 0}>
              {busy ? 'Saving draft…' : 'Save as Draft'}
            </button>
            <button className="vm-btn" type="button" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="vm-card" style={{ display: 'grid', gap: 14 }}>
        <div className="vm-card-head" style={{ marginBottom: 0 }}>
          <div>
            <h3>Saved Assessment Templates</h3>
            <p>Preview exact observation wording, edit drafts, publish approved versions, or deactivate retired templates.</p>
          </div>
        </div>

        {loading ? (
          <div role="status">Loading assessment templates…</div>
        ) : templates.length === 0 ? (
          <div className="vm-card-muted">No assessment templates found yet. Click <strong>Create New Template</strong> above to add one.</div>
        ) : (
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Target Role</th>
                  <th>Version</th>
                  <th>Questions</th>
                  <th>Pass Mark</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id || t.code}>
                    <td>
                      <strong>{t.title}</strong>
                      <div><span className="vm-mono-code">{t.code}</span></div>
                    </td>
                    <td>{t.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'}</td>
                    <td>v{t.version}</td>
                    <td>{t.scoredObservationCount ?? 0} items</td>
                    <td>{t.passThresholdPercentage ?? 80}%</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        <button type="button" className="vm-btn" onClick={() => setPreviewTemplate(t)}>Preview</button>
                        {t.status === 'draft' && (t._id || t.id) && !String(t.id).startsWith('conversion-') && (
                          <>
                            <button type="button" className="vm-btn" onClick={() => openEdit(t)}>Edit Draft</button>
                            <button type="button" className="vm-btn-primary" onClick={() => publishTemplate(t.id || t._id)} disabled={busy}>Publish</button>
                          </>
                        )}
                        {t.status !== 'draft' && t._id && (
                          <button type="button" className="vm-btn" onClick={() => toggleStatus(t)} disabled={busy}>
                            {t.status === 'retired' ? 'Reactivate' : 'Deactivate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {previewTemplate && (
        <section className="vm-card" aria-label="Template preview" style={{ display: 'grid', gap: 14, borderColor: 'var(--primary-border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <p className="vm-eyebrow" style={{ marginBottom: 2 }}>Checklist Preview</p>
              <h3 style={{ margin: 0 }}>{previewTemplate.title} (v{previewTemplate.version})</h3>
              <p className="vm-help-text" style={{ margin: '4px 0 0' }}>
                Target: {previewTemplate.designation === 'floor_manager' ? 'Floor Manager' : 'Associate'} ·{' '}
                {previewTemplate.scoredObservationCount} observations · Pass threshold: {previewTemplate.passThresholdPercentage}%
              </p>
            </div>
            <button type="button" className="vm-btn" onClick={() => setPreviewTemplate(null)}>Close Preview</button>
          </div>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>
            {(previewTemplate.items || []).map((item, index) => (
              <li key={item.itemKey || index} style={{ fontSize: 14 }}>
                {item.diloSlot && <span className="vm-badge vm-badge-neutral" style={{ marginRight: 8 }}>{item.diloSlot}</span>}
                <span>{item.wording}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {auditEvents.length > 0 && (
        <section className="vm-card" aria-label="Template audit history" style={{ display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0 }}>Recent Template Changes</h3>
          <div className="vm-table-wrap">
            <table className="vm-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Changed By</th>
                  <th>Template</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td><strong>{getAuditEventLabel(ev.eventType)}</strong></td>
                    <td><span className="vm-mono-code">{ev.actorEmployeeKey}</span></td>
                    <td>{ev.metadata?.code || ev.metadata?.templateId || '—'}</td>
                    <td className="vm-help-text">{ev.occurredAt ? new Date(ev.occurredAt).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  )
}
