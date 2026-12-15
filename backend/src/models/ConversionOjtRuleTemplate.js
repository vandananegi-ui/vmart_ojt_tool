import mongoose from 'mongoose'

const scoringRuleSchema = new mongoose.Schema({
  response: { type: String, required: true, enum: ['Always', 'Sometimes', 'Never'] },
  points: { type: Number, required: true, enum: [0, 1, 2] },
}, { _id: false, strict: 'throw' })

const ruleTemplateSchema = new mongoose.Schema({
  ruleCode: { type: String, required: true, trim: true },
  ruleName: { type: String, required: true, trim: true },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  active: { type: Boolean, required: true, default: true },
  version: { type: Number, required: true, min: 1 },
  effectiveFrom: { type: Date, required: true },
  effectiveTo: { type: Date, default: null },
  designation: { type: String, required: true, enum: ['associate', 'floor_manager'] },
  checklistTemplateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionChecklistTemplate', required: true },
  assignmentDurationValue: { type: Number, required: true, min: 1 },
  assignmentDurationUnit: { type: String, required: true, enum: ['calendar_days'] },
  refresherIntervalValue: { type: Number, required: true, min: 1 },
  refresherIntervalUnit: { type: String, required: true, enum: ['calendar_months'] },
  scoringRules: { type: [scoringRuleSchema], required: true },
  passingPercentage: { type: Number, required: true, min: 0, max: 100 },
  createdBy: { type: String, default: null, trim: true },
  updatedBy: { type: String, default: null, trim: true },
}, { timestamps: true, strict: 'throw' })

ruleTemplateSchema.index({ ruleCode: 1, version: 1 }, { unique: true })
ruleTemplateSchema.index({ designation: 1, effectiveFrom: -1, effectiveTo: 1 })
ruleTemplateSchema.index({ designation: 1 }, {
  unique: true,
  partialFilterExpression: { active: true },
})
ruleTemplateSchema.pre('validate', function validateEffectiveRange() {
  if (this.effectiveTo && this.effectiveTo <= this.effectiveFrom) {
    this.invalidate('effectiveTo', 'effectiveTo must be later than effectiveFrom.')
  }
})

export default mongoose.models.ConversionOjtRuleTemplate
  ?? mongoose.model('ConversionOjtRuleTemplate', ruleTemplateSchema, 'conversion_ojt_rule_templates')
