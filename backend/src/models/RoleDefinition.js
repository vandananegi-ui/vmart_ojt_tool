import mongoose from 'mongoose'

const permissionAuditEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true },
  actorEmployeeKey: { type: String, default: null },
  subjectEmployeeKey: { type: String, default: null },
  eventType: { type: String, required: true, enum: ['role_permissions_updated'] },
  outcome: { type: String, required: true, enum: ['success', 'denied'] },
  reasonCode: { type: String, required: true, maxlength: 80 },
  route: { type: String, maxlength: 180 },
  permissionKey: { type: String, maxlength: 120 },
  roleCode: { type: String, maxlength: 80 },
  scopeType: { type: String, maxlength: 40 },
  scopeId: { type: String, maxlength: 120 },
  occurredAt: { type: Date, required: true },
}, { _id: false, strict: 'throw' })

const permissionHistorySchema = new mongoose.Schema({
  version: { type: Number, required: true },
  actorEmployeeKey: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 240 },
  previousPermissions: { type: [String], required: true },
  newPermissions: { type: [String], required: true },
  occurredAt: { type: Date, required: true },
  auditEvents: { type: [permissionAuditEventSchema], default: [] },
}, { _id: false, strict: 'throw' })

const roleDefinitionSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, lowercase: true },
  label: { type: String, required: true, trim: true },
  permissions: { type: [String], default: [] },
  scopeTypes: { type: [String], enum: ['self', 'store', 'region', 'zone', 'organisation', 'platform'], default: [] },
  sensitive: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  version: { type: Number, default: 1, min: 1 },
  permissionHistory: { type: [permissionHistorySchema], default: [] },
}, { timestamps: true, strict: 'throw' })

export default mongoose.models.RoleDefinition ?? mongoose.model('RoleDefinition', roleDefinitionSchema, 'role_definitions')
