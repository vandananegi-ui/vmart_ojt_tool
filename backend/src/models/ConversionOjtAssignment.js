import mongoose from 'mongoose'
import { conversionOjtResponseSnapshotSchema, conversionOjtReviewSchema } from './ConversionOjtSubmission.js'

const draftResponseSchema = new mongoose.Schema({
  itemKey: { type: String, required: true, trim: true },
  rating: { type: String, enum: ['Always', 'Sometimes', 'Never', null], default: null },
  remarks: { type: String, default: '', maxlength: 1000 },
  remarkedByEmployeeKey: { type: String, default: null, trim: true },
  remarkedAt: { type: Date, default: null },
}, { _id: false, strict: 'throw' })

const reviewStepSchema = new mongoose.Schema({
  level: { type: String, required: true, enum: ['L1', 'L2'] },
  reviewerEmployeeKey: { type: String, required: true, trim: true },
  eligibleReviewerEmployeeKeys: { type: [String], default: [] },
  storeKey: { type: String, required: true, trim: true },
  status: { type: String, required: true, enum: ['pending', 'approved', 'returned'], default: 'pending' },
  reviewedAt: { type: Date, default: null },
}, { _id: false, strict: 'throw' })

const assessmentResultSchema = new mongoose.Schema({
  totalMarks: { type: Number, required: true, min: 0 },
  maxMarks: { type: Number, required: true, min: 1 },
  percentage: { type: Number, required: true, min: 0, max: 100 },
  outcome: { type: String, required: true, enum: ['Pass', 'Fail'] },
  calculatedAt: { type: Date, required: true },
}, { _id: false, strict: 'throw' })

const submissionAttemptSchema = new mongoose.Schema({
  attemptNumber: { type: Number, required: true, min: 1 },
  checklistTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionChecklistTemplate', required: true },
  templateVersion: { type: Number, required: true, min: 1 },
  responseSnapshot: { type: [conversionOjtResponseSnapshotSchema], required: true },
  status: { type: String, required: true, enum: ['submitted', 'returned', 'approved'], default: 'submitted' },
  submittedAt: { type: Date, required: true, default: Date.now },
  reviews: { type: [conversionOjtReviewSchema], default: [] },
  reviewChain: { type: [reviewStepSchema], default: [] },
  assessmentResult: { type: assessmentResultSchema, default: null },
}, { _id: true, strict: 'throw' })

const checklistItemSnapshotSchema = new mongoose.Schema({
  itemKey: { type: String, required: true, trim: true },
  originalSerial: { type: Number, default: null },
  order: { type: Number, required: true, min: 0 },
  diloSlot: { type: String, default: null },
  wording: { type: String, required: true, trim: true },
  hasRemarks: { type: Boolean, default: true },
}, { _id: false, strict: 'throw' })

const checklistSectionSnapshotSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  order: { type: Number, required: true, min: 1 },
  items: { type: [checklistItemSnapshotSchema], required: true },
}, { _id: false, strict: 'throw' })

const evaluationOptionSnapshotSchema = new mongoose.Schema({
  option: { type: String, required: true, enum: ['Always', 'Sometimes', 'Never'] },
  marks: { type: Number, required: true, enum: [0, 1, 2] },
}, { _id: false, strict: 'throw' })

const checklistSnapshotSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true },
  designation: { type: String, required: true, enum: ['associate', 'floor_manager'] },
  version: { type: Number, required: true, min: 1 },
  title: { type: String, required: true, trim: true },
  sourceSheet: { type: String, required: true, trim: true },
  sourceColumns: { type: [String], default: [] },
  evaluatorFields: { type: [String], default: [] },
  sections: { type: [checklistSectionSnapshotSchema], default: [] },
  items: { type: [checklistItemSnapshotSchema], default: [] },
  evaluationScale: { type: [evaluationOptionSnapshotSchema], required: true },
  maxMarksPerObservation: { type: Number, required: true, min: 1 },
  passThresholdPercentage: { type: Number, required: true, min: 0, max: 100 },
  scoredObservationCountConfirmed: { type: Boolean, required: true },
}, { _id: false, strict: 'throw' })

const ruleScoringSnapshotSchema = new mongoose.Schema({
  response: { type: String, required: true, enum: ['Always', 'Sometimes', 'Never'] },
  points: { type: Number, required: true, enum: [0, 1, 2] },
}, { _id: false, strict: 'throw' })

const ruleSnapshotSchema = new mongoose.Schema({
  ruleCode: { type: String, required: true, trim: true },
  ruleName: { type: String, required: true, trim: true },
  version: { type: Number, required: true, min: 1 },
  assignmentDurationValue: { type: Number, required: true, min: 1 },
  assignmentDurationUnit: { type: String, required: true, enum: ['calendar_days'] },
  refresherIntervalValue: { type: Number, required: true, min: 1 },
  refresherIntervalUnit: { type: String, required: true, enum: ['calendar_months'] },
  scoringRules: { type: [ruleScoringSnapshotSchema], required: true },
  passingPercentage: { type: Number, required: true, min: 0, max: 100 },
}, { _id: false, strict: 'throw' })

const assignmentSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true },
  designation: { type: String, required: true, enum: ['associate', 'floor_manager'] },
  assignmentType: { type: String, required: true, enum: ['initial', 'refresher'], default: 'initial' },
  cycleId: { type: String, default: null, trim: true },
  previousAssignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionOjtAssignment', default: null },
  ruleTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionOjtRuleTemplate', default: null },
  ruleVersion: { type: Number, default: null, min: 1 },
  ruleSnapshot: { type: ruleSnapshotSchema, default: null },
  checklistTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionChecklistTemplate', required: true },
  checklistSnapshot: { type: checklistSnapshotSchema, default: null },
  status: { type: String, required: true, enum: ['assigned', 'in_progress', 'submitted', 'returned', 'completed'], default: 'assigned' },
  draftResponses: { type: [draftResponseSchema], default: [] },
  submissionHistory: { type: [submissionAttemptSchema], default: [] },
  currentReviewerEmployeeKey: { type: String, default: null, trim: true },
  eligibleReviewerEmployeeKeys: { type: [String], default: [] },
  currentReviewLevel: { type: String, enum: ['L1', 'L2', null], default: null },
  reviewStoreKey: { type: String, default: null, trim: true },
  reviewerConfigurationPending: { type: Boolean, default: false },
  reviewerExceptionReason: { type: String, default: null, trim: true, maxlength: 120 },
  assignedAt: { type: Date, required: true, default: Date.now },
  dueAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  nextRefresherEligibleAt: { type: Date, default: null },
  assignedByEmployeeKey: { type: String, required: true, trim: true },
  reviewerEmployeeKey: { type: String, default: null, trim: true },
}, { timestamps: true, strict: 'throw' })

assignmentSchema.index({ employeeKey: 1, cycleId: 1 }, {
  unique: true,
  partialFilterExpression: { cycleId: { $type: 'string' } },
})
assignmentSchema.index({ employeeKey: 1, assignedAt: -1 })
assignmentSchema.index({ status: 1, dueAt: 1 })
assignmentSchema.index({ status: 1, nextRefresherEligibleAt: 1 })
assignmentSchema.index({ status: 1, reviewerConfigurationPending: 1, reviewStoreKey: 1 })

export default mongoose.models.ConversionOjtAssignment
  ?? mongoose.model('ConversionOjtAssignment', assignmentSchema, 'conversion_ojt_assignments')
