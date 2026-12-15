import { Router } from 'express'
import mongoose from 'mongoose'
import AppUser from '../models/AppUser.js'
import ConversionChecklistTemplate from '../models/ConversionChecklistTemplate.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import EmployeeNotification from '../models/EmployeeNotification.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { requirePermission } from '../security/authorization.js'

const ACTIVE_ASSIGNMENT_STATUSES = ['assigned', 'in_progress', 'submitted', 'returned']

function assignmentTitle(assignment, templateById) {
  return assignment.checklistSnapshot?.title
    || templateById.get(assignment.checklistTemplateId.toString())?.title
    || 'Conversion OJT'
}

function assignmentHistoryItem(assignment, templateById) {
  const attempts = assignment.submissionHistory || []
  const latestAttempt = attempts.at(-1)
  return {
    id: assignment._id,
    title: assignmentTitle(assignment, templateById),
    designation: assignment.designation,
    assignmentType: assignment.assignmentType || 'initial',
    cycleId: assignment.cycleId ?? null,
    assignedAt: assignment.assignedAt,
    dueAt: assignment.dueAt ?? null,
    status: assignment.status,
    completedAt: assignment.completedAt ?? null,
    nextRefresherEligibleAt: assignment.nextRefresherEligibleAt ?? null,
    checklist: assignment.checklistSnapshot ?? null,
    attempts: attempts.map((attempt) => ({
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      submittedAt: attempt.submittedAt,
      assessmentResult: attempt.assessmentResult ?? null,
      responseSnapshot: attempt.responseSnapshot,
      reviews: attempt.reviews,
      reviewChain: attempt.reviewChain,
    })),
    latestResult: latestAttempt?.assessmentResult ?? null,
    reviewLevel: assignment.currentReviewLevel ?? null,
  }
}

