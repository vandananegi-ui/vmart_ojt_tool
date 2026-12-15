import mongoose from 'mongoose'

const identityLinkSchema = new mongoose.Schema({
  issuer: { type: String, required: true, trim: true },
  subject: { type: String, required: true, trim: true },
}, { _id: false })

const appUserSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true, unique: true, index: true },
  identityLinks: { type: [identityLinkSchema], default: [] },
  displayName: { type: String, trim: true, maxlength: 120, default: '' },
  designation: { type: String, trim: true, maxlength: 80, default: '' },
  passwordHash: { type: String, select: false, default: undefined },
  setupTokenHash: { type: String, select: false, default: undefined },
  setupTokenExpiresAt: { type: Date, select: false, default: undefined },
  status: { type: String, enum: ['active', 'disabled'], default: 'active', required: true },
  authorizationVersion: { type: Number, default: 1, min: 1 },
}, { timestamps: true, strict: 'throw' })

appUserSchema.index({ 'identityLinks.issuer': 1, 'identityLinks.subject': 1 }, { unique: true })
appUserSchema.index({ setupTokenHash: 1 }, { unique: true, sparse: true })

export default mongoose.models.AppUser ?? mongoose.model('AppUser', appUserSchema, 'app_users')
