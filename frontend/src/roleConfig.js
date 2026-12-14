// Navigation metadata is presentation only; each item is shown only when the
// authenticated backend grant contains its required permission.
export const navigationItems = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', permission: 'profile.read.self' },
  { id: 'my-ojt', label: 'My Conversion OJT', icon: 'fact_check', permission: 'conversion.assignment.read.self' },
  { id: 'history', label: 'My Assessment History', icon: 'history', permission: 'conversion.assignment.read.self' },
  { id: 'observe', label: 'Associate Observation', icon: 'supervisor_account', permission: 'conversion.assignment.read.self', roles: ['floor-manager'] },
  { id: 'employees', label: 'Employees & Assign', icon: 'groups', permission: 'conversion.assignment.read.store' },
  { id: 'approvals', label: 'Pending Approvals', icon: 'fact_check', permission: 'conversion.review.store' },
  { id: 'store-results', label: 'Store OJT Results', icon: 'analytics', permission: 'conversion.review.store', roles: ['store-manager'] },
  { id: 'region-report', label: 'Store-wise Report', icon: 'store', permission: 'conversion.progress.read.region' },
  { id: 'zone-report', label: 'Zone Progress', icon: 'analytics', permission: 'conversion.progress.read.zone' },
  { id: 'checklist', label: 'Checklist Master', icon: 'checklist', permission: 'training.content.manage' },
  { id: 'reports', label: 'Reports & Exports', icon: 'download', permission: 'training.reports.read.organisation' },
  { id: 'super-admin', label: 'Super Admin', icon: 'admin_panel_settings', permission: 'platform.role_assignment.manage' },
]

export const developmentIdentities = [
  ['associate-self', 'Synthetic Associate 001', 'Associate'],
  ['associate-store-a', 'Synthetic Associate Store A', 'Associate'],
  ['associate-store-b', 'Synthetic Associate Store B', 'Associate'],
  ['floor-manager-self', 'Synthetic Floor Manager 001', 'Floor Manager'],
  ['floor-manager-store-b', 'Synthetic Floor Manager Store B', 'Floor Manager'],
  ['store-manager-north-a', 'Synthetic Store Manager North A', 'Store Manager / ASM'],
  ['store-manager-south-b', 'Synthetic Store Manager South B', 'Store Manager / ASM'],
  ['regional-manager-north', 'Synthetic Regional Manager North', 'Regional Manager'],
  ['zonal-trainer-north', 'Synthetic Zonal Trainer North', 'Zonal Trainer'],
  ['ld-admin-org', 'Synthetic L&D Admin 001', 'L&D Admin'],
].map(([identityKey, label, designation]) => ({ identityKey, label, designation }))
