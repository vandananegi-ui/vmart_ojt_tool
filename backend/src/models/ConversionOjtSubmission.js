import mongoose from 'mongoose'

export const conversionOjtResponseSnapshotSchema = new mongoose.Schema({
  itemKey: { type: String, required: true, trim: true },
  rating: { type: String, required: true, enum: ['Always', 'Sometimes', 'Never'] },
  originalRating: { type: String, enum: ['Always', 'Sometimes', 'Never'], default: undefined },
  correctedByEmployeeKey: { type: String, default: null, trim: true },
  correctedAt: { type: Date, default: null },
  remarks: { type: String, default: '' },
  reviewerRemarks: { type: [{
    level: { type: String, required: true, enum: ['L1', 'L2'] },
    reviewerEmployeeKey: { type: String, required: true, trim: true },
    comment: { type: String, required: true, maxlength: 1000 },
    occurredAt: { type: Date, required: true },
  }], default: [] },
}, { _id: false, strict: 'throw' })

export const conversionOjtReviewSchema = new mongoose.Schema({
  decision: { type: String, required: true, enum: ['returned', 'approved'] },
  reviewerEmployeeKey: { type: String, required: true, trim: true },
  comment: {
    type: String,
    default: '',
    validate: {
      validator(value) { return this.decision !== 'returned' || value.trim().length > 0 },
      message: 'A correction comment is required when returning a submission.',
    },
  },
  occurredAt: { type: Date, required: true, default: Date.now },
}, { _id: false, strict: 'throw' })

const submissionSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true, index: true },
  assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionOjtAssignment', required: true, index: true },
  attemptNumber: { type: Number, required: true, min: 1 },
  checklistTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionChecklistTemplate', required: true },
  templateVersion: { type: Number, required: true, min: 1 },
  responseSnapshot: { type: [conversionOjtResponseSnapshotSchema], required: true },
  status: { type: String, required: true, enum: ['submitted', 'returned', 'approved'], default: 'submitted' },
  submittedAt: { type: Date, required: true, default: Date.now },
  reviews: { type: [conversionOjtReviewSchema], default: [] },
}, { timestamps: true, strict: 'throw' })

submissionSchema.index({ assignmentId: 1, attemptNumber: 1 }, { unique: true })
submissionSchema.index({ assignmentId: 1, submittedAt: -1 })

export default mongoose.models.ConversionOjtSubmission
  ?? mongoose.model('ConversionOjtSubmission', submissionSchema, 'conversion_ojt_submissions')
