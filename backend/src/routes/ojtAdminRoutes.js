import { Router } from 'express'
import mongoose from 'mongoose'
import AppUser from '../models/AppUser.js'
import ConversionChecklistTemplate from '../models/ConversionChecklistTemplate.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import ConversionOjtRuleTemplate from '../models/ConversionOjtRuleTemplate.js'
import { requireAuthentication, requireCsrf } from '../security/authentication.js'
import { requirePermission } from '../security/authorization.js'
import { writeAudit } from '../security/audit.js'
import {
  createEmployeeNotification,
  createOjtAssignment,
  OjtConfigurationError,
  processDueAssignmentNotifications,
  processDueRefreshers,
} from '../services/ojtAssignmentService.js'

const ADMIN_PERMISSION = 'platform.role_assignment.manage'
const DESIGNATIONS = new Set(['associate', 'floor_manager'])
const STATUSES = new Set(['assigned', 'in_progress', 'submitted', 'returned', 'completed'])

function escapedRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function assignmentSummary(assignment, user) {
  const latestAttempt = assignment.submissionHistory?.at(-1)
  const overdue = assignment.dueAt
    ? assignment.dueAt < new Date() && ['assigned', 'in_progress', 'returned'].includes(assignment.status)
    : false
  return {
    id: assignment._id,
    employeeKey: assignment.employeeKey,
    employeeName: user?.displayName ?? null,
    designation: assignment.designation,
    assignmentType: assignment.assignmentType || 'initial',
    cycleId: assignment.cycleId ?? null,
    status: assignment.status,
    assignedAt: assignment.assignedAt,
    dueAt: assignment.dueAt ?? null,
    overdue,
    completedAt: assignment.completedAt ?? null,
    nextRefresherEligibleAt: assignment.nextRefresherEligibleAt ?? null,
    checklist: assignment.checklistSnapshot
      ? { title: assignment.checklistSnapshot.title, version: assignment.checklistSnapshot.version }
      : null,
    rule: assignment.ruleSnapshot
      ? { name: assignment.ruleSnapshot.ruleName, version: assignment.ruleSnapshot.version }
      : null,
    result: latestAttempt?.assessmentResult?.outcome ?? null,
    reviewLevel: assignment.currentReviewLevel ?? null,
  }
}