export function createConversionWorkspaceRouter({ mockAuthEnabled, idleMs, secureCookies = false }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs, secureCookies })
  const readSelf = requirePermission('conversion.assignment.read.self')
  const updateSelf = requirePermission('conversion.assignment.submit.self')

  router.get('/dashboard', authenticate, readSelf, async (request, response) => {
    try {
      const employeeKey = request.auth.user.employeeKey
      const now = new Date()
      const [employee, current, latestAssignment, lastSuccessful, latestCompleted, completedCycles, pendingAssignments, unreadNotifications] = await Promise.all([
        AppUser.findOne({ employeeKey, status: 'active' }).select('employeeKey displayName designation').lean(),
        ConversionOjtAssignment.findOne({ employeeKey, status: { $in: ACTIVE_ASSIGNMENT_STATUSES } }).sort({ assignedAt: -1, _id: -1 }).lean(),
        ConversionOjtAssignment.findOne({ employeeKey }).sort({ assignedAt: -1, _id: -1 }).select('_id').lean(),
        ConversionOjtAssignment.aggregate([
          { $match: { employeeKey, status: 'completed' } },
          { $addFields: { latestAttempt: { $arrayElemAt: ['$submissionHistory', -1] } } },
          { $match: { 'latestAttempt.status': 'approved', 'latestAttempt.assessmentResult.outcome': 'Pass' } },
          { $sort: { assignedAt: -1, _id: -1 } },
          { $limit: 1 },
          { $project: { _id: 1, completedAt: 1, updatedAt: 1, nextRefresherEligibleAt: 1 } },
        ]).then((results) => results[0] ?? null),
        ConversionOjtAssignment.findOne({ employeeKey, status: 'completed' }).sort({ assignedAt: -1, _id: -1 }).lean(),
        ConversionOjtAssignment.countDocuments({ employeeKey, status: 'completed' }),
        ConversionOjtAssignment.countDocuments({ employeeKey, status: { $in: ACTIVE_ASSIGNMENT_STATUSES } }),
        EmployeeNotification.countDocuments({ employeeKey, readAt: null }),
      ])
      if (!employee) {
        response.status(403).json({ error: 'Your employee account is unavailable.' })
        return
      }

      const currentTemplate = current?.checklistSnapshot
        ? null
        : current ? await ConversionChecklistTemplate.findById(current.checklistTemplateId).select('sections items').lean() : null
      const currentItems = current?.checklistSnapshot
        ? [...(current.checklistSnapshot.sections || []).flatMap((section) => section.items), ...(current.checklistSnapshot.items || [])]
        : [...(currentTemplate?.sections || []).flatMap((section) => section.items), ...(currentTemplate?.items || [])]
      const ratedKeys = new Set((current?.draftResponses || []).filter((entry) => entry.rating).map((entry) => entry.itemKey))
      const ratedCount = currentItems.filter((item) => ratedKeys.has(item.itemKey)).length
      const dueAt = current?.dueAt ?? null
      const refresherEligibleAt = lastSuccessful
        && latestAssignment?._id.toString() === lastSuccessful._id.toString()
        ? lastSuccessful.nextRefresherEligibleAt ?? null
        : null

      response.json({
        employee: {
          employeeKey: employee.employeeKey,
          displayName: employee.displayName,
          designation: employee.designation,
        },
        currentAssignment: current ? {
          id: current._id,
          title: assignmentTitle(current, new Map()),
          assignmentType: current.assignmentType || 'initial',
          status: current.status,
          assignedAt: current.assignedAt,
          dueAt,
          daysRemaining: dueAt ? Math.ceil((dueAt.getTime() - now.getTime()) / 86400000) : null,
          overdue: Boolean(dueAt && dueAt < now && current.status !== 'submitted'),
          completionPercentage: currentItems.length ? Math.round((ratedCount / currentItems.length) * 100) : 0,
          reviewLevel: current.currentReviewLevel ?? null,
          latestResult: current.submissionHistory?.at(-1)?.assessmentResult ?? null,
        } : null,
        latestResult: latestCompleted?.submissionHistory?.at(-1)?.assessmentResult ?? null,
        lastSuccessfulCompletionAt: lastSuccessful?.completedAt
          || lastSuccessful?.submissionHistory?.at(-1)?.reviews?.at(-1)?.occurredAt
          || null,
        nextRefresherEligibleAt: refresherEligibleAt,
        completedCycles,
        pendingAssignments,
        unreadNotifications,
      })
    } catch {
      response.status(503).json({ error: 'Employee OJT dashboard is temporarily unavailable.' })
    }
  })

  router.get('/history', authenticate, readSelf, async (request, response) => {
    const page = request.query.page === undefined ? 1 : Number(request.query.page)
    if (!Number.isInteger(page) || page < 1 || page > 1000) {
      response.status(400).json({ error: 'Page must be a positive integer.' })
      return
    }
    try {
      const employeeKey = request.auth.user.employeeKey
      const [assignments, total] = await Promise.all([
        ConversionOjtAssignment.find({ employeeKey })
          .sort({ assignedAt: -1, _id: -1 })
          .skip((page - 1) * 25)
          .limit(25)
          .lean(),
        ConversionOjtAssignment.countDocuments({ employeeKey }),
      ])
      const templateIds = [...new Set(assignments.map((assignment) => assignment.checklistTemplateId.toString()))]
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } })
        .select('title')
        .lean()
      const templateById = new Map(templates.map((template) => [template._id.toString(), template]))
      response.json({
        assignments: assignments.map((assignment) => assignmentHistoryItem(assignment, templateById)),
        page,
        limit: 25,
        total,
        totalPages: Math.ceil(total / 25),
      })
    } catch {
      response.status(503).json({ error: 'Your Conversion OJT history is temporarily unavailable.' })
    }
  })

  router.get('/notifications', authenticate, readSelf, async (request, response) => {
    const page = request.query.page === undefined ? 1 : Number(request.query.page)
    if (!Number.isInteger(page) || page < 1 || page > 1000) {
      response.status(400).json({ error: 'Page must be a positive integer.' })
      return
    }
    try {
      const employeeKey = request.auth.user.employeeKey
      const [notifications, unreadCount, total] = await Promise.all([
        EmployeeNotification.find({ employeeKey })
          .sort({ createdAt: -1, _id: -1 })
          .skip((page - 1) * 25)
          .limit(25)
          .select('type title message relatedAssignmentId createdAt readAt')
          .lean(),
        EmployeeNotification.countDocuments({ employeeKey, readAt: null }),
        EmployeeNotification.countDocuments({ employeeKey }),
      ])
      response.json({ notifications, unreadCount, page, limit: 25, total, totalPages: Math.ceil(total / 25) })
    } catch {
      response.status(503).json({ error: 'Your notifications are temporarily unavailable.' })
    }
  })

  router.put('/notifications/:notificationId/read', authenticate, requireCsrf, updateSelf, async (request, response) => {
    const { notificationId } = request.params
    if (!mongoose.isValidObjectId(notificationId)) {
      response.status(400).json({ error: 'Notification identifier is invalid.' })
      return
    }
    try {
      const notification = await EmployeeNotification.findOneAndUpdate(
        { _id: notificationId, employeeKey: request.auth.user.employeeKey, readAt: null },
        { $set: { readAt: new Date() } },
        { returnDocument: 'after' },
      ).select('_id readAt').lean()
      if (!notification) {
        const existing = await EmployeeNotification.exists({
          _id: notificationId,
          employeeKey: request.auth.user.employeeKey,
        })
        response.status(existing ? 200 : 404).json(existing
          ? { read: true }
          : { error: 'Notification was not found for this account.' })
        return
      }
      response.json({ read: true, readAt: notification.readAt })
    } catch {
      response.status(503).json({ error: 'The notification could not be marked as read.' })
    }
  })

  return router
}
