import { Router } from 'express'
import mongoose from 'mongoose'
import AppUser from '../models/AppUser.js'
import ConversionChecklistTemplate from '../models/ConversionChecklistTemplate.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import ConversionOjtSubmission from '../models/ConversionOjtSubmission.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { effectiveGrants, requirePermission } from '../security/authorization.js'
import { writeAudit } from '../security/audit.js'
import { mockIdentityFixtures } from '../dev/roleCatalog.js'
import { addCalendarMonths, createEmployeeNotification } from '../services/ojtAssignmentService.js'
import {
  authorizeReviewStep,
  resolveReviewChain,
  resolveReviewRouting,
  reviewProgress,
  REVIEW_PERMISSION,
} from '../services/conversionReviewService.js'

const ratings = new Set(['Always', 'Sometimes', 'Never'])

const REVIEW_QUEUES = Object.freeze({
  'associate-observations': { designation: 'associate', currentReviewLevel: 'L1' },
  'final-approvals': { designation: 'associate', currentReviewLevel: 'L2' },
  'floor-manager-reviews': { designation: 'floor_manager', currentReviewLevel: 'L1' },
})


function employeeDesignation(grants) {
  const designations = [...new Set(grants
    .filter((grant) => grant.permissions.includes('conversion.assignment.read.self'))
    .map((grant) => grant.roleCode)
    .filter((roleCode) => roleCode === 'associate' || roleCode === 'floor-manager'))]
  return designations.length === 1
    ? (designations[0] === 'associate' ? 'associate' : 'floor_manager')
    : null
}

async function ownChecklist(request) {
  const grants = await effectiveGrants(request.auth.user.employeeKey)
  const designation = employeeDesignation(grants)
  if (!designation) return { error: 'A single Associate or Floor Manager assignment is required.', status: 403 }

  const assignment = await ConversionOjtAssignment.findOne({
    employeeKey: request.auth.user.employeeKey,
    designation,
  }).sort({ assignedAt: -1, _id: -1 }).lean()
  if (!assignment) return { error: 'A Conversion OJT checklist has not been assigned to this account.', status: 404 }

  if (assignment.checklistSnapshot) return { assignment, template: assignment.checklistSnapshot }
  const template = await ConversionChecklistTemplate.findById(assignment.checklistTemplateId)
    .select('code designation version title sourceSheet sections items evaluationScale marksVisibleToLearner maxMarksPerObservation passThresholdPercentage scoredObservationCountConfirmed')
    .lean()
  if (!template || template.designation !== designation) {
    return { error: 'The assigned checklist is unavailable.', status: 503 }
  }
  return { assignment, template }
}

function serializeLearnerChecklist({ assignment, template }) {
  const latestAttempt = assignment.submissionHistory?.at(-1)
  return {
    template: {
      code: template.code,
      designation: template.designation,
      version: template.version,
      title: template.title,
      sourceSheet: template.sourceSheet,
      sections: template.sections.map((section) => ({
        name: section.name,
        order: section.order,
        items: section.items.map(({ itemKey, originalSerial, order, diloSlot, wording, hasRemarks }) => ({
          itemKey, originalSerial, order, diloSlot, wording, hasRemarks,
        })),
      })),
      items: template.items.map(({ itemKey, originalSerial, order, diloSlot, wording, hasRemarks }) => ({
        itemKey, originalSerial, order, diloSlot, wording, hasRemarks,
      })),
      ratingOptions: template.evaluationScale.map(({ option }) => option),
    },
    assignment: {
      status: assignment.status,
      assignmentType: assignment.assignmentType || 'initial',
      assignedAt: assignment.assignedAt,
      dueAt: assignment.dueAt ?? null,
      reviewLevel: assignment.currentReviewLevel,
      reviewHistory: latestAttempt?.reviews?.map(({ decision, reviewerEmployeeKey, comment, occurredAt }) => ({
        decision, reviewerEmployeeKey, comment, occurredAt,
      })) ?? [],
      result: assignment.status === 'completed' && latestAttempt?.status === 'approved'
        ? latestAttempt.assessmentResult?.outcome ?? null
        : null,
      assessmentResult: assignment.status === 'completed' && latestAttempt?.status === 'approved'
        ? latestAttempt.assessmentResult ?? null
        : null,
      responses: assignment.draftResponses.map(({ itemKey, rating, remarks, remarkedByEmployeeKey, remarkedAt }) => ({
        itemKey, rating, remarks, remarkedByEmployeeKey, remarkedAt,
      })),
    },
  }
}

function isDevelopmentMockEmployee(employeeKey) {
  return Object.values(mockIdentityFixtures).some((identity) => identity.employeeKey === employeeKey)
}

async function routeLegacyMockSubmissions() {
  // Development-only compatibility bridge for synthetic submissions saved
  // before reviewer routing existed. It is limited to development-mock
  // identities and never resolves a production reviewer; production
  // submissions always receive their chain during submission.
  const unrouted = await ConversionOjtAssignment.find({
    status: 'submitted',
    currentReviewerEmployeeKey: null,
  }).limit(100).lean()

  for (const assignment of unrouted) {
    if (!isDevelopmentMockEmployee(assignment.employeeKey)) continue
    const chain = await resolveReviewChain({
      employeeKey: assignment.employeeKey,
      designation: assignment.designation,
      mockAuthEnabled: true,
    })
    if (!chain?.length) continue

    const history = (assignment.submissionHistory || []).map((entry) => ({
      ...entry,
      responseSnapshot: (entry.responseSnapshot || []).map((response) => ({ ...response })),
      reviews: (entry.reviews || []).map((review) => ({ ...review })),
      reviewChain: (entry.reviewChain || []).map((step) => ({ ...step })),
    }))
    let attempt = history.at(-1)
    if (!attempt) {
      const legacyAttempt = await ConversionOjtSubmission.findOne({
        assignmentId: assignment._id,
        status: 'submitted',
      }).sort({ attemptNumber: -1 }).lean()
      if (!legacyAttempt) continue
      attempt = {
        attemptNumber: legacyAttempt.attemptNumber,
        checklistTemplateId: legacyAttempt.checklistTemplateId,
        templateVersion: legacyAttempt.templateVersion,
        responseSnapshot: legacyAttempt.responseSnapshot,
        status: 'submitted',
        submittedAt: legacyAttempt.submittedAt,
        reviews: legacyAttempt.reviews || [],
        reviewChain: [],
      }
      history.push(attempt)
    }
    if (attempt.status !== 'submitted' || attempt.reviewChain?.length) continue

    attempt.reviewChain = chain.map((step) => ({ ...step, status: 'pending', reviewedAt: null }))
    const firstStep = attempt.reviewChain[0]
    await ConversionOjtAssignment.findOneAndUpdate({
      _id: assignment._id,
      status: 'submitted',
      currentReviewerEmployeeKey: null,
      $expr: { $eq: [{ $size: { $ifNull: ['$submissionHistory', []] } }, (assignment.submissionHistory || []).length] },
    }, {
      $set: {
        submissionHistory: history,
        currentReviewerEmployeeKey: firstStep.reviewerEmployeeKey,
        currentReviewLevel: firstStep.level,
        reviewStoreKey: firstStep.storeKey,
      },
    }, { runValidators: true })
  }
}

function itemList(template) {
  return [...template.sections.flatMap((section) => section.items), ...template.items]
}

