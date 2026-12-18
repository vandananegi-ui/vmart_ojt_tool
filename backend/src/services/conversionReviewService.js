import AppUser from '../models/AppUser.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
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

// Reviewers are resolved from live account and store-scoped role-assignment
// records, never from a hard-coded employee list. Multiple active Store
// Managers/ASMs at the same store are supported without duplicates, while the
// submitting employee is always excluded to block self-review.
export async function activeReviewersAtStore(storeKey, roleCode = 'store-manager', { excludeEmployeeKey = null, now = new Date() } = {}) {
  if (!storeKey || !roleCode) return []
  const definition = await RoleDefinition.findOne({ code: roleCode, active: true }).select('permissions').lean()
  if (!definition?.permissions.includes(REVIEW_PERMISSION)) return []

  const assignments = await RoleAssignment.find({
    roleCode,
    status: 'active',
    revokedAt: null,
    assignedAt: { $lte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    'scope.type': 'store',
    'scope.id': storeKey,
  }).select('employeeKey').lean()
  const employeeKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey))]
    .filter((key) => !excludeEmployeeKey || key !== excludeEmployeeKey)
  if (!employeeKeys.length) return []

  const users = await AppUser.find({
    employeeKey: { $in: employeeKeys },
    status: 'active',
  }).select('employeeKey').lean()
  return [...new Set(users.map((user) => user.employeeKey))].sort()
}

function developmentMockReviewChain(employeeKey, designation) {
  if (designation !== 'associate' && designation !== 'floor_manager') return null
  const fixture = Object.values(mockIdentityFixtures).find((identity) => identity.employeeKey === employeeKey)
  if (!fixture?.homeStoreKey) return null
  const storeManager = Object.values(mockIdentityFixtures).find((identity) => identity.roleCode === 'store-manager'
    && identity.homeStoreKey === fixture.homeStoreKey
    && identity.employeeKey !== employeeKey)
  if (!storeManager) return null
  return [{ level: 'L1', reviewerEmployeeKey: storeManager.employeeKey, storeKey: fixture.homeStoreKey }]
}

export async function resolveReviewRouting({ employeeKey, designation, mockAuthEnabled = false }) {
  if (designation !== 'associate' && designation !== 'floor_manager') {
    return { status: 'unconfigured', storeKey: null, eligibleReviewers: [], chain: null, reasonCode: 'unsupported_designation' }
  }
  const employee = await AppUser.findOne({ employeeKey, status: 'active' })
    .select('employeeKey homeStoreKey')
    .lean()

  if (employee?.homeStoreKey) {
    const roleCode = reviewerRoleFor(designation, 'L1')
    const reviewers = await activeReviewersAtStore(employee.homeStoreKey, roleCode, { excludeEmployeeKey: employeeKey })
    if (reviewers.length >= 1) {
      return {
        status: 'resolved',
        storeKey: employee.homeStoreKey,
        eligibleReviewers: reviewers,
        chain: [{ level: 'L1', reviewerEmployeeKey: reviewers[0], storeKey: employee.homeStoreKey }],
        reasonCode: 'same_store_reviewer_resolved',
      }
    }
    if (mockAuthEnabled) {
      const mockChain = developmentMockReviewChain(employeeKey, designation)
      if (mockChain?.length) {
        return {
          status: 'resolved',
          storeKey: mockChain[0].storeKey,
          eligibleReviewers: [mockChain[0].reviewerEmployeeKey],
          chain: mockChain,
          reasonCode: 'development_mock_reviewer_resolved',
        }
      }
    }
    return {
      status: 'unconfigured',
      storeKey: employee.homeStoreKey,
      eligibleReviewers: [],
      chain: null,
      reasonCode: 'no_eligible_store_reviewer',
    }
  }

  if (mockAuthEnabled) {
    const mockChain = developmentMockReviewChain(employeeKey, designation)
    if (mockChain?.length) {
      return {
        status: 'resolved',
        storeKey: mockChain[0].storeKey,
        eligibleReviewers: [mockChain[0].reviewerEmployeeKey],
        chain: mockChain,
        reasonCode: 'development_mock_reviewer_resolved',
      }
    }
  }

  return {
    status: 'unconfigured',
    storeKey: null,
    eligibleReviewers: [],
    chain: null,
    reasonCode: employee ? 'missing_home_store' : 'employee_unavailable',
  }
}

export async function resolveReviewChain({ employeeKey, designation, mockAuthEnabled = false }) {
  const routing = await resolveReviewRouting({ employeeKey, designation, mockAuthEnabled })
  return routing.chain
}

