import AppUser from '../models/AppUser.js'
import ConversionChecklistTemplate from '../models/ConversionChecklistTemplate.js'
import ConversionOjtAssignment from '../models/ConversionOjtAssignment.js'
import ConversionOjtRuleTemplate from '../models/ConversionOjtRuleTemplate.js'
import EmployeeNotification from '../models/EmployeeNotification.js'
import { conversionChecklistTemplates } from '../data/conversionChecklistTemplates.js'

const initialRules = [
  {
    ruleCode: 'conversion-associate',
    ruleName: 'Associate Conversion OJT',
    designation: 'associate',
    checklistCode: 'conversion-associate-v1',
  },
  {
    ruleCode: 'conversion-floor-manager',
    ruleName: 'Floor Manager Conversion OJT',
    designation: 'floor_manager',
    checklistCode: 'conversion-floor-manager-v1',
  },
]

export class OjtConfigurationError extends Error {
  constructor(message, status = 400, code = 'invalid_configuration') {
    super(message)
    this.name = 'OjtConfigurationError'
    this.status = status
    this.code = code
  }
}

export function addCalendarDays(value, days) {
  const date = new Date(value)
  date.setUTCDate(date.getUTCDate() + days)
  return date
}

export function addCalendarMonths(value, months) {
  const date = new Date(value)
  const originalDay = date.getUTCDate()
  const target = new Date(date)
  target.setUTCDate(1)
  target.setUTCMonth(target.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(originalDay, lastDay))
  return target
}

function isEffective(record, now) {
  return (!record.effectiveFrom || record.effectiveFrom <= now)
    && (!record.effectiveTo || record.effectiveTo > now)
}

function checklistSnapshot(template) {
  const source = typeof template.toObject === 'function' ? template.toObject() : template
  return {
    code: source.code,
    designation: source.designation,
    version: source.version,
    title: source.title,
    sourceSheet: source.sourceSheet,
    sourceColumns: source.sourceColumns || [],
    evaluatorFields: source.evaluatorFields || [],
    sections: source.sections || [],
    items: source.items || [],
    evaluationScale: source.evaluationScale || [],
    maxMarksPerObservation: source.maxMarksPerObservation,
    passThresholdPercentage: source.passThresholdPercentage,
    scoredObservationCountConfirmed: source.scoredObservationCountConfirmed,
  }
}

function ruleSnapshot(rule) {
  return {
    ruleCode: rule.ruleCode,
    ruleName: rule.ruleName,
    version: rule.version,
    assignmentDurationValue: rule.assignmentDurationValue,
    assignmentDurationUnit: rule.assignmentDurationUnit,
    refresherIntervalValue: rule.refresherIntervalValue,
    refresherIntervalUnit: rule.refresherIntervalUnit,
    scoringRules: rule.scoringRules,
    passingPercentage: rule.passingPercentage,
  }
}

function designationCode(value) {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase()
  if (normalized === 'associate') return 'associate'
  if (normalized === 'floor manager') return 'floor_manager'
  return null
}