function calculateAssessmentResult(template, attempt, calculatedAt, ruleSnapshot = null) {
  if (template.scoredObservationCountConfirmed !== true) return null
  const items = itemList(template)
  const scoringRules = ruleSnapshot?.scoringRules
    ? ruleSnapshot.scoringRules.map(({ response, points }) => [response, points])
    : template.evaluationScale.map(({ option, marks }) => [option, marks])
  const markByOption = new Map(scoringRules)
  const responseByKey = new Map(attempt.responseSnapshot.map((entry) => [entry.itemKey, entry.rating]))
  if (!items.length || items.some((item) => !responseByKey.has(item.itemKey))) return null
  const totalMarks = items.reduce((total, item) => total + (markByOption.get(responseByKey.get(item.itemKey)) ?? Number.NaN), 0)
  const maxMarks = items.length * (template.maxMarksPerObservation || 2)
  if (!Number.isFinite(totalMarks) || maxMarks < 1) return null
  const percentage = Number(((totalMarks / maxMarks) * 100).toFixed(2))
  return {
    totalMarks,
    maxMarks,
    percentage,
    outcome: percentage >= (ruleSnapshot?.passingPercentage ?? template.passThresholdPercentage) ? 'Pass' : 'Fail',
    calculatedAt,
  }
}

function reviewSections(template, responseSnapshot) {
  const responseByKey = new Map(responseSnapshot.map((entry) => [entry.itemKey, entry]))
  const toReviewItem = (item) => {
    const response = responseByKey.get(item.itemKey)
    return {
      itemKey: item.itemKey,
      originalSerial: item.originalSerial,
      order: item.order,
      diloSlot: item.diloSlot,
      wording: item.wording,
      hasRemarks: item.hasRemarks,
      rating: response?.rating ?? null,
      remarks: response?.remarks ?? '',
      reviewerRemarks: response?.reviewerRemarks ?? [],
    }
  }
  if (template.sections.length) {
    return template.sections.map((section) => ({
      name: section.name,
      order: section.order,
      items: section.items.map(toReviewItem),
    }))
  }
  return [{ name: 'Checklist observations', order: 1, items: template.items.map(toReviewItem) }]
}

function reportRows(assignments, templateById, userByKey = new Map()) {
  return assignments.flatMap((assignment) => {
    const attempt = assignment.submissionHistory?.at(-1)
    const template = templateById.get(assignment.checklistTemplateId.toString())
    const outcome = attempt?.assessmentResult?.outcome
    if (assignment.status !== 'completed' || attempt?.status !== 'approved' || !['Pass', 'Fail'].includes(outcome)) return []
    const user = userByKey.get(assignment.employeeKey)
    return [{
      employeeKey: assignment.employeeKey,
      displayName: user?.displayName ?? assignment.employeeKey,
      designation: assignment.designation,
      storeKey: attempt.reviewChain?.[0]?.storeKey ?? assignment.reviewStoreKey ?? user?.homeStoreKey ?? null,
      storeName: user?.homeStoreName ?? null,
      regionKey: user?.regionKey ?? null,
      zoneKey: user?.zoneKey ?? null,
      templateTitle: assignment.checklistSnapshot?.title ?? template?.title ?? 'Conversion OJT',
      attemptNumber: attempt.attemptNumber,
      outcome,
      completedAt: attempt.reviews?.at(-1)?.occurredAt ?? attempt.submittedAt,
    }]
  })
}

function cleanFilterParam(value) {
  if (typeof value !== 'string') return ''
  return value.trim()
}

function highestScopeFromGrants(grants) {
  const canOrg = grants.some((grant) => (
    grant.permissions.includes('training.reports.read.organisation')
    || grant.permissions.includes('platform.role_assignment.manage')
  ))
  if (canOrg) return { level: 'organisation', ids: [] }

  const zoneIds = [...new Set(grants
    .filter((grant) => grant.permissions.includes('conversion.progress.read.zone') && grant.scope?.type === 'zone' && grant.scope?.id)
    .map((grant) => grant.scope.id))]
  if (zoneIds.length) return { level: 'zone', ids: zoneIds }

  const regionIds = [...new Set(grants
    .filter((grant) => grant.permissions.includes('conversion.progress.read.region') && grant.scope?.type === 'region' && grant.scope?.id)
    .map((grant) => grant.scope.id))]
  if (regionIds.length) return { level: 'region', ids: regionIds }

  const storeIds = [...new Set(grants
    .filter((grant) => (
      (grant.permissions.includes('conversion.review.store') || grant.permissions.includes('conversion.assignment.read.store'))
      && grant.scope?.type === 'store'
      && grant.scope?.id
    ))
    .map((grant) => grant.scope.id))]
  if (storeIds.length) return { level: 'store', ids: storeIds }

  return null
}

async function resolveScopeFilters({ grants, query, clickHouseService }) {
  const scope = highestScopeFromGrants(grants)
  if (!scope) return { error: 'Access denied.', status: 403 }

  const reqZone = cleanFilterParam(query.zone)
  const reqRegion = cleanFilterParam(query.region)
  const reqStore = cleanFilterParam(query.store)
  const userFilter = {}

  if (scope.level === 'organisation') {
    if (reqZone) userFilter.zoneKey = reqZone
    if (reqRegion) userFilter.regionKey = reqRegion
    if (reqStore) userFilter.homeStoreKey = reqStore
    return {
      scopeLevel: 'organisation',
      lockedScope: { zone: null, region: null, store: null },
      effectiveZone: reqZone,
      effectiveRegion: reqRegion,
      effectiveStore: reqStore,
      userFilter,
    }
  }

  if (scope.level === 'zone') {
    if (reqZone && !scope.ids.includes(reqZone)) {
      return { error: 'Requested zone is outside your assigned zone scope.', status: 403 }
    }
    const effectiveZone = reqZone || (scope.ids.length === 1 ? scope.ids[0] : '')
    userFilter.zoneKey = effectiveZone || { $in: scope.ids }
    if (reqRegion) {
      if (clickHouseService?.employeeDirectory) {
        const regionsResult = await clickHouseService.employeeDirectory.listRegions(effectiveZone || scope.ids[0])
        if (regionsResult.status === 'ok' && !regionsResult.regions.includes(reqRegion)) {
          return { error: 'Requested region is outside your assigned zone scope.', status: 403 }
        }
      } else {
        const inAllowed = await AppUser.exists({ regionKey: reqRegion, zoneKey: { $in: scope.ids } })
        const outside = await AppUser.exists({ regionKey: reqRegion, zoneKey: { $nin: scope.ids } })
        if (outside && !inAllowed) {
          return { error: 'Requested region is outside your assigned zone scope.', status: 403 }
        }
      }
      userFilter.regionKey = reqRegion
    }
    if (reqStore) {
      if (clickHouseService?.employeeDirectory) {
        const storesResult = await clickHouseService.employeeDirectory.listStores({
          zone: effectiveZone || scope.ids[0],
          region: reqRegion,
        })
        if (storesResult.status === 'ok' && !storesResult.stores.some((store) => store.storeCode === reqStore)) {
          return { error: 'Requested store is outside your assigned zone scope.', status: 403 }
        }
      } else {
        const inAllowed = await AppUser.exists({ homeStoreKey: reqStore, zoneKey: { $in: scope.ids } })
        const outside = await AppUser.exists({ homeStoreKey: reqStore, zoneKey: { $nin: scope.ids } })
        if (outside && !inAllowed) {
          return { error: 'Requested store is outside your assigned zone scope.', status: 403 }
        }
      }
      userFilter.homeStoreKey = reqStore
    }
    return {
      scopeLevel: 'zone',
      lockedScope: { zone: scope.ids.length === 1 ? scope.ids[0] : null, region: null, store: null },
      allowedIds: scope.ids,
      effectiveZone,
      effectiveRegion: reqRegion,
      effectiveStore: reqStore,
      userFilter,
    }
  }

  if (scope.level === 'region') {
    if (reqZone) {
      return { error: 'Zone filter is outside your assigned region scope.', status: 403 }
    }
    if (reqRegion && !scope.ids.includes(reqRegion)) {
      return { error: 'Requested region is outside your assigned region scope.', status: 403 }
    }
    const effectiveRegion = reqRegion || (scope.ids.length === 1 ? scope.ids[0] : '')
    userFilter.regionKey = effectiveRegion || { $in: scope.ids }
    if (reqStore) {
      if (clickHouseService?.employeeDirectory) {
        const storesResult = await clickHouseService.employeeDirectory.listStores({
          region: effectiveRegion || scope.ids[0],
        })
        if (storesResult.status === 'ok' && !storesResult.stores.some((store) => store.storeCode === reqStore)) {
          return { error: 'Requested store is outside your assigned region scope.', status: 403 }
        }
      } else {
        const inAllowed = await AppUser.exists({ homeStoreKey: reqStore, regionKey: { $in: scope.ids } })
        const outside = await AppUser.exists({ homeStoreKey: reqStore, regionKey: { $nin: scope.ids } })
        if (outside && !inAllowed) {
          return { error: 'Requested store is outside your assigned region scope.', status: 403 }
        }
      }
      userFilter.homeStoreKey = reqStore
    }
    return {
      scopeLevel: 'region',
      lockedScope: { zone: null, region: scope.ids.length === 1 ? scope.ids[0] : null, store: null },
      allowedIds: scope.ids,
      effectiveZone: '',
      effectiveRegion,
      effectiveStore: reqStore,
      userFilter,
    }
  }

  if (reqZone || reqRegion) {
    return { error: 'Zone and region filters are outside your assigned store scope.', status: 403 }
  }
  if (reqStore && !scope.ids.includes(reqStore)) {
    return { error: 'Requested store is outside your assigned store scope.', status: 403 }
  }
  const effectiveStore = reqStore || (scope.ids.length === 1 ? scope.ids[0] : '')
  userFilter.homeStoreKey = effectiveStore || { $in: scope.ids }
  return {
    scopeLevel: 'store',
    lockedScope: { zone: null, region: null, store: scope.ids.length === 1 ? scope.ids[0] : null },
    allowedIds: scope.ids,
    effectiveZone: '',
    effectiveRegion: '',
    effectiveStore,
    userFilter,
  }
}