export async function reconcilePendingReviewerExceptionsForStore(storeKey) {
  if (!storeKey) return { updated: 0, resolved: 0, pendingException: 0 }

  const [storeUsers, storeReviewers] = await Promise.all([
    AppUser.find({ homeStoreKey: storeKey, status: 'active' }).select('employeeKey').lean(),
    activeReviewersAtStore(storeKey, 'store-manager'),
  ])
  const storeEmployeeKeys = storeUsers.map((user) => user.employeeKey)

  const candidates = await ConversionOjtAssignment.find({
    status: 'submitted',
    $or: [
      { reviewStoreKey: storeKey },
      ...(storeEmployeeKeys.length ? [{ employeeKey: { $in: storeEmployeeKeys }, reviewerConfigurationPending: true }] : []),
    ],
  }).lean()

  let updated = 0
  let resolved = 0
  let pendingException = 0

  for (const assignment of candidates) {
    const eligible = storeReviewers.filter((key) => key !== assignment.employeeKey)
    const history = (assignment.submissionHistory || []).map((entry) => ({
      ...entry,
      responseSnapshot: (entry.responseSnapshot || []).map((response) => ({ ...response })),
      reviews: (entry.reviews || []).map((review) => ({ ...review })),
      reviewChain: (entry.reviewChain || []).map((step) => ({ ...step })),
    }))
    const latestAttempt = history.at(-1)
    if (!latestAttempt || latestAttempt.status !== 'submitted') continue

    if (eligible.length >= 1) {
      const primary = eligible.includes(assignment.currentReviewerEmployeeKey)
        ? assignment.currentReviewerEmployeeKey
        : eligible[0]
      latestAttempt.reviewChain = [{
        level: 'L1',
        reviewerEmployeeKey: primary,
        eligibleReviewerEmployeeKeys: eligible,
        storeKey,
        status: 'pending',
        reviewedAt: null,
      }]
      const result = await ConversionOjtAssignment.updateOne(
        {
          _id: assignment._id,
          status: 'submitted',
          $expr: { $eq: [{ $size: { $ifNull: ['$submissionHistory', []] } }, history.length] },
        },
        {
          $set: {
            submissionHistory: history,
            currentReviewerEmployeeKey: primary,
            eligibleReviewerEmployeeKeys: eligible,
            currentReviewLevel: 'L1',
            reviewStoreKey: storeKey,
            reviewerConfigurationPending: false,
            reviewerExceptionReason: null,
          },
        },
      )
      if (result.modifiedCount > 0) {
        updated += 1
        resolved += 1
      }
    } else {
      latestAttempt.reviewChain = []
      const result = await ConversionOjtAssignment.updateOne(
        {
          _id: assignment._id,
          status: 'submitted',
          $expr: { $eq: [{ $size: { $ifNull: ['$submissionHistory', []] } }, history.length] },
        },
        {
          $set: {
            submissionHistory: history,
            currentReviewerEmployeeKey: null,
            eligibleReviewerEmployeeKeys: [],
            currentReviewLevel: 'L1',
            reviewStoreKey: storeKey,
            reviewerConfigurationPending: true,
            reviewerExceptionReason: 'no_eligible_store_reviewer',
          },
        },
      )
      if (result.modifiedCount > 0) {
        updated += 1
        pendingException += 1
      }
    }
  }

  return { updated, resolved, pendingException }
}

// The review-chain snapshot recorded with the submitted attempt is the
// authoritative reviewer assignment. Store scope alone never authorizes a
// decision: the acting employee must be one of the pending eligible reviewers
// at the current level and never the submitter.
export function authorizeReviewStep({ attempt, level, employeeKey, assignment = null }) {
  if (assignment?.employeeKey === employeeKey) return null
  const step = attempt?.reviewChain?.find((entry) => {
    if (entry.level !== level || entry.status !== 'pending') return false
    if (entry.reviewerEmployeeKey === employeeKey) return true
    if (Array.isArray(entry.eligibleReviewerEmployeeKeys) && entry.eligibleReviewerEmployeeKeys.includes(employeeKey)) return true
    if (Array.isArray(assignment?.eligibleReviewerEmployeeKeys) && assignment.eligibleReviewerEmployeeKeys.includes(employeeKey)) return true
    return false
  })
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
      eligibleReviewerEmployeeKeys: step.eligibleReviewerEmployeeKeys ?? [],
      status: step.status,
      reviewedAt: step.reviewedAt ?? null,
      decision: review?.decision ?? null,
      comment: review?.comment ?? '',
    }
  })
}
