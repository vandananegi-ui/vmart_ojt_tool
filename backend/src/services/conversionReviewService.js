import AppUser from '../models/AppUser.js'
import RoleAssignment from '../models/RoleAssignment.js'
import RoleDefinition from '../models/RoleDefinition.js'
import { mockIdentityFixtures } from '../dev/roleCatalog.js'

export const REVIEW_PERMISSION = 'conversion.review.store'

function reviewerRoleFor(designation, level) {
  if (designation === 'associate' || designation === 'floor_manager') {
    return level === 'L1' ? 'store-manager' : null
  }
  return null
}

// Reviewers are resolved from live account and role-assignment records, never
// from a hard-coded employee list. A store must resolve to exactly one active
// reviewer for the level; anything ambiguous stays unresolved so that the
// submission is blocked instead of being routed to a guessed reviewer.
async function activeReviewersAtStore(storeKey, roleCode) {
  if (!storeKey || !roleCode) return []
  const definition = await RoleDefinition.findOne({ code: roleCode, active: true }).select('permissions').lean()
  if (!definition?.permissions.includes(REVIEW_PERMISSION)) return []

  const assignments = await RoleAssignment.find({
    roleCode,
    status: 'active',
    'scope.type': 'store',
    'scope.id': storeKey,
  }).select('employeeKey').lean()
  const employeeKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey))]
  if (!employeeKeys.length) return []

  const users = await AppUser.find({
    employeeKey: { $in: employeeKeys },
    status: 'active',
  }).select('employeeKey').lean()
  return users.map((user) => user.employeeKey)
}

async function databaseReviewChain(employee, designation) {
  if (!employee.homeStoreKey) return null
  const levels = ['L1']
  const chain = []
  for (const level of levels) {
    const reviewers = await activeReviewersAtStore(employee.homeStoreKey, reviewerRoleFor(designation, level))
    if (reviewers.length !== 1) return null
    chain.push({ level, reviewerEmployeeKey: reviewers[0], storeKey: employee.homeStoreKey })
  }
  return chain
}

// Development-only compatibility path. Synthetic development identities are
// seeded from fixtures, so reviewer accounts may not be provisioned yet when
// an employee submits. This path is never reached with standalone/production
// authentication because mockAuthEnabled is false there.
function developmentMockReviewChain(employeeKey, designation) {
  if (designation !== 'associate' && designation !== 'floor_manager') return null
  const fixture = Object.values(mockIdentityFixtures).find((identity) => identity.employeeKey === employeeKey)
  if (!fixture?.homeStoreKey) return null
  const storeManager = Object.values(mockIdentityFixtures).find((identity) => identity.roleCode === 'store-manager'
    && identity.homeStoreKey === fixture.homeStoreKey)
  if (!storeManager) return null
  return [{ level: 'L1', reviewerEmployeeKey: storeManager.employeeKey, storeKey: fixture.homeStoreKey }]
}

export async function resolveReviewChain({ employeeKey, designation, mockAuthEnabled = false }) {
  if (designation !== 'associate' && designation !== 'floor_manager') return null
  const employee = await AppUser.findOne({ employeeKey, status: 'active' })
    .select('employeeKey homeStoreKey')
    .lean()
  if (employee) {
    const chain = await databaseReviewChain(employee, designation)
    if (chain) return chain
  }
  return mockAuthEnabled ? developmentMockReviewChain(employeeKey, designation) : null
}

// The review-chain snapshot recorded with the submitted attempt is the
// authoritative reviewer assignment. Store scope alone never authorizes a
// decision: the acting employee must be the pending reviewer at the current
// level. The route also requires the conversion.review.store permission.
export function authorizeReviewStep({ attempt, level, employeeKey }) {
  const step = attempt?.reviewChain?.find((entry) => entry.level === level
    && entry.reviewerEmployeeKey === employeeKey
    && entry.status === 'pending')
  return step ?? null
}

// Derived from the same attempt document so that a reviewer sees the earlier
// reviewer outcome, and the employee only ever receives the final outcome.
export function reviewProgress(attempt) {
  return (attempt?.reviewChain || []).map((step, index) => {
    const review = attempt?.reviews?.[index]
    return {
      level: step.level,
      reviewerEmployeeKey: step.reviewerEmployeeKey,
      status: step.status,
      reviewedAt: step.reviewedAt ?? null,
      decision: review?.decision ?? null,
      comment: review?.comment ?? '',
    }
  })
}