export function createConversionChecklistRouter({ mockAuthEnabled, idleMs, secureCookies = false, clickHouseService = null }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs, secureCookies })

  router.get('/', authenticate, requirePermission('training.content.manage'), async (_request, response) => {
    try {
      const templates = await ConversionChecklistTemplate.find({ status: 'published' })
        .select('code program designation version title sourceSheet sourceColumns evaluatorFields sections items evaluationScale maxMarksPerObservation passThresholdPercentage scoredObservationCountConfirmed')
        .sort({ designation: 1, version: -1 })
        .lean()
      response.json({ templates: templates.map((template) => ({
        code: template.code,
        program: template.program,
        designation: template.designation,
        version: template.version,
        title: template.title,
        sourceSheet: template.sourceSheet,
        sourceColumns: template.sourceColumns,
        evaluatorFields: template.evaluatorFields,
        sections: template.sections,
        items: template.items,
        evaluationScale: template.evaluationScale.map(({ option }) => option),
        scoredObservationCountConfirmed: template.scoredObservationCountConfirmed,
      })) })
    } catch {
      response.status(503).json({ error: 'Checklist catalog is temporarily unavailable.' })
    }
  })

  router.get('/mine', authenticate, requirePermission('conversion.assignment.read.self'), async (request, response) => {
    try {
      const result = await ownChecklist(request)
      if (result.error) {
        response.status(result.status).json({ error: result.error })
        return
      }
      response.json(serializeLearnerChecklist(result))
    } catch {
      response.status(503).json({ error: 'Your Conversion OJT checklist is temporarily unavailable.' })
    }
  })

  router.get('/reviews/mine', authenticate, requirePermission('conversion.review.store'), async (request, response) => {
    const queueKey = request.query.queue
    if (queueKey !== undefined && (typeof queueKey !== 'string' || !Object.hasOwn(REVIEW_QUEUES, queueKey))) {
      response.status(400).json({ error: 'Unknown review queue.' })
      return
    }
    const queue = queueKey === undefined ? null : REVIEW_QUEUES[queueKey]
    const reviewerKey = request.auth.user.employeeKey
    const allowedStores = new Set((request.auth.grants || [])
      .filter((grant) => grant.scope?.type === 'store' && grant.permissions.includes(REVIEW_PERMISSION))
      .map((grant) => grant.scope.id))
    try {
      if (mockAuthEnabled) await routeLegacyMockSubmissions()
      const assignments = await ConversionOjtAssignment.find({
        status: 'submitted',
        reviewerConfigurationPending: { $ne: true },
        employeeKey: { $ne: reviewerKey },
        $or: [
          { currentReviewerEmployeeKey: reviewerKey },
          { eligibleReviewerEmployeeKeys: reviewerKey },
        ],
        ...(queue ? { designation: queue.designation, currentReviewLevel: queue.currentReviewLevel } : {}),
      }).sort({ updatedAt: 1 }).limit(100).lean()
      const scopedAssignments = assignments.filter((assignment) => (
        !assignment.reviewStoreKey || allowedStores.has(assignment.reviewStoreKey)
      ))
      const templateIds = [...new Set(scopedAssignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } })
        .select('designation title sections items')
        .lean()
      const templateById = new Map(templates.map((template) => [template._id.toString(), template]))
      const employeeKeys = [...new Set(scopedAssignments.map((assignment) => assignment.employeeKey))]
      const users = employeeKeys.length
        ? await AppUser.find({ employeeKey: { $in: employeeKeys } }).select('employeeKey displayName homeStoreKey homeStoreName').lean()
        : []
      const userByKey = new Map(users.map((user) => [user.employeeKey, user]))
      const items = scopedAssignments.flatMap((assignment) => {
        const attempt = assignment.submissionHistory?.at(-1)
        const template = assignment.checklistSnapshot || templateById.get(assignment.checklistTemplateId.toString())
        if (!attempt || attempt.status !== 'submitted' || !template) return []
        const wordingByKey = new Map(itemList(template).map((item) => [item.itemKey, item.wording]))
        const learner = userByKey.get(assignment.employeeKey)
        return [{
          assignmentId: assignment._id,
          employeeKey: assignment.employeeKey,
          displayName: learner?.displayName ?? assignment.employeeKey,
          designation: assignment.designation,
          reviewLevel: assignment.currentReviewLevel,
          storeKey: assignment.reviewStoreKey,
          storeName: learner?.homeStoreName ?? null,
          templateTitle: template.title,
          attemptNumber: attempt.attemptNumber,
          submittedAt: attempt.submittedAt,
          reviewChain: reviewProgress(attempt),
          sections: reviewSections(template, attempt.responseSnapshot),
          responses: attempt.responseSnapshot.map(({ itemKey, rating }) => ({
            itemKey, wording: wordingByKey.get(itemKey) ?? 'Checklist observation', rating,
          })),
        }]
      })
      response.json({ items })
    } catch {
      response.status(503).json({ error: 'Pending Conversion OJT reviews are temporarily unavailable.' })
    }
  })

  router.post('/reviews/:assignmentId', authenticate, requireCsrf, requirePermission('conversion.review.store'), async (request, response) => {
    const { assignmentId } = request.params
    const body = request.body
    if (!mongoose.isValidObjectId(assignmentId)
      || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !['decision', 'comment', 'remarks', 'correctedResponses'].includes(key))
      || !['approved', 'returned'].includes(body.decision)
      || (body.comment !== undefined && (typeof body.comment !== 'string' || body.comment.trim().length > 500))
      || (body.remarks !== undefined && (!Array.isArray(body.remarks) || body.remarks.length > 30))
      || (body.decision === 'returned' && (!body.comment || !body.comment.trim()))) {
      response.status(400).json({ error: 'Provide a valid review decision, item remarks, and a return comment when returning.' })
      return
    }

    try {
      const reviewerKey = request.auth.user.employeeKey
      const assignment = await ConversionOjtAssignment.findOne({
        _id: assignmentId,
        status: 'submitted',
        reviewerConfigurationPending: { $ne: true },
        $or: [
          { currentReviewerEmployeeKey: reviewerKey },
          { eligibleReviewerEmployeeKeys: reviewerKey },
        ],
      }).lean()
      if (!assignment) {
        response.status(404).json({ error: 'No pending review was found for this account.' })
        return
      }
      if (assignment.employeeKey === reviewerKey) {
        try {
          await writeAudit({
            actorEmployeeKey: reviewerKey,
            subjectEmployeeKey: assignment.employeeKey,
            eventType: 'self_approval_denied',
            outcome: 'denied',
            reasonCode: 'self_review_denied',
            route: request.path,
            permissionKey: REVIEW_PERMISSION,
          })
        } catch {
          // The denial still stands if the audit write fails.
        }
        response.status(403).json({ error: 'You cannot review your own checklist.' })
        return
      }
      if (assignment.reviewStoreKey && !(request.auth.grants || []).some((grant) => (
        grant.scope?.type === 'store'
        && grant.scope?.id === assignment.reviewStoreKey
        && grant.permissions.includes(REVIEW_PERMISSION)
      ))) {
        response.status(403).json({ error: 'This review is outside your assigned store scope.' })
        return
      }

      const history = assignment.submissionHistory || []
      const latestAttempt = history.at(-1)
      if (!latestAttempt || latestAttempt.status !== 'submitted') {
        response.status(409).json({ error: 'This submission is no longer awaiting review.' })
        return
      }
      const responseKeys = new Set(latestAttempt.responseSnapshot.map((entry) => entry.itemKey))
      const correctedMap = new Map()
      if (body.correctedResponses !== undefined) {
        if (!body.correctedResponses || typeof body.correctedResponses !== 'object' || Array.isArray(body.correctedResponses)) {
          response.status(400).json({ error: 'Corrected responses must be an object keyed by observation itemKey.' })
          return
        }
        for (const [itemKey, rating] of Object.entries(body.correctedResponses)) {
          if (!responseKeys.has(itemKey) || !['Always', 'Sometimes', 'Never'].includes(rating)) {
            response.status(400).json({ error: 'Corrected responses must reference valid observations and ratings (Always, Sometimes, Never).' })
            return
          }
          correctedMap.set(itemKey, rating)
        }
      }
      const remarkKeys = new Set()
      for (const remark of body.remarks || []) {
        if (!remark || typeof remark !== 'object' || Array.isArray(remark)
          || Object.keys(remark).some((key) => !['itemKey', 'comment'].includes(key))
          || typeof remark.itemKey !== 'string' || !responseKeys.has(remark.itemKey) || remarkKeys.has(remark.itemKey)
          || typeof remark.comment !== 'string' || remark.comment.trim().length > 1000) {
          response.status(400).json({ error: 'Provide valid remarks for known checklist observations.' })
          return
        }
        remarkKeys.add(remark.itemKey)
      }
      const step = authorizeReviewStep({
        attempt: latestAttempt,
        level: assignment.currentReviewLevel,
        employeeKey: reviewerKey,
        assignment,
      })
      if (!step) {
        response.status(409).json({ error: 'This review step is no longer pending.' })
        return
      }

      const occurredAt = new Date()
      const remarkByItemKey = new Map((body.remarks || []).map((entry) => [entry.itemKey, entry.comment.trim()]))
      const corrections = []
      for (const observation of latestAttempt.responseSnapshot) {
        const nextRating = correctedMap.get(observation.itemKey)
        if (nextRating && nextRating !== observation.rating) {
          if (!observation.originalRating) {
            observation.originalRating = observation.rating
          }
          observation.rating = nextRating
          observation.correctedByEmployeeKey = reviewerKey
          observation.correctedAt = occurredAt
          corrections.push({
            itemKey: observation.itemKey,
            originalRating: observation.originalRating,
            finalRating: nextRating,
          })
        }
        const comment = remarkByItemKey.get(observation.itemKey)
        if (!comment) continue
        observation.reviewerRemarks ||= []
        observation.reviewerRemarks.push({
          level: assignment.currentReviewLevel,
          reviewerEmployeeKey: reviewerKey,
          comment,
          occurredAt,
        })
      }
      step.status = body.decision
      step.reviewerEmployeeKey = reviewerKey
      step.reviewedAt = occurredAt
      latestAttempt.reviews.push({
        decision: body.decision,
        reviewerEmployeeKey: reviewerKey,
        comment: body.comment?.trim() ?? '',
        occurredAt,
      })

      let nextReviewer = null
      let nextStatus = assignment.status
      let nextLevel = assignment.currentReviewLevel
      let nextStore = assignment.reviewStoreKey
      let assessmentResult = null
      if (body.decision === 'returned') {
        latestAttempt.status = 'returned'
        nextStatus = 'returned'
        nextLevel = null
        nextReviewer = null
        nextStore = null
      } else {
        nextReviewer = latestAttempt.reviewChain.find((entry) => entry.status === 'pending') ?? null
        if (nextReviewer) {
          nextLevel = nextReviewer.level
          nextStore = nextReviewer.storeKey
        } else {
          const template = assignment.checklistSnapshot || await ConversionChecklistTemplate.findById(assignment.checklistTemplateId)
            .select('sections items evaluationScale maxMarksPerObservation passThresholdPercentage scoredObservationCountConfirmed')
            .lean()
          assessmentResult = template
            ? calculateAssessmentResult(template, latestAttempt, occurredAt, assignment.ruleSnapshot)
            : null
          if (!assessmentResult) {
            response.status(409).json({ error: 'The complete checklist could not be scored. No approval was recorded.' })
            return
          }
          latestAttempt.assessmentResult = assessmentResult
          latestAttempt.status = 'approved'
          nextStatus = 'completed'
          nextLevel = null
          nextReviewer = null
          nextStore = null
        }
      }

      const responseByKey = new Map(latestAttempt.responseSnapshot.map((entry) => [entry.itemKey, entry]))
      const draftResponses = (assignment.draftResponses || []).map((draft) => {
        const observation = responseByKey.get(draft.itemKey)
        if (!observation) return draft
        const reviewerRemarks = observation.reviewerRemarks || []
        const latestRemark = reviewerRemarks.at(-1)
        const remarks = [observation.remarks, ...reviewerRemarks.map((entry) => `${entry.level}: ${entry.comment}`)]
          .filter(Boolean).join('\n')
        return {
          ...draft,
          remarks,
          remarkedByEmployeeKey: latestRemark?.reviewerEmployeeKey ?? draft.remarkedByEmployeeKey,
          remarkedAt: latestRemark?.occurredAt ?? draft.remarkedAt,
        }
      })

      const updated = await ConversionOjtAssignment.findOneAndUpdate({
        _id: assignment._id,
        status: 'submitted',
        reviewerConfigurationPending: { $ne: true },
        $or: [
          { currentReviewerEmployeeKey: reviewerKey },
          { eligibleReviewerEmployeeKeys: reviewerKey },
        ],
        currentReviewLevel: assignment.currentReviewLevel,
        reviewStoreKey: assignment.reviewStoreKey,
        $expr: { $eq: [{ $size: { $ifNull: ['$submissionHistory', []] } }, history.length] },
      }, {
        $set: {
          submissionHistory: history,
          draftResponses,
          status: nextStatus,
          currentReviewerEmployeeKey: nextReviewer?.reviewerEmployeeKey ?? null,
          eligibleReviewerEmployeeKeys: nextReviewer
            ? (nextReviewer.eligibleReviewerEmployeeKeys?.length
              ? nextReviewer.eligibleReviewerEmployeeKeys
              : [nextReviewer.reviewerEmployeeKey])
            : [],
          currentReviewLevel: nextLevel,
          reviewStoreKey: nextStore,
          reviewerConfigurationPending: false,
          reviewerExceptionReason: null,
          ...(nextStatus === 'completed' ? {
            completedAt: occurredAt,
            nextRefresherEligibleAt: assessmentResult.outcome === 'Pass' && assignment.ruleSnapshot
              ? addCalendarMonths(occurredAt, assignment.ruleSnapshot.refresherIntervalValue)
              : null,
          } : {}),
        },
      }, { returnDocument: 'after', runValidators: true }).lean()
      if (!updated) {
        response.status(409).json({ error: 'The review changed while you were acting. Refresh the pending review list.' })
        return
      }
      try {
        await writeAudit({
          actorEmployeeKey: request.auth.user.employeeKey,
          subjectEmployeeKey: assignment.employeeKey,
          eventType: body.decision === 'approved' ? 'review_approved' : 'review_returned',
          outcome: 'success',
          reasonCode: `review_${assignment.currentReviewLevel}_${body.decision}`,
          metadata: {
            correctedCount: corrections.length,
            corrections,
          },
          route: request.path,
          permissionKey: REVIEW_PERMISSION,
          scopeType: 'store',
          scopeId: step.storeKey,
        })
      } catch {
        // The decision is already recorded; audit failure must not reverse it.
      }
      if (body.decision === 'returned') {
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:attempt:${latestAttempt.attemptNumber}:returned`,
          type: 'submission_returned',
          title: 'Conversion OJT returned for correction',
          message: 'Your reviewer returned this submission. Review the remarks on your checklist and resubmit it.',
          relatedAssignmentId: assignment._id,
        })
      } else if (updated.status === 'completed') {
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:attempt:${latestAttempt.attemptNumber}:approved`,
          type: 'submission_approved',
          title: 'Conversion OJT approved',
          message: 'Your Conversion OJT review is complete.',
          relatedAssignmentId: assignment._id,
        })
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:attempt:${latestAttempt.attemptNumber}:result`,
          type: 'result_available',
          title: `Conversion OJT result: ${assessmentResult.outcome}`,
          message: `Your approved Conversion OJT result is ${assessmentResult.outcome}.`,
          relatedAssignmentId: assignment._id,
        })
        if (assessmentResult.outcome === 'Pass' && updated.nextRefresherEligibleAt) {
          await createEmployeeNotification({
            employeeKey: assignment.employeeKey,
            eventKey: `assignment:${assignment._id}:refresher-eligible`,
            type: 'refresher_eligible',
            title: 'Refresher eligibility date set',
            message: `Your next refresher may be assigned from ${updated.nextRefresherEligibleAt.toLocaleDateString('en-IN', { timeZone: 'UTC' })}, subject to the active OJT rule.`,
            relatedAssignmentId: assignment._id,
          })
        }
      }
      response.json({ reviewed: true, decision: body.decision, status: updated.status, nextReviewLevel: updated.currentReviewLevel })
    } catch {
      response.status(503).json({ error: 'The checklist review or its employee notification could not be confirmed. Refresh the review and history before retrying.' })
    }
  })

  router.get('/reports/store', authenticate, requirePermission('conversion.review.store'), async (request, response) => {
    try {
      const storeKeys = [...new Set((request.auth.grants || [])
        .filter((grant) => grant.scope.type === 'store' && grant.permissions.includes('conversion.review.store'))
        .map((grant) => grant.scope.id))]
      if (!storeKeys.length) {
        response.status(403).json({ error: 'No store result scope is assigned to this account.' })
        return
      }
      const assignments = await ConversionOjtAssignment.find({
        status: 'completed',
        'submissionHistory.reviewChain.storeKey': { $in: storeKeys },
        submissionHistory: { $elemMatch: { status: 'approved', 'assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
      }).sort({ updatedAt: -1 }).limit(500).lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const employeeKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey))]
      const [templates, users] = await Promise.all([
        ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean(),
        employeeKeys.length ? AppUser.find({ employeeKey: { $in: employeeKeys } }).select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey').lean() : [],
      ])
      response.json({
        items: reportRows(
          assignments,
          new Map(templates.map((template) => [template._id.toString(), template])),
          new Map(users.map((user) => [user.employeeKey, user])),
        ),
      })
    } catch {
      response.status(503).json({ error: 'Store Conversion OJT results are temporarily unavailable.' })
    }
  })

  router.get('/observations/mine', authenticate, requirePermission('conversion.review.store'), async (request, response) => {
    try {
      const storeKeys = [...new Set((request.auth.grants || [])
        .filter((grant) => grant.scope.type === 'store' && grant.permissions.includes('conversion.review.store'))
        .map((grant) => grant.scope.id))]
      if (!storeKeys.length) {
        response.status(403).json({ error: 'No store observation scope is assigned to this account.' })
        return
      }
      const assignments = await ConversionOjtAssignment.find({
        status: 'completed',
        designation: 'associate',
        'submissionHistory.reviewChain.storeKey': { $in: storeKeys },
        submissionHistory: { $elemMatch: { status: 'approved', 'assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
      }).sort({ updatedAt: -1 }).limit(500).lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const employeeKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey))]
      const [templates, users] = await Promise.all([
        ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean(),
        employeeKeys.length ? AppUser.find({ employeeKey: { $in: employeeKeys } }).select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey').lean() : [],
      ])
      response.json({
        items: reportRows(
          assignments,
          new Map(templates.map((template) => [template._id.toString(), template])),
          new Map(users.map((user) => [user.employeeKey, user])),
        ),
      })
    } catch {
      response.status(503).json({ error: 'Associate observation results are temporarily unavailable.' })
    }
  })

  router.get('/reports/organisation', authenticate, requirePermission('training.reports.read.organisation'), async (request, response) => {
    try {
      const reqZone = cleanFilterParam(request.query.zone)
      const reqRegion = cleanFilterParam(request.query.region)
      const reqStore = cleanFilterParam(request.query.store)
      const reqDesignation = cleanFilterParam(request.query.designation)
      const reqOutcome = cleanFilterParam(request.query.outcome)

      const userFilter = {}
      if (reqZone) userFilter.zoneKey = reqZone
      if (reqRegion) userFilter.regionKey = reqRegion
      if (reqStore) userFilter.homeStoreKey = reqStore

      let employeeFilter = null
      if (Object.keys(userFilter).length > 0) {
        const matchedUsers = await AppUser.find(userFilter).select('employeeKey').lean()
        employeeFilter = matchedUsers.map((user) => user.employeeKey)
      }

      const assignmentQuery = {
        status: 'completed',
        submissionHistory: { $elemMatch: { status: 'approved', 'assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
        ...(employeeFilter !== null ? { employeeKey: { $in: employeeFilter } } : {}),
        ...(reqDesignation && ['associate', 'floor_manager'].includes(reqDesignation) ? { designation: reqDesignation } : {}),
      }

      const assignments = await ConversionOjtAssignment.find(assignmentQuery)
        .sort({ updatedAt: -1 })
        .limit(1000)
        .lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const employeeKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey))]
      const [templates, users] = await Promise.all([
        ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean(),
        employeeKeys.length ? AppUser.find({ employeeKey: { $in: employeeKeys } }).select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey').lean() : [],
      ])
      let items = reportRows(
        assignments,
        new Map(templates.map((template) => [template._id.toString(), template])),
        new Map(users.map((user) => [user.employeeKey, user])),
      )
      if (reqOutcome === 'Pass' || reqOutcome === 'Fail') {
        items = items.filter((item) => item.outcome === reqOutcome)
      }
      response.json({ items })
    } catch {
      response.status(503).json({ error: 'Conversion OJT results are temporarily unavailable.' })
    }
  })

  router.get('/reports/scoped', authenticate, async (request, response) => {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      const scopeResult = await resolveScopeFilters({ grants, query: request.query, clickHouseService })
      if (scopeResult.error) {
        response.status(scopeResult.status).json({ error: scopeResult.error })
        return
      }
      const reqDesignation = cleanFilterParam(request.query.designation)
      const reqOutcome = cleanFilterParam(request.query.outcome)
      const scopedUsers = await AppUser.find(scopeResult.userFilter)
        .select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey')
        .lean()
      const userByKey = new Map(scopedUsers.map((user) => [user.employeeKey, user]))
      const assignmentQuery = {
        status: 'completed',
        submissionHistory: { $elemMatch: { status: 'approved', 'assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
        ...(Object.keys(scopeResult.userFilter).length > 0
          ? { employeeKey: { $in: scopedUsers.map((user) => user.employeeKey) } }
          : {}),
        ...(reqDesignation && ['associate', 'floor_manager'].includes(reqDesignation) ? { designation: reqDesignation } : {}),
      }
      const assignments = await ConversionOjtAssignment.find(assignmentQuery)
        .sort({ updatedAt: -1 })
        .limit(1000)
        .lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const missingUserKeys = [...new Set(assignments.map((assignment) => assignment.employeeKey).filter((key) => !userByKey.has(key)))]
      const [templates, extraUsers] = await Promise.all([
        ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean(),
        missingUserKeys.length
          ? AppUser.find({ employeeKey: { $in: missingUserKeys } }).select('employeeKey displayName homeStoreKey homeStoreName regionKey zoneKey').lean()
          : [],
      ])
      for (const user of extraUsers) userByKey.set(user.employeeKey, user)
      let items = reportRows(
        assignments,
        new Map(templates.map((template) => [template._id.toString(), template])),
        userByKey,
      )
      if (reqOutcome === 'Pass' || reqOutcome === 'Fail') {
        items = items.filter((item) => item.outcome === reqOutcome)
      }
      response.json({
        scopeLevel: scopeResult.scopeLevel,
        lockedScope: scopeResult.lockedScope,
        items,
      })
    } catch {
      response.status(503).json({ error: 'Scoped Conversion OJT results are temporarily unavailable.' })
    }
  })

  router.put('/mine/draft', authenticate, requireCsrf, requirePermission('conversion.assignment.submit.self'), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 1
      || !Array.isArray(body.responses) || body.responses.length > 30) {
      response.status(400).json({ error: 'Invalid checklist draft.' })
      return
    }

    try {
      const result = await ownChecklist(request)
      if (result.error) {
        response.status(result.status).json({ error: result.error })
        return
      }
      const { assignment, template } = result
      const itemKeys = new Set([
        ...template.sections.flatMap((section) => section.items.map((item) => item.itemKey)),
        ...template.items.map((item) => item.itemKey),
      ])
      const seen = new Set()
      const responses = []
      for (const entry of body.responses) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)
          || Object.keys(entry).some((key) => !['itemKey', 'rating'].includes(key))
          || typeof entry.itemKey !== 'string' || !itemKeys.has(entry.itemKey) || seen.has(entry.itemKey)
          || (entry.rating !== null && !ratings.has(entry.rating))) {
          response.status(400).json({ error: 'Invalid checklist response.' })
          return
        }
        seen.add(entry.itemKey)
        const previous = assignment.draftResponses.find((response) => response.itemKey === entry.itemKey)
        responses.push({
          itemKey: entry.itemKey,
          rating: entry.rating ?? null,
          remarks: previous?.remarks ?? '',
          remarkedByEmployeeKey: previous?.remarkedByEmployeeKey ?? null,
          remarkedAt: previous?.remarkedAt ?? null,
        })
      }

      const updated = await ConversionOjtAssignment.findOneAndUpdate({
        _id: assignment._id,
        status: { $in: ['assigned', 'in_progress', 'returned'] },
      }, {
        $set: { draftResponses: responses, status: 'in_progress' },
      }, { returnDocument: 'after', runValidators: true }).lean()
      if (!updated) {
        response.status(409).json({ error: 'This checklist can no longer be edited.' })
        return
      }
      response.json({ saved: true, status: updated.status })
    } catch {
      response.status(503).json({ error: 'Checklist draft could not be saved.' })
    }
  })

  router.post('/mine/submit', authenticate, requireCsrf, requirePermission('conversion.assignment.submit.self'), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).length !== 1
      || !Array.isArray(body.responses) || body.responses.length > 30) {
      response.status(400).json({ error: 'Invalid checklist submission.' })
      return
    }

    try {
      const result = await ownChecklist(request)
      if (result.error) {
        response.status(result.status).json({ error: result.error })
        return
      }
      const { assignment, template } = result
      const items = itemList(template)
      const itemByKey = new Map(items.map((item) => [item.itemKey, item]))
      const seen = new Set()
      const invalid = body.responses.some((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)
          || Object.keys(entry).some((key) => !['itemKey', 'rating'].includes(key))
          || typeof entry.itemKey !== 'string' || !itemByKey.has(entry.itemKey)
          || seen.has(entry.itemKey) || !ratings.has(entry.rating)) return true
        seen.add(entry.itemKey)
        return false
      })
      if (invalid) {
        response.status(400).json({ error: 'Submission contains an invalid or duplicate checklist response.' })
        return
      }

      const incompleteObservations = items
        .filter((item) => !seen.has(item.itemKey))
        .map(({ itemKey, originalSerial, wording }) => ({ itemKey, originalSerial, wording }))
      if (incompleteObservations.length) {
        response.status(400).json({
          error: 'Rate every checklist observation before submitting.',
          incompleteObservations,
        })
        return
      }

      const responseByKey = new Map(body.responses.map(({ itemKey, rating }) => [itemKey, rating]))
      const submittedAt = new Date()
      const legacyAttempts = await ConversionOjtSubmission.find({ assignmentId: assignment._id })
        .select('attemptNumber')
        .lean()
      const existingAttempts = assignment.submissionHistory || []
      const maxLegacyAttempt = legacyAttempts.reduce((max, entry) => Math.max(max, entry.attemptNumber || 0), 0)
      const maxEmbeddedAttempt = existingAttempts.reduce((max, entry) => Math.max(max, entry.attemptNumber || 0), 0)
      const attemptNumber = Math.max(maxLegacyAttempt, maxEmbeddedAttempt) + 1
      const routing = await resolveReviewRouting({
        employeeKey: request.auth.user.employeeKey,
        designation: template.designation,
        mockAuthEnabled,
      })
      const isPendingReviewerConfig = routing.status !== 'resolved' || !routing.chain?.length
      const snapshot = items.map((item) => {
        const previous = assignment.draftResponses.find((entry) => entry.itemKey === item.itemKey)
        return {
          itemKey: item.itemKey,
          rating: responseByKey.get(item.itemKey),
          remarks: previous?.remarks ?? '',
        }
      })
      const draftResponses = snapshot.map((entry) => {
        const previous = assignment.draftResponses.find((draft) => draft.itemKey === entry.itemKey)
        return {
          ...entry,
          remarkedByEmployeeKey: previous?.remarkedByEmployeeKey ?? null,
          remarkedAt: previous?.remarkedAt ?? null,
        }
      })
      const nextAttempt = {
        attemptNumber,
        checklistTemplateId: assignment.checklistTemplateId,
        templateVersion: template.version,
        responseSnapshot: snapshot,
        status: 'submitted',
        submittedAt,
        reviews: [],
        reviewChain: isPendingReviewerConfig
          ? []
          : routing.chain.map((step) => ({
            ...step,
            eligibleReviewerEmployeeKeys: routing.eligibleReviewers,
            status: 'pending',
            reviewedAt: null,
          })),
      }
      const updated = await ConversionOjtAssignment.findOneAndUpdate({
        _id: assignment._id,
        employeeKey: request.auth.user.employeeKey,
        designation: template.designation,
        checklistTemplateId: assignment.checklistTemplateId,
        status: { $in: ['assigned', 'in_progress', 'returned'] },
        $expr: {
          $eq: [
            { $size: { $ifNull: ['$submissionHistory', []] } },
            existingAttempts.length,
          ],
        },
      }, {
        $set: {
          status: 'submitted',
          draftResponses,
          currentReviewerEmployeeKey: isPendingReviewerConfig ? null : routing.chain[0].reviewerEmployeeKey,
          eligibleReviewerEmployeeKeys: isPendingReviewerConfig ? [] : routing.eligibleReviewers,
          currentReviewLevel: isPendingReviewerConfig ? 'L1' : routing.chain[0].level,
          reviewStoreKey: routing.storeKey ?? null,
          reviewerConfigurationPending: isPendingReviewerConfig,
          reviewerExceptionReason: isPendingReviewerConfig ? (routing.reasonCode || 'no_eligible_store_reviewer') : null,
        },
        $push: { submissionHistory: nextAttempt },
      }, { returnDocument: 'after', runValidators: true }).lean()

      if (!updated) {
        response.status(409).json({ error: 'This checklist has already been submitted or its status changed. Reload and try again.' })
        return
      }
      if (isPendingReviewerConfig) {
        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
            subjectEmployeeKey: assignment.employeeKey,
            eventType: 'reviewer_routing_unresolved',
            outcome: 'success',
            reasonCode: routing.reasonCode || 'no_eligible_store_reviewer',
            route: request.path,
            scopeType: routing.storeKey ? 'store' : null,
            scopeId: routing.storeKey ?? null,
            metadata: {
              assignmentId: assignment._id.toString(),
              attemptNumber,
              designation: template.designation,
            },
          })
        } catch {
          // Exception flag is already persisted on the submission.
        }
      }
      try {
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:attempt:${attemptNumber}:submitted`,
          type: 'submission_received',
          title: 'Conversion OJT submission received',
          message: isPendingReviewerConfig
            ? 'Your checklist submission was received and is awaiting reviewer configuration by an administrator.'
            : 'Your checklist submission was received and is awaiting reviewer action.',
          relatedAssignmentId: assignment._id,
        })
      } catch {
        response.status(503).json({ error: 'Your checklist was submitted, but its notification could not be confirmed. Check your checklist status before retrying.' })
        return
      }
      response.status(201).json({
        submitted: true,
        status: 'submitted',
        reviewLevel: isPendingReviewerConfig ? 'L1' : routing.chain[0].level,
        reviewerConfigurationPending: isPendingReviewerConfig,
        reviewerExceptionReason: isPendingReviewerConfig ? (routing.reasonCode || 'no_eligible_store_reviewer') : null,
        attemptNumber,
        submittedAt,
      })
    } catch (error) {
      response.status(503).json({ error: 'Checklist submission could not be completed. Your saved draft is unchanged.' })
    }
  })

  return router
}