export async function initializeOjtConfiguration({ now = new Date() } = {}) {
  const checklistResults = { created: [], alreadyExisting: [], skipped: [] }
  for (const template of conversionChecklistTemplates) {
    const existing = await ConversionChecklistTemplate.findOne({ code: template.code }).lean()
    if (existing) {
      checklistResults.alreadyExisting.push(template.code)
      continue
    }
    await ConversionChecklistTemplate.create({
      ...template,
      effectiveFrom: now,
      createdBy: 'SYSTEM:ojt-configuration-seed',
      updatedBy: 'SYSTEM:ojt-configuration-seed',
    })
    checklistResults.created.push(template.code)
  }

  const ruleResults = { created: [], alreadyExisting: [], skipped: [] }
  for (const initialRule of initialRules) {
    const existing = await ConversionOjtRuleTemplate.findOne({
      ruleCode: initialRule.ruleCode,
      version: 1,
    }).lean()
    if (existing) {
      ruleResults.alreadyExisting.push(initialRule.ruleCode)
      continue
    }

    const template = await ConversionChecklistTemplate.findOne({
      code: initialRule.checklistCode,
      designation: initialRule.designation,
      status: 'published',
    }).lean()
    if (!template || !isEffective(template, now)) {
      ruleResults.skipped.push({
        ruleCode: initialRule.ruleCode,
        reason: 'The matching published checklist is unavailable or not effective.',
      })
      continue
    }

    const activeRule = await ConversionOjtRuleTemplate.findOne({
      designation: initialRule.designation,
      active: true,
    }).lean()
    if (activeRule) {
      ruleResults.skipped.push({
        ruleCode: initialRule.ruleCode,
        reason: 'Another active rule already exists for this designation.',
      })
      continue
    }

    try {
      await ConversionOjtRuleTemplate.create({
        ruleCode: initialRule.ruleCode,
        ruleName: initialRule.ruleName,
        description: `Approved ${initialRule.designation === 'associate' ? 'Associate' : 'Floor Manager'} Conversion OJT configuration.`,
        active: true,
        version: 1,
        effectiveFrom: now,
        effectiveTo: null,
        designation: initialRule.designation,
        checklistTemplateId: template._id,
        assignmentDurationValue: 7,
        assignmentDurationUnit: 'calendar_days',
        refresherIntervalValue: 3,
        refresherIntervalUnit: 'calendar_months',
        scoringRules: [
          { response: 'Always', points: 2 },
          { response: 'Sometimes', points: 1 },
          { response: 'Never', points: 0 },
        ],
        passingPercentage: 80,
        createdBy: 'SYSTEM:ojt-configuration-seed',
        updatedBy: 'SYSTEM:ojt-configuration-seed',
      })
      ruleResults.created.push(initialRule.ruleCode)
    } catch (error) {
      if (error?.code !== 11000) throw error
      const concurrentRule = await ConversionOjtRuleTemplate.findOne({
        ruleCode: initialRule.ruleCode,
        version: 1,
      }).lean()
      if (concurrentRule) {
        ruleResults.alreadyExisting.push(initialRule.ruleCode)
      } else {
        ruleResults.skipped.push({
          ruleCode: initialRule.ruleCode,
          reason: 'A conflicting active rule was created concurrently.',
        })
      }
    }
  }

  return { checklists: checklistResults, rules: ruleResults }
}

async function effectiveRuleFor(designation, now) {
  const rules = await ConversionOjtRuleTemplate.find({
    designation,
    active: true,
    effectiveFrom: { $lte: now },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gt: now } }],
  }).sort({ version: -1 }).limit(2).lean()
  if (rules.length !== 1) {
    throw new OjtConfigurationError(
      rules.length ? 'More than one active OJT rule applies. Resolve the configuration before assigning.' : 'No active OJT rule is configured for this designation.',
      409,
      'rule_unavailable',
    )
  }
  return rules[0]
}

function latestResult(assignment) {
  return assignment.submissionHistory?.at(-1)?.assessmentResult ?? null
}

function latestApprovedAt(assignment) {
  const attempt = assignment.submissionHistory?.at(-1)
  return assignment.completedAt
    || attempt?.reviews?.at(-1)?.occurredAt
    || attempt?.submittedAt
    || assignment.updatedAt
}

