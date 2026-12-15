import mongoose from 'mongoose'

const checklistItemSchema = new mongoose.Schema({
  itemKey: { type: String, required: true, trim: true },
  originalSerial: { type: Number, default: null },
  order: { type: Number, required: true, min: 1 },
  diloSlot: { type: String, default: null },
  wording: { type: String, required: true, trim: true },
  hasRemarks: { type: Boolean, default: true },
}, { _id: false, strict: 'throw' })

const checklistSectionSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  order: { type: Number, required: true, min: 1 },
  items: { type: [checklistItemSchema], required: true },
}, { _id: false, strict: 'throw' })

const evaluationOptionSchema = new mongoose.Schema({
  option: { type: String, required: true, enum: ['Always', 'Sometimes', 'Never'] },
  marks: { type: Number, required: true, enum: [0, 1, 2] },
}, { _id: false, strict: 'throw' })

const checklistTemplateSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true },
  program: { type: String, required: true, enum: ['conversion'], default: 'conversion' },
  designation: { type: String, required: true, enum: ['associate', 'floor_manager'] },
  version: { type: Number, required: true, min: 1 },
  status: { type: String, required: true, enum: ['draft', 'published', 'retired'], default: 'draft' },
  effectiveFrom: { type: Date, default: null },
  effectiveTo: { type: Date, default: null },
  title: { type: String, required: true, trim: true },
  sourceSheet: { type: String, required: true, trim: true },
  sourceColumns: { type: [String], default: [] },
  evaluatorFields: { type: [String], default: [] },
  sections: { type: [checklistSectionSchema], default: [] },
  items: { type: [checklistItemSchema], default: [] },
  evaluationScale: { type: [evaluationOptionSchema], required: true },
  maxMarksPerObservation: { type: Number, required: true, enum: [2], default: 2 },
  passThresholdPercentage: { type: Number, required: true, enum: [80], default: 80 },
  marksVisibleToLearner: { type: Boolean, required: true, default: false },
  scoredObservationCountConfirmed: { type: Boolean, required: true, default: false },
  createdBy: { type: String, default: null, trim: true },
  updatedBy: { type: String, default: null, trim: true },
}, { timestamps: true, strict: 'throw' })

checklistTemplateSchema.index({ designation: 1, version: 1 }, { unique: true })
checklistTemplateSchema.index({ status: 1, designation: 1 })

export default mongoose.models.ConversionChecklistTemplate
  ?? mongoose.model('ConversionChecklistTemplate', checklistTemplateSchema, 'conversion_checklist_templates')
