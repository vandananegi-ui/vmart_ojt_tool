import ConversionKpiPanel from './ConversionKpiPanel'
import { PageHeader } from './UiFeedback'

const ROLE_COPY = {
  'regional-manager': {
    eyebrow: 'Regional Manager Workspace',
    title: 'Regional Conversion OJT Dashboard',
    subtitle: 'Monitor store completion, 80%+ pass rates, and overdue OJT cycles across your assigned region.',
    analyticsTitle: 'Regional Conversion OJT Analytics',
    reportTarget: 'scoped-results',
    reportLabel: 'Region Reports & CSV',
  },
  'zonal-trainer': {
    eyebrow: 'Zonal Trainer Workspace',
    title: 'Zonal Conversion OJT Dashboard',
    subtitle: 'Track Conversion OJT completion and store readiness across regions and stores in your assigned zone.',
    analyticsTitle: 'Zonal Conversion OJT Analytics',
    reportTarget: 'zone-results',
    reportLabel: 'Zone Reports & CSV',
  },
  'ld-admin': {
    eyebrow: 'L&D Administration Workspace',
    title: 'Organisation L&D Command Dashboard',
    subtitle: 'Manage Conversion OJT checklists, track Pan-India pass performance, and export company-wide outcomes.',
    analyticsTitle: 'Pan-India Conversion OJT Analytics',
    reportTarget: 'reports',
    reportLabel: 'Organisation Reports & CSV',
  },
}

export default function ScopedDashboard({ roleCode, scopeLabel, onNavigate }) {
  const copy = ROLE_COPY[roleCode] || ROLE_COPY['regional-manager']

  return (
    <section style={{ display: 'grid', gap: 20 }} aria-labelledby="scoped-dashboard-title" aria-live="polite">
      <PageHeader
        eyebrow={copy.eyebrow}
        titleId="scoped-dashboard-title"
        title={copy.title}
        subtitle={scopeLabel ? `${copy.subtitle} Assigned scope: ${scopeLabel}.` : copy.subtitle}
        actions={
          <>
            {roleCode === 'ld-admin' && onNavigate && (
              <button className="vm-btn-primary" type="button" onClick={() => onNavigate('checklist')}>
                <span className="material-symbols-outlined" aria-hidden="true">checklist</span>
                <span>Assessment Templates</span>
              </button>
            )}
            {onNavigate && (
              <button
                className={roleCode === 'ld-admin' ? 'vm-btn' : 'vm-btn-primary'}
                type="button"
                onClick={() => onNavigate(copy.reportTarget)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">analytics</span>
                <span>{copy.reportLabel}</span>
              </button>
            )}
          </>
        }
      />

      <ConversionKpiPanel title={copy.analyticsTitle} />
    </section>
  )
}