async function resolvePreviousSuccessfulAssignment(employeeKey, previousAssignmentId, now) {
  if (!previousAssignmentId) {
    throw new OjtConfigurationError('Select the completed assignment that makes this refresher eligible.')
  }
  const previous = await ConversionOjtAssignment.findOne({
    _id: previousAssignmentId,
    employeeKey,
    status: 'completed',
  }).lean()
  if (!previous || previous.submissionHistory?.at(-1)?.status !== 'approved' || latestResult(previous)?.outcome !== 'Pass') {
    throw new OjtConfigurationError('A refresher requires the employee’s latest successful, approved OJT cycle.', 409, 'refresher_not_eligible')
  }
  const latest = await ConversionOjtAssignment.findOne({ employeeKey }).sort({ assignedAt: -1, _id: -1 }).lean()
  if (!latest || latest._id.toString() !== previous._id.toString()) {
    throw new OjtConfigurationError('A newer OJT cycle exists. Refresh the assignment list before processing.', 409, 'refresher_not_eligible')
  }
  const eligibleAt = previous.nextRefresherEligibleAt
    || addCalendarMonths(latestApprovedAt(previous), 3)
  if (eligibleAt > now) {
    throw new OjtConfigurationError('The three-calendar-month refresher interval has not elapsed.', 409, 'refresher_not_eligible')
  }
  return { previous, eligibleAt }
}

export async function createOjtAssignment({
  employeeKey,
  actorEmployeeKey,
  assignmentType = 'initial',
  previousAssignmentId = null,
  now = new Date(),
}) {
  if (!['initial', 'refresher'].includes(assignmentType)) {
    throw new OjtConfigurationError('Assignment type must be initial or refresher.')
  }
  const employee = await AppUser.findOne({ employeeKey, status: 'active' })
    .select('employeeKey designation status displayName')
    .lean()
  if (!employee) {
    throw new OjtConfigurationError('An active application account was not found for this employee.', 404, 'employee_unavailable')
  }
  const designation = designationCode(employee.designation)
  if (!designation) {
    throw new OjtConfigurationError('This employee designation does not have an approved Conversion OJT mapping.', 409, 'unsupported_designation')
  }

  let previous = null
  let cycleId = 'initial'
  if (assignmentType === 'initial') {
    const existing = await ConversionOjtAssignment.findOne({ employeeKey }).select('_id').lean()
    if (existing) {
      throw new OjtConfigurationError('An OJT cycle already exists for this employee. Use refresher eligibility processing only after a successful approval.', 409, 'assignment_exists')
    }
  } else {
    const eligible = await resolvePreviousSuccessfulAssignment(employeeKey, previousAssignmentId, now)
    previous = eligible.previous
    cycleId = `refresher:${previous._id.toString()}`
  }

  const rule = await effectiveRuleFor(designation, now)
  const template = await ConversionChecklistTemplate.findOne({
    _id: rule.checklistTemplateId,
    designation,
    status: 'published',
  }).lean()
  if (!template || !isEffective(template, now)) {
    throw new OjtConfigurationError('The checklist selected by the active OJT rule is unavailable or not effective.', 409, 'checklist_unavailable')
  }
  const dueAt = addCalendarDays(now, rule.assignmentDurationValue)

  try {
    return await ConversionOjtAssignment.create({
      employeeKey: employee.employeeKey,
      designation,
      assignmentType,
      cycleId,
      previousAssignmentId: previous?._id ?? null,
      ruleTemplateId: rule._id,
      ruleVersion: rule.version,
      ruleSnapshot: ruleSnapshot(rule),
      checklistTemplateId: template._id,
      checklistSnapshot: checklistSnapshot(template),
      status: 'assigned',
      draftResponses: [],
      submissionHistory: [],
      assignedAt: now,
      dueAt,
      assignedByEmployeeKey: actorEmployeeKey || 'SYSTEM:ojt-refresher-processor',
    })
  } catch (error) {
    if (error?.code !== 11000) throw error
    const index = error?.keyPattern || {}
    if (index.employeeKey && !index.cycleId) {
      throw new OjtConfigurationError('The legacy one-assignment-per-employee index must be migrated before creating another OJT cycle.', 503, 'cycle_index_migration_required')
    }
    throw new OjtConfigurationError('An assignment already exists for this OJT cycle.', 409, 'assignment_exists')
  }
}

