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

const assignmentSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true },
  designation: { type: String, required: true, enum: ['associate', 'floor_manager'] },
  checklistTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionChecklistTemplate', required: true },
  status: { type: String, required: true, enum: ['assigned', 'in_progress', 'submitted', 'returned', 'completed'], default: 'assigned' },
  draftResponses: { type: [draftResponseSchema], default: [] },
  submissionHistory: { type: [submissionAttemptSchema], default: [] },
  currentReviewerEmployeeKey: { type: String, default: null, trim: true },
  currentReviewLevel: { type: String, enum: ['L1', 'L2', null], default: null },
  reviewStoreKey: { type: String, default: null, trim: true },
  assignedAt: { type: Date, required: true, default: Date.now },
  assignedByEmployeeKey: { type: String, required: true, trim: true },
  reviewerEmployeeKey: { type: String, default: null, trim: true },
}, { timestamps: true, strict: 'throw' })

assignmentSchema.index({ employeeKey: 1 }, { unique: true })

export default mongoose.models.ConversionOjtAssignment
  ?? mongoose.model('ConversionOjtAssignment', assignmentSchema, 'conversion_ojt_assignments')