export function createOjtAdminRouter({ mockAuthEnabled, idleMs, secureCookies = false }) {
  const router = Router()
  const authenticate = requireAuthentication({ enabled: mockAuthEnabled, idleMs, secureCookies })

  router.get('/rules', authenticate, requirePermission(ADMIN_PERMISSION), async (_request, response) => {
    try {
      const rules = await ConversionOjtRuleTemplate.find({})
        .sort({ designation: 1, version: -1 })
        .lean()
      const templateIds = [...new Set(rules.map((rule) => rule.checklistTemplateId.toString()))]
      const templates = await ConversionChecklistTemplate.find({ _id: { $in: templateIds } })
        .select('title code version status')
        .lean()
      const templateById = new Map(templates.map((template) => [template._id.toString(), template]))
      response.json({ rules: rules.map((rule) => ({
        ...rule,
        checklist: templateById.get(rule.checklistTemplateId.toString()) ?? null,
      })) })
    } catch {
      response.status(503).json({ error: 'OJT rule configuration is temporarily unavailable.' })
    }
  })

  router.put('/rules/:ruleId/status', authenticate, requireCsrf, requirePermission(ADMIN_PERMISSION), async (request, response) => {
    const { ruleId } = request.params
    const { active } = request.body || {}
    if (!mongoose.isValidObjectId(ruleId) || typeof active !== 'boolean'
      || Object.keys(request.body || {}).some((key) => key !== 'active')) {
      response.status(400).json({ error: 'Provide a valid rule identifier and active status.' })
      return
    }
    try {
      const current = await ConversionOjtRuleTemplate.findById(ruleId).lean()
      if (!current) {
        response.status(404).json({ error: 'OJT rule was not found.' })
        return
      }
      if (active && !current.active) {
        const conflict = await ConversionOjtRuleTemplate.exists({
          designation: current.designation,
          active: true,
          _id: { $ne: current._id },
        })
        if (conflict) {
          response.status(409).json({ error: 'Deactivate the current active rule for this designation before activating another.' })
          return
        }
      }
      const updated = await ConversionOjtRuleTemplate.findOneAndUpdate(
        { _id: current._id, active: current.active },
        { $set: { active, updatedBy: request.auth.user.employeeKey } },
        { returnDocument: 'after', runValidators: true },
      ).lean()
      if (!updated) {
        response.status(409).json({ error: 'The rule changed while you were acting. Refresh the configuration.' })
        return
      }
      if (current.active !== active) {
        try {
          await writeAudit({
            actorEmployeeKey: request.auth.user.employeeKey,
            eventType: 'ojt_rule_status_changed',
            outcome: 'success',
            reasonCode: active ? 'ojt_rule_activated' : 'ojt_rule_deactivated',
            route: request.path,
          })
        } catch {
          response.status(503).json({ error: 'The rule status changed, but its audit record could not be confirmed. Refresh the configuration before retrying.' })
          return
        }
      }
      response.json({ rule: updated })
    } catch (error) {
      if (error?.code === 11000) {
        response.status(409).json({ error: 'Another active rule already exists for this designation.' })
        return
      }
      response.status(503).json({ error: 'OJT rule status could not be updated.' })
    }
  })

  router.get('/checklists', authenticate, requirePermission(ADMIN_PERMISSION), async (_request, response) => {
    try {
      const templates = await ConversionChecklistTemplate.find({})
        .select('code designation version status effectiveFrom effectiveTo title sourceSheet sections items')
        .sort({ designation: 1, version: -1 })
        .lean()
      response.json({ templates })
    } catch {
      response.status(503).json({ error: 'OJT checklist configuration is temporarily unavailable.' })
    }
  })

  router.get('/assignments', authenticate, requirePermission(ADMIN_PERMISSION), async (request, response) => {
    const { designation, status, search = '' } = request.query
    const page = request.query.page === undefined ? 1 : Number(request.query.page)
    const limitValue = request.query.limit === undefined ? 50 : Number(request.query.limit)
    if ((designation !== undefined && !DESIGNATIONS.has(designation))
      || (status !== undefined && !STATUSES.has(status))
      || typeof search !== 'string'
      || search.length > 120
      || !Number.isInteger(page)
      || page < 1
      || page > 1000
      || !Number.isInteger(limitValue)
      || limitValue < 1
      || limitValue > 100) {
      response.status(400).json({ error: 'Invalid assignment filter or limit.' })
      return
    }

    try {
      const query = {}
      if (designation) query.designation = designation
      if (status) query.status = status
      if (search.trim()) {
        const pattern = new RegExp(escapedRegex(search.trim()), 'i')
        const users = await AppUser.find({
          $or: [{ employeeKey: pattern }, { displayName: pattern }],
        }).select('employeeKey').limit(200).lean()
        const employeeKeys = users.map((user) => user.employeeKey)
        if (!employeeKeys.length) {
          response.json({ assignments: [], page, limit: limitValue, total: 0, totalPages: 0 })
          return
        }
        query.employeeKey = { $in: employeeKeys }
      }

      const [assignments, total] = await Promise.all([
        ConversionOjtAssignment.find(query)
          .sort({ assignedAt: -1, _id: -1 })
          .skip((page - 1) * limitValue)
          .limit(limitValue)
          .lean(),
        ConversionOjtAssignment.countDocuments(query),
      ])
      const users = await AppUser.find({ employeeKey: { $in: assignments.map((entry) => entry.employeeKey) } })
        .select('employeeKey displayName')
        .lean()
      const userByKey = new Map(users.map((user) => [user.employeeKey, user]))
      response.json({
        assignments: assignments.map((assignment) => assignmentSummary(assignment, userByKey.get(assignment.employeeKey))),
        page,
        limit: limitValue,
        total,
        totalPages: Math.ceil(total / limitValue),
      })
    } catch {
      response.status(503).json({ error: 'OJT assignments are temporarily unavailable.' })
    }
  })

  router.post('/assignments', authenticate, requireCsrf, requirePermission(ADMIN_PERMISSION), async (request, response) => {
    const body = request.body
    const requestedType = body?.assignmentType ?? 'initial'
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !['employeeKey', 'assignmentType', 'previousAssignmentId'].includes(key))
      || typeof body.employeeKey !== 'string'
      || !/^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/.test(body.employeeKey.trim())
      || !['initial', 'refresher'].includes(requestedType)
      || (requestedType === 'initial' && body.previousAssignmentId !== undefined)
      || (body.previousAssignmentId !== undefined && !mongoose.isValidObjectId(body.previousAssignmentId))) {
      response.status(400).json({ error: 'Provide a valid employee identifier and assignment type.' })
      return
    }

    try {
      const assignment = await createOjtAssignment({
        employeeKey: body.employeeKey.trim().toUpperCase(),
        actorEmployeeKey: request.auth.user.employeeKey,
        assignmentType: requestedType,
        previousAssignmentId: body.previousAssignmentId ?? null,
      })
      try {
        await writeAudit({
          actorEmployeeKey: request.auth.user.employeeKey,
          subjectEmployeeKey: assignment.employeeKey,
          eventType: 'ojt_assignment_created',
          outcome: 'success',
          reasonCode: assignment.assignmentType === 'refresher' ? 'refresher_assignment_created' : 'initial_assignment_created',
          route: request.path,
        })
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:assigned`,
          type: assignment.assignmentType === 'refresher' ? 'refresher_assigned' : 'ojt_assigned',
          title: assignment.assignmentType === 'refresher' ? 'Refresher Conversion OJT assigned' : 'Conversion OJT assigned',
          message: 'Your Conversion OJT is ready. Check your workspace for the assignment and due date.',
          relatedAssignmentId: assignment._id,
        })
      } catch {
        response.status(503).json({ error: 'The assignment was created, but its audit or notification record could not be confirmed. Refresh the assignment list before retrying.' })
        return
      }
      response.status(201).json({ assignment: assignmentSummary(assignment, await AppUser.findOne({ employeeKey: assignment.employeeKey }).select('displayName').lean()) })
    } catch (error) {
      if (error instanceof OjtConfigurationError) {
        response.status(error.status).json({ error: error.message, code: error.code })
        return
      }
      if (error?.code === 11000) {
        response.status(409).json({ error: 'An assignment already exists for this OJT cycle.' })
        return
      }
      response.status(503).json({ error: 'The OJT assignment could not be created.' })
    }
  })

  router.post('/processing/run', authenticate, requireCsrf, requirePermission(ADMIN_PERMISSION), async (request, response) => {
    const now = new Date()
    try {
      const refreshers = await processDueRefreshers({ now, actorEmployeeKey: request.auth.user.employeeKey })
      for (const assignment of refreshers.created) {
        await writeAudit({
          actorEmployeeKey: request.auth.user.employeeKey,
          subjectEmployeeKey: assignment.employeeKey,
          eventType: 'ojt_assignment_created',
          outcome: 'success',
          reasonCode: 'eligible_refresher_assignment_created',
          route: request.path,
        })
        await createEmployeeNotification({
          employeeKey: assignment.employeeKey,
          eventKey: `assignment:${assignment._id}:assigned`,
          type: 'refresher_assigned',
          title: 'Refresher Conversion OJT assigned',
          message: `Your ${assignment.checklistSnapshot.title} refresher is ready. It is due ${assignment.dueAt.toISOString()}.`,
          relatedAssignmentId: assignment._id,
        })
      }
      const reminders = await processDueAssignmentNotifications({ now })
      response.json({
        refresherAssignmentsCreated: refreshers.created.length,
        skippedRefreshers: refreshers.skipped,
        dueNotificationsEvaluated: reminders.length,
      })
    } catch {
      response.status(503).json({ error: 'Processing may have partially completed. Refresh assignments and notifications before retrying.' })
    }
  })

  router.get('/templates/audit', requirePermission('training.content.manage'), async (_request, response) => {
    try {
      const events = await AuditLog.find({
        eventType: { $in: ['template_created', 'template_updated', 'template_published', 'template_status_changed'] },
      })
        .sort({ occurredAt: -1 })
        .limit(25)
        .lean()
      response.json({
        items: events.map((event) => ({
          id: event._id.toString(),
          eventType: event.eventType,
          actorEmployeeKey: event.actorEmployeeKey,
          occurredAt: event.occurredAt,
          metadata: event.metadata ?? {},
        })),
      })
    } catch {
      response.status(503).json({ error: 'Unable to load template audit history.' })
    }
  })

  router.post('/templates', requirePermission('training.content.manage'), async (request, response) => {
    const body = request.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      response.status(400).json({ error: 'Template payload must be an object.' })
      return
    }
    const designation = body.designation
    if (!['associate', 'floor_manager'].includes(designation)) {
      response.status(400).json({ error: 'Designation must be associate or floor_manager.' })
      return
    }
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Conversion OJT'
    const passThresholdPercentage = Number(body.passThresholdPercentage ?? 80)
    if (!Number.isFinite(passThresholdPercentage) || passThresholdPercentage < 1 || passThresholdPercentage > 100) {
      response.status(400).json({ error: 'Pass threshold percentage must be between 1 and 100.' })
      return
    }
    const rawItems = Array.isArray(body.items) ? body.items : []
    if (rawItems.length === 0) {
      response.status(400).json({ error: 'Template must include at least one observation item.' })
      return
    }
    const items = []
    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i]
      const wording = typeof item?.wording === 'string' ? item.wording.trim() : ''
      if (!wording) {
        response.status(400).json({ error: `Observation ${i + 1} is missing wording.` })
        return
      }
      items.push({
        itemKey: typeof item.itemKey === 'string' && item.itemKey.trim() ? item.itemKey.trim() : `obs-${i + 1}`,
        originalSerial: i + 1,
        order: i + 1,
        diloSlot: typeof item.diloSlot === 'string' && item.diloSlot.trim() ? item.diloSlot.trim() : null,
        wording,
        hasRemarks: item.hasRemarks !== false,
      })
    }

    try {
      const latest = await ConversionChecklistTemplate.findOne({ designation }).sort({ version: -1 }).lean()
      const nextVersion = (latest?.version ?? 0) + 1
      const code = `conversion-${designation.replace('_', '-')}-v${nextVersion}`
      const created = await ConversionChecklistTemplate.create({
        code,
        program: 'conversion',
        designation,
        version: nextVersion,
        status: 'draft',
        title,
        sections: [{ name: 'Observations', order: 1, items }],
        items,
        evaluationScale: [
          { option: 'Always', marks: 2 },
          { option: 'Sometimes', marks: 1 },
          { option: 'Never', marks: 0 },
        ],
        maxMarksPerObservation: 2,
        passThresholdPercentage,
        scoredObservationCountConfirmed: true,
        sourceWorkbookTitle: title,
      })
      await AuditLog.create({
        actorEmployeeKey: request.auth.user.employeeKey,
        eventType: 'template_created',
        outcome: 'allowed',
        route: request.path,
        metadata: { templateId: created._id.toString(), code: created.code, designation, version: nextVersion, itemCount: items.length },
      })
      response.status(201).json({ template: created })
    } catch {
      response.status(503).json({ error: 'Unable to create assessment template.' })
    }
  })

  router.put('/templates/:id', requirePermission('training.content.manage'), async (request, response) => {
    const template = await ConversionChecklistTemplate.findById(request.params.id)
    if (!template) {
      response.status(404).json({ error: 'Assessment template not found.' })
      return
    }
    if (template.status !== 'draft') {
      response.status(400).json({ error: 'Only draft templates can be edited. Publish a new version instead.' })
      return
    }
    const body = request.body || {}
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : template.title
    const passThresholdPercentage = Number(body.passThresholdPercentage ?? template.passThresholdPercentage)
    if (!Number.isFinite(passThresholdPercentage) || passThresholdPercentage < 1 || passThresholdPercentage > 100) {
      response.status(400).json({ error: 'Pass threshold percentage must be between 1 and 100.' })
      return
    }
    const rawItems = Array.isArray(body.items) ? body.items : template.items
    if (rawItems.length === 0) {
      response.status(400).json({ error: 'Template must include at least one observation item.' })
      return
    }
    const items = rawItems.map((item, i) => ({
      itemKey: typeof item?.itemKey === 'string' && item.itemKey.trim() ? item.itemKey.trim() : `obs-${i + 1}`,
      originalSerial: i + 1,
      order: i + 1,
      diloSlot: typeof item?.diloSlot === 'string' && item.diloSlot.trim() ? item.diloSlot.trim() : null,
      wording: String(item?.wording ?? '').trim(),
      hasRemarks: item?.hasRemarks !== false,
    }))
    if (items.some((item) => !item.wording)) {
      response.status(400).json({ error: 'All observations must have non-empty wording.' })
      return
    }

    template.title = title
    template.passThresholdPercentage = passThresholdPercentage
    template.items = items
    template.sections = [{ name: 'Observations', order: 1, items }]
    template.scoredObservationCountConfirmed = true
    await template.save()

    await AuditLog.create({
      actorEmployeeKey: request.auth.user.employeeKey,
      eventType: 'template_updated',
      outcome: 'allowed',
      route: request.path,
      metadata: { templateId: template._id.toString(), code: template.code, itemCount: items.length },
    })
    response.json({ template })
  })

  router.post('/templates/:id/publish', requirePermission('training.content.manage'), async (request, response) => {
    const template = await ConversionChecklistTemplate.findById(request.params.id)
    if (!template) {
      response.status(404).json({ error: 'Assessment template not found.' })
      return
    }
    if (!template.items || template.items.length === 0) {
      response.status(400).json({ error: 'Cannot publish an empty template.' })
      return
    }
    template.status = 'published'
    template.scoredObservationCountConfirmed = true
    await template.save()

    await AuditLog.create({
      actorEmployeeKey: request.auth.user.employeeKey,
      eventType: 'template_published',
      outcome: 'allowed',
      route: request.path,
      metadata: { templateId: template._id.toString(), code: template.code, version: template.version },
    })
    response.json({ template })
  })

  router.post('/templates/:id/status', requirePermission('training.content.manage'), async (request, response) => {
    const nextStatus = request.body?.status
    if (!['published', 'retired'].includes(nextStatus)) {
      response.status(400).json({ error: 'Status must be published or retired.' })
      return
    }
    const template = await ConversionChecklistTemplate.findById(request.params.id)
    if (!template) {
      response.status(404).json({ error: 'Assessment template not found.' })
      return
    }
    template.status = nextStatus
    await template.save()

    await AuditLog.create({
      actorEmployeeKey: request.auth.user.employeeKey,
      eventType: 'template_status_changed',
      outcome: 'allowed',
      route: request.path,
      metadata: { templateId: template._id.toString(), code: template.code, status: nextStatus },
    })
    response.json({ template })
  })

  return router
}