export async function createEmployeeNotification({
  employeeKey,
  eventKey,
  type,
  title,
  message,
  relatedAssignmentId = null,
}) {
  try {
    return await EmployeeNotification.findOneAndUpdate(
      { employeeKey, eventKey },
      { $setOnInsert: { employeeKey, eventKey, type, title, message, relatedAssignmentId } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).lean()
  } catch (error) {
    if (error?.code !== 11000) throw error
    return EmployeeNotification.findOne({ employeeKey, eventKey }).lean()
  }
}

export async function processDueAssignmentNotifications({ now = new Date(), reminderWindowMs = 24 * 60 * 60 * 1000 } = {}) {
  const cursor = ConversionOjtAssignment.find({
    status: { $in: ['assigned', 'in_progress', 'returned'] },
    dueAt: { $ne: null, $lte: addCalendarDays(now, 30) },
  }).select('employeeKey dueAt status').lean().cursor()
  const processed = []
  for await (const assignment of cursor) {
    if (!assignment.dueAt) continue
    if (assignment.dueAt < now) {
      await createEmployeeNotification({
        employeeKey: assignment.employeeKey,
        eventKey: `assignment:${assignment._id}:overdue`,
        type: 'overdue',
        title: 'Conversion OJT overdue',
        message: 'Your assigned Conversion OJT is past its due date. Please complete it as soon as possible.',
        relatedAssignmentId: assignment._id,
      })
      processed.push({ assignmentId: assignment._id, type: 'overdue' })
    } else if (assignment.dueAt.getTime() - now.getTime() <= reminderWindowMs) {
      await createEmployeeNotification({
        employeeKey: assignment.employeeKey,
        eventKey: `assignment:${assignment._id}:due-soon`,
        type: 'due_soon',
        title: 'Conversion OJT due soon',
        message: 'Your assigned Conversion OJT is due within the next 24 hours.',
        relatedAssignmentId: assignment._id,
      })
      processed.push({ assignmentId: assignment._id, type: 'due_soon' })
    }
  }
  return processed
}

export async function processDueRefreshers({ now = new Date(), actorEmployeeKey = null } = {}) {
  const cursor = ConversionOjtAssignment.find({
    status: 'completed',
    nextRefresherEligibleAt: { $ne: null, $lte: now },
    submissionHistory: {
      $elemMatch: { status: 'approved', 'assessmentResult.outcome': 'Pass' },
    },
  }).sort({ nextRefresherEligibleAt: 1 }).lean().cursor()
  const seenEmployees = new Set()
  const created = []
  const skipped = []

  for await (const previous of cursor) {
    if (seenEmployees.has(previous.employeeKey)) continue
    const employee = await AppUser.findOne({ employeeKey: previous.employeeKey, status: 'active' }).select('employeeKey').lean()
    if (!employee) {
      seenEmployees.add(previous.employeeKey)
      skipped.push({ employeeKey: previous.employeeKey, reason: 'Employee account is inactive or unavailable.' })
      continue
    }
    const latest = await ConversionOjtAssignment.findOne({ employeeKey: previous.employeeKey })
      .sort({ assignedAt: -1, _id: -1 })
      .select('_id')
      .lean()
    if (!latest || latest._id.toString() !== previous._id.toString()) continue
    seenEmployees.add(previous.employeeKey)
    try {
      const assignment = await createOjtAssignment({
        employeeKey: previous.employeeKey,
        actorEmployeeKey,
        assignmentType: 'refresher',
        previousAssignmentId: previous._id,
        now,
      })
      created.push(assignment)
    } catch (error) {
      if (error instanceof OjtConfigurationError && [
        'refresher_not_eligible',
        'assignment_exists',
        'employee_unavailable',
        'unsupported_designation',
        'rule_unavailable',
        'checklist_unavailable',
        'cycle_index_migration_required',
      ].includes(error.code)) {
        skipped.push({ employeeKey: previous.employeeKey, reason: error.message })
        continue
      }
      throw error
    }
  }
  return { created, skipped }
}

export function supportedDesignation(value) {
  return designationCode(value)
}

