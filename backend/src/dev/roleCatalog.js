export const mockRoleDefinitions = [
  { code: 'associate', label: 'Associate', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'conversion.assignment.read.self', 'conversion.assignment.submit.self'], scopeTypes: ['self'], sensitive: false, active: true, version: 1 },
  { code: 'floor-manager', label: 'Floor Manager', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'scope.read.store', 'conversion.assignment.read.self', 'conversion.assignment.submit.self', 'conversion.review.store'], scopeTypes: ['self', 'store'], sensitive: false, active: true, version: 2 },
  { code: 'store-manager', label: 'Store Manager / ASM', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'scope.read.store', 'conversion.assignment.read.store', 'conversion.review.store'], scopeTypes: ['self', 'store'], sensitive: false, active: true, version: 1 },
  { code: 'regional-manager', label: 'Regional Manager', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'scope.read.region', 'conversion.progress.read.region'], scopeTypes: ['self', 'region'], sensitive: false, active: true, version: 1 },
  { code: 'zonal-trainer', label: 'Zonal Trainer', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'scope.read.zone', 'conversion.progress.read.zone'], scopeTypes: ['self', 'zone'], sensitive: false, active: true, version: 1 },
  { code: 'ld-admin', label: 'L&D Admin', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'scope.read.organisation', 'training.content.manage', 'training.reports.read.organisation'], scopeTypes: ['self', 'organisation'], sensitive: true, active: true, version: 2 },
  { code: 'hr-ops', label: 'HR Ops (inactive)', permissions: [], scopeTypes: [], sensitive: true, active: false, version: 1 },
  { code: 'super-admin', label: 'Super Admin', permissions: ['profile.read.self', 'roles.read.self', 'scope.read.self', 'platform.role_assignment.manage', 'platform.scope.manage', 'platform.audit.read', 'platform.settings.manage', 'training.content.manage', 'training.reports.read.organisation'], scopeTypes: ['self', 'platform'], sensitive: true, active: true, version: 2 },
]

export const mockIdentityFixtures = Object.freeze({
  'associate-self': {
    employeeKey: 'TEST-ASSOCIATE-001', displayName: 'Synthetic Associate 001', designation: 'Associate',
    roleCode: 'associate', scope: { type: 'self', id: 'TEST-ASSOCIATE-001' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'associate-store-a': {
    employeeKey: 'TEST-ASSOCIATE-STORE-A', displayName: 'Synthetic Associate Store A', designation: 'Associate',
    roleCode: 'associate', scope: { type: 'self', id: 'TEST-ASSOCIATE-STORE-A' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'associate-store-b': {
    employeeKey: 'TEST-ASSOCIATE-STORE-B', displayName: 'Synthetic Associate Store B', designation: 'Associate',
    roleCode: 'associate', scope: { type: 'self', id: 'TEST-ASSOCIATE-STORE-B' }, homeStoreKey: 'TEST-STORE-SOUTH-B',
  },
  'floor-manager-self': {
    employeeKey: 'TEST-FLOOR-MANAGER-001', displayName: 'Synthetic Floor Manager 001', designation: 'Floor Manager',
    roleCode: 'floor-manager', scope: { type: 'self', id: 'TEST-FLOOR-MANAGER-001' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'floor-manager-store-b': {
    employeeKey: 'TEST-FLOOR-MANAGER-STORE-B', displayName: 'Synthetic Floor Manager Store B', designation: 'Floor Manager',
    roleCode: 'floor-manager', scope: { type: 'self', id: 'TEST-FLOOR-MANAGER-STORE-B' }, homeStoreKey: 'TEST-STORE-SOUTH-B',
  },
  'store-manager-north-a': {
    employeeKey: 'TEST-STORE-MANAGER-NORTH-A', displayName: 'Synthetic Store Manager North A', designation: 'Store Manager / ASM',
    roleCode: 'store-manager', scope: { type: 'store', id: 'TEST-STORE-NORTH-A' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'store-manager-south-b': {
    employeeKey: 'TEST-STORE-MANAGER-SOUTH-B', displayName: 'Synthetic Store Manager South B', designation: 'Store Manager / ASM',
    roleCode: 'store-manager', scope: { type: 'store', id: 'TEST-STORE-SOUTH-B' }, homeStoreKey: 'TEST-STORE-SOUTH-B',
  },
  'regional-manager-north': {
    employeeKey: 'TEST-REGIONAL-MANAGER-NORTH', displayName: 'Synthetic Regional Manager North', designation: 'Regional Manager',
    roleCode: 'regional-manager', scope: { type: 'region', id: 'TEST-REGION-NORTH' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'zonal-trainer-north': {
    employeeKey: 'TEST-ZONAL-TRAINER-NORTH', displayName: 'Synthetic Zonal Trainer North', designation: 'Zonal Trainer',
    roleCode: 'zonal-trainer', scope: { type: 'zone', id: 'TEST-ZONE-NORTH' }, homeStoreKey: 'TEST-STORE-NORTH-A',
  },
  'ld-admin-org': {
    employeeKey: 'TEST-LD-ADMIN-001', displayName: 'Synthetic L&D Admin 001', designation: 'L&D Admin',
    roleCode: 'ld-admin', scope: { type: 'organisation', id: 'TEST-ORG' }, homeStoreKey: null,
  },
})

export function getMockIdentityFixture(identityKey) {
  return Object.hasOwn(mockIdentityFixtures, identityKey) ? mockIdentityFixtures[identityKey] : null
}