export function createConversionDashboardRouter({
  mockAuthEnabled,
  idleMs,
  secureCookies = false,
  clickHouseService = null,
}) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs, secureCookies })

  router.get('/filters', authenticate, async (request, response) => {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      const scopeResult = await resolveScopeFilters({ grants, query: request.query, clickHouseService })
      if (scopeResult.error) {
        response.status(scopeResult.status).json({ error: scopeResult.error })
        return
      }

      const { scopeLevel, lockedScope, effectiveZone, effectiveRegion, allowedIds } = scopeResult
      let zones = []
      let regions = []
      let stores = []

      if (clickHouseService?.employeeDirectory) {
        if (scopeLevel === 'organisation') {
          const zRes = await clickHouseService.employeeDirectory.listZones()
          if (zRes.status === 'ok') zones = zRes.zones
          const rRes = await clickHouseService.employeeDirectory.listRegions(effectiveZone)
          if (rRes.status === 'ok') regions = rRes.regions
          const sRes = await clickHouseService.employeeDirectory.listStores({ zone: effectiveZone, region: effectiveRegion })
          if (sRes.status === 'ok') stores = sRes.stores
        } else if (scopeLevel === 'zone') {
          zones = allowedIds
          const targetZone = effectiveZone || allowedIds[0]
          const rRes = await clickHouseService.employeeDirectory.listRegions(targetZone)
          if (rRes.status === 'ok') regions = rRes.regions
          const sRes = await clickHouseService.employeeDirectory.listStores({ zone: targetZone, region: effectiveRegion })
          if (sRes.status === 'ok') stores = sRes.stores
        } else if (scopeLevel === 'region') {
          regions = allowedIds
          const targetRegion = effectiveRegion || allowedIds[0]
          const sRes = await clickHouseService.employeeDirectory.listStores({ region: targetRegion })
          if (sRes.status === 'ok') stores = sRes.stores
        } else if (scopeLevel === 'store') {
          const sRes = await clickHouseService.employeeDirectory.listStores({})
          if (sRes.status === 'ok') {
            const allowedSet = new Set(allowedIds)
            stores = sRes.stores.filter((store) => allowedSet.has(store.storeCode))
          }
        }
      }

      if (!zones.length && !regions.length && !stores.length) {
        const baseFilter = scopeLevel === 'zone'
          ? { zoneKey: { $in: allowedIds } }
          : scopeLevel === 'region'
            ? { regionKey: { $in: allowedIds } }
            : scopeLevel === 'store'
              ? { homeStoreKey: { $in: allowedIds } }
              : {}
        const users = await AppUser.find(baseFilter).select('zoneKey regionKey homeStoreKey homeStoreName').lean()
        if (scopeLevel === 'organisation') {
          zones = [...new Set(users.map((user) => user.zoneKey).filter(Boolean))].sort()
        } else if (scopeLevel === 'zone') {
          zones = allowedIds
        }
        if (scopeLevel === 'organisation' || scopeLevel === 'zone') {
          const regionSource = effectiveZone ? users.filter((user) => user.zoneKey === effectiveZone) : users
          regions = [...new Set(regionSource.map((user) => user.regionKey).filter(Boolean))].sort()
        } else if (scopeLevel === 'region') {
          regions = allowedIds
        }
        const storeSource = users.filter((user) => (
          (!effectiveZone || user.zoneKey === effectiveZone)
          && (!effectiveRegion || user.regionKey === effectiveRegion)
        ))
        const storeMap = new Map()
        for (const user of storeSource) {
          if (user.homeStoreKey && !storeMap.has(user.homeStoreKey)) {
            storeMap.set(user.homeStoreKey, { storeCode: user.homeStoreKey, storeName: user.homeStoreName || '' })
          }
        }
        if (scopeLevel === 'store') {
          for (const storeCode of allowedIds) {
            if (!storeMap.has(storeCode)) storeMap.set(storeCode, { storeCode, storeName: '' })
          }
        }
        stores = [...storeMap.values()].sort((a, b) => a.storeCode.localeCompare(b.storeCode))
      }

      response.json({
        scopeLevel,
        lockedScope,
        zones,
        regions,
        stores,
      })
    } catch {
      response.status(503).json({ error: 'Unable to load scope filters.' })
    }
  })

  router.get('/kpis', authenticate, async (request, response) => {
    try {
      const grants = await effectiveGrants(request.auth.user.employeeKey)
      const scopeResult = await resolveScopeFilters({ grants, query: request.query, clickHouseService })
      if (scopeResult.error) {
        response.status(scopeResult.status).json({ error: scopeResult.error })
        return
      }

      const scopedUsers = await AppUser.find(scopeResult.userFilter)
        .select('employeeKey displayName designation homeStoreKey homeStoreName regionKey zoneKey status')
        .lean()
      const userByKey = new Map(scopedUsers.map((u) => [u.employeeKey, u]))
      const assignmentQuery = Object.keys(scopeResult.userFilter).length > 0
        ? { employeeKey: { $in: scopedUsers.map((u) => u.employeeKey) } }
        : {}
      if (typeof request.query.designation === 'string' && ['associate', 'floor_manager'].includes(request.query.designation)) {
        assignmentQuery.designation = request.query.designation
      }
      if (typeof request.query.status === 'string' && request.query.status.trim()) {
        assignmentQuery.status = request.query.status.trim()
      }

      const assignments = await ConversionOjtAssignment.find(assignmentQuery)
        .select('employeeKey designation status dueAt assignedAt reviewStoreKey reviewerConfigurationPending reviewerExceptionReason cycleId submissionHistory.assessmentResult submissionHistory.submittedAt')
        .sort({ updatedAt: -1 })
        .lean()

      const missingUserKeys = [...new Set(assignments.map((a) => a.employeeKey).filter((key) => !userByKey.has(key)))]
      if (missingUserKeys.length) {
        const extraUsers = await AppUser.find({ employeeKey: { $in: missingUserKeys } })
          .select('employeeKey displayName designation homeStoreKey homeStoreName regionKey zoneKey status')
          .lean()
        for (const u of extraUsers) userByKey.set(u.employeeKey, u)
      }

      const now = new Date()
      const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
      const counts = {
        assigned: 0,
        in_progress: 0,
        submitted: 0,
        returned: 0,
        approved: 0,
        completed: 0,
        overdue: 0,
        dueSoon: 0,
        pass: 0,
        fail: 0,
        reviewerConfigurationPending: 0,
      }
      let scoreSum = 0
      let scoreCount = 0
      const byDesignation = {
        associate: { assigned: 0, completed: 0, pass: 0, fail: 0 },
        floor_manager: { assigned: 0, completed: 0, pass: 0, fail: 0 },
      }
      const byStore = new Map()

      for (const a of assignments) {
        const st = a.status || 'assigned'
        if (counts[st] !== undefined) counts[st] += 1
        if (st === 'submitted' && a.reviewerConfigurationPending) counts.reviewerConfigurationPending += 1
        const isDone = st === 'approved' || st === 'completed'
        const due = a.dueAt ? new Date(a.dueAt) : null
        const isOverdue = Boolean(due && due < now && !isDone)
        const isDueSoon = Boolean(due && due >= now && due <= threeDaysFromNow && !isDone)
        if (isOverdue) counts.overdue += 1
        if (isDueSoon) counts.dueSoon += 1

        const des = a.designation === 'floor_manager' ? 'floor_manager' : 'associate'
        byDesignation[des].assigned += 1
        if (isDone) byDesignation[des].completed += 1

        const latest = a.submissionHistory?.[a.submissionHistory.length - 1]
        const outcome = latest?.assessmentResult?.outcome
        const pct = latest?.assessmentResult?.percentage
        if (isDone && outcome === 'Pass') { counts.pass += 1; byDesignation[des].pass += 1 }
        if (isDone && outcome === 'Fail') { counts.fail += 1; byDesignation[des].fail += 1 }
        if (isDone && typeof pct === 'number') { scoreSum += pct; scoreCount += 1 }

        const u = userByKey.get(a.employeeKey)
        const storeKey = u?.homeStoreKey || a.reviewStoreKey || 'UNASSIGNED'
        if (!byStore.has(storeKey)) {
          byStore.set(storeKey, {
            storeKey,
            storeName: u?.homeStoreName || '',
            regionKey: u?.regionKey || '',
            zoneKey: u?.zoneKey || '',
            assigned: 0,
            completed: 0,
            pendingApproval: 0,
            reviewerConfigurationPending: 0,
            overdue: 0,
            pass: 0,
            fail: 0,
          })
        }
        const s = byStore.get(storeKey)
        s.assigned += 1
        if (isDone) s.completed += 1
        if (st === 'submitted') s.pendingApproval += 1
        if (st === 'submitted' && a.reviewerConfigurationPending) s.reviewerConfigurationPending += 1
        if (isOverdue) s.overdue += 1
        if (isDone && outcome === 'Pass') s.pass += 1
        if (isDone && outcome === 'Fail') s.fail += 1
      }

      const totalAssigned = assignments.length
      const completedTotal = counts.approved + counts.completed
      const finalizedTotal = counts.pass + counts.fail
      response.json({
        scopeLevel: scopeResult.scopeLevel,
        lockedScope: scopeResult.lockedScope,
        eligibleEmployees: scopedUsers.filter((u) => u.status === 'active').length,
        totalAssigned,
        completionRate: totalAssigned > 0 ? Number(((completedTotal / totalAssigned) * 100).toFixed(1)) : 0,
        passRate: finalizedTotal > 0 ? Number(((counts.pass / finalizedTotal) * 100).toFixed(1)) : 0,
        failRate: finalizedTotal > 0 ? Number(((counts.fail / finalizedTotal) * 100).toFixed(1)) : 0,
        averageScore: scoreCount > 0 ? Number((scoreSum / scoreCount).toFixed(1)) : 0,
        counts: { ...counts, completedTotal, pendingApprovals: counts.submitted },
        byDesignation,
        stores: Array.from(byStore.values()).map((s) => ({
          ...s,
          completionRate: s.assigned > 0 ? Number(((s.completed / s.assigned) * 100).toFixed(1)) : 0,
          passRate: (s.pass + s.fail) > 0 ? Number(((s.pass / (s.pass + s.fail)) * 100).toFixed(1)) : 0,
        })),
        recentAssignments: assignments.slice(0, 20).map((a) => {
          const u = userByKey.get(a.employeeKey)
          const latest = a.submissionHistory?.[a.submissionHistory.length - 1]
          return {
            assignmentId: a._id.toString(),
            employeeKey: a.employeeKey,
            displayName: u?.displayName || a.employeeKey,
            designation: a.designation,
            storeKey: u?.homeStoreKey || a.reviewStoreKey || 'UNASSIGNED',
            storeName: u?.homeStoreName || '',
            regionKey: u?.regionKey || '',
            zoneKey: u?.zoneKey || '',
            status: a.status,
            dueAt: a.dueAt ?? null,
            dueDate: a.dueAt ?? null,
            reviewerConfigurationPending: Boolean(a.reviewerConfigurationPending),
            reviewerExceptionReason: a.reviewerExceptionReason || null,
            outcome: latest?.assessmentResult?.outcome || null,
            percentage: latest?.assessmentResult?.percentage ?? null,
          }
        }),
      })
    } catch {
      response.status(503).json({ error: 'Unable to load dashboard KPIs.' })
    }
  })

  return router
}
