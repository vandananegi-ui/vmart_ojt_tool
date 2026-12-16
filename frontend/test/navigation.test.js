import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { getNavigationItems } from '../src/roleConfig.js'

describe('permission-filtered navigation', () => {
  it('shows only implemented Super Admin pages for granted permissions', () => {
    const items = getNavigationItems([{
      roleCode: 'super-admin',
      permissions: [
        'profile.read.self',
        'platform.role_assignment.manage',
        'platform.audit.read',
        'training.reports.read.organisation',
      ],
    }])

    assert.deepEqual(items.map(({ id }) => id), ['dashboard', 'reports', 'super-admin', 'ojt-admin', 'audit-history'])
  })

  it('does not expose administrative pages to an ordinary Associate', () => {
    const items = getNavigationItems([{
      roleCode: 'associate',
      scope: { type: 'self', id: 'TEST-ASSOCIATE' },
      permissions: ['profile.read.self', 'conversion.assignment.read.self'],
    }])

    assert.deepEqual(items.map(({ id }) => id), ['dashboard', 'my-ojt', 'history', 'notifications'])
  })

  it('does not expose reviewer navigation to a self-scoped Floor Manager role', () => {
    const selfScopedItems = getNavigationItems([{
      roleCode: 'floor-manager',
      scope: { type: 'self', id: 'TEST-FLOOR-MANAGER' },
      permissions: ['profile.read.self', 'conversion.assignment.read.self'],
    }])
    assert.deepEqual(selfScopedItems.map(({ id }) => id), ['dashboard', 'my-ojt', 'history', 'notifications'])

    const storeScopedItems = getNavigationItems([{
      roleCode: 'floor-manager',
      scope: { type: 'store', id: 'TEST-STORE' },
      permissions: ['conversion.assignment.read.self', 'conversion.review.store'],
    }])
    assert.deepEqual(storeScopedItems.map(({ id }) => id), ['my-ojt', 'history', 'notifications'])
  })

  it('shows Store Manager/ASM one OJT Approvals entry, reports, and a dashboard without a personal checklist', () => {
    const items = getNavigationItems([{
      roleCode: 'store-manager',
      scope: { type: 'store', id: 'TEST-STORE' },
      permissions: [
        'profile.read.self',
        'roles.read.self',
        'scope.read.self',
        'scope.read.store',
        'conversion.assignment.read.store',
        'conversion.review.store',
      ],
    }])
    assert.deepEqual(items.map(({ id }) => id), ['dashboard', 'ojt-approvals', 'store-results'])
    assert.equal(items.find(({ id }) => id === 'ojt-approvals')?.label, 'OJT Approvals')
    assert.equal(items.find(({ id }) => id === 'store-results')?.label, 'Reports')
    assert.equal(items.some(({ id }) => ['my-ojt', 'history', 'notifications'].includes(id)), false)
  })
})
