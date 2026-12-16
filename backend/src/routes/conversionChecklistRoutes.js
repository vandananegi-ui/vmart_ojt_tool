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
  if (!items.length || responseByKey.size !== items.length || items.some((item) => !responseByKey.has(item.itemKey))) return null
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

function reportRows(assignments, templateById) {
  return assignments.flatMap((assignment) => {
    const attempt = assignment.submissionHistory?.at(-1)
    const template = templateById.get(assignment.checklistTemplateId.toString())
    const outcome = attempt?.assessmentResult?.outcome
    if (assignment.status !== 'completed' || attempt?.status !== 'approved' || !['Pass', 'Fail'].includes(outcome)) return []
    return [{
      employeeKey: assignment.employeeKey,
      designation: assignment.designation,
      storeKey: attempt.reviewChain?.[0]?.storeKey ?? null,
      templateTitle: assignment.checklistSnapshot?.title ?? template?.title ?? 'Conversion OJT',
      attemptNumber: attempt.attemptNumber,
      outcome,
      completedAt: attempt.reviews?.at(-1)?.occurredAt ?? attempt.submittedAt,
    }]
  })
}

export function createConversionChecklistRouter({ mockAuthEnabled, idleMs, secureCookies = false }) {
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
    try {
      if (mockAuthEnabled) await routeLegacyMockSubmissions()
      const assignments = await ConversionOjtAssignment.find({
        status: 'submitted',
        currentReviewerEmployeeKey: request.auth.user.employeeKey,
        ...(queue ? { designation: queue.designation, currentReviewLevel: queue.currentReviewLevel } : {}),
      }).sort({ updatedAt: 1 }).limit(100).lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } })
        .select('designation title sections items')
        .lean()
      const templateById = new Map(templates.map((template) => [template._id.toString(), template]))
      const items = assignments.flatMap((assignment) => {
        const attempt = assignment.submissionHistory?.at(-1)
        const template = assignment.checklistSnapshot || templateById.get(assignment.checklistTemplateId.toString())
        if (!attempt || attempt.status !== 'submitted' || !template) return []
        const wordingByKey = new Map(itemList(template).map((item) => [item.itemKey, item.wording]))
        return [{
          assignmentId: assignment._id,
          employeeKey: assignment.employeeKey,
          designation: assignment.designation,
          reviewLevel: assignment.currentReviewLevel,
          storeKey: assignment.reviewStoreKey,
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
      || Object.keys(body).some((key) => !['decision', 'comment', 'remarks'].includes(key))
      || !['approved', 'returned'].includes(body.decision)
      || (body.comment !== undefined && (typeof body.comment !== 'string' || body.comment.trim().length > 500))
      || (body.remarks !== undefined && (!Array.isArray(body.remarks) || body.remarks.length > 30))
      || (body.decision === 'returned' && (!body.comment || !body.comment.trim()))) {
      response.status(400).json({ error: 'Provide a valid review decision, item remarks, and a return comment when returning.' })
      return
    }

    try {
      const assignment = await ConversionOjtAssignment.findOne({
        _id: assignmentId,
        status: 'submitted',
        currentReviewerEmployeeKey: request.auth.user.employeeKey,
      }).lean()
      if (!assignment) {
        response.status(404).json({ error: 'No pending review was found for this account.' })
        return
      }
      if (assignment.employeeKey === request.auth.user.employeeKey) {
        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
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

      const history = assignment.submissionHistory || []
      const latestAttempt = history.at(-1)
      if (!latestAttempt || latestAttempt.status !== 'submitted') {
        response.status(409).json({ error: 'This submission is no longer awaiting review.' })
        return
      }
      const responseKeys = new Set(latestAttempt.responseSnapshot.map((entry) => entry.itemKey))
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
        employeeKey: request.auth.user.employeeKey,
      })
      if (!step) {
        response.status(409).json({ error: 'This review step is no longer pending.' })
        return
      }

      const occurredAt = new Date()
      const remarkByItemKey = new Map((body.remarks || []).map((entry) => [entry.itemKey, entry.comment.trim()]))
      for (const observation of latestAttempt.responseSnapshot) {
        const comment = remarkByItemKey.get(observation.itemKey)
        if (!comment) continue
        observation.reviewerRemarks ||= []
        observation.reviewerRemarks.push({
          level: assignment.currentReviewLevel,
          reviewerEmployeeKey: request.auth.user.employeeKey,
          comment,
          occurredAt,
        })
      }
      step.status = body.decision
      step.reviewedAt = occurredAt
      latestAttempt.reviews.push({
        decision: body.decision,
        reviewerEmployeeKey: request.auth.user.employeeKey,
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
        currentReviewerEmployeeKey: request.auth.user.employeeKey,
        currentReviewLevel: assignment.currentReviewLevel,
        reviewStoreKey: assignment.reviewStoreKey,
        $expr: { $eq: [{ $size: { $ifNull: ['$submissionHistory', []] } }, history.length] },
      }, {
        $set: {
          submissionHistory: history,
          draftResponses,
          status: nextStatus,
          currentReviewerEmployeeKey: nextReviewer?.reviewerEmployeeKey ?? null,
          currentReviewLevel: nextLevel,
          reviewStoreKey: nextStore,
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
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean()
      response.json({ items: reportRows(assignments, new Map(templates.map((template) => [template._id.toString(), template]))) })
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
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean()
      response.json({ items: reportRows(assignments, new Map(templates.map((template) => [template._id.toString(), template]))) })
    } catch {
      response.status(503).json({ error: 'Associate observation results are temporarily unavailable.' })
    }
  })

  router.get('/reports/organisation', authenticate, requirePermission('training.reports.read.organisation'), async (_request, response) => {
    try {
      const assignments = await ConversionOjtAssignment.find({
        status: 'completed',
        submissionHistory: { $elemMatch: { status: 'approved', 'assessmentResult.outcome': { $in: ['Pass', 'Fail'] } } },
      }).sort({ updatedAt: -1 }).limit(1000).lean()
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } }).select('title').lean()
      response.json({ items: reportRows(assignments, new Map(templates.map((template) => [template._id.toString(), template]))) })
    } catch {
      response.status(503).json({ error: 'Conversion OJT results are temporarily unavailable.' })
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
      const reviewChain = await resolveReviewChain({
        employeeKey: request.auth.user.employeeKey,
        designation: template.designation,
        mockAuthEnabled,
      })
      if (!reviewChain?.length) {
        response.status(503).json({ error: 'The required reviewer mapping is not configured. Your saved draft is unchanged; contact your administrator before submitting.' })
        return
      }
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
        reviewChain: reviewChain.map((step) => ({ ...step, status: 'pending', reviewedAt: null })),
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
          currentReviewerEmployeeKey: reviewChain[0].reviewerEmployeeKey,
          currentReviewLevel: reviewChain[0].level,
          reviewStoreKey: reviewChain[0].storeKey,
        },
        $push: { submissionHistory: nextAttempt },
      }, { returnDocument: 'after', runValidators: true }).lean()

      if (!updated) {
        response.status(409).json({ error: 'This checklist has already been submitted or its status changed. Reload and try again.' })
        return
      }
      try {
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:attempt:${attemptNumber}:submitted`,
          type: 'submission_received',
          title: 'Conversion OJT submission received',
          message: 'Your checklist submission was received and is awaiting reviewer action.',
          relatedAssignmentId: assignment._id,
        })
      } catch {
        response.status(503).json({ error: 'Your checklist was submitted, but its notification could not be confirmed. Check your checklist status before retrying.' })
        return
      }
      response.status(201).json({ submitted: true, status: 'submitted', reviewLevel: reviewChain[0].level, attemptNumber, submittedAt })
    } catch (error) {
      response.status(503).json({ error: 'Checklist submission could not be completed. Your saved draft is unchanged.' })
    }
  })

  return router
}
