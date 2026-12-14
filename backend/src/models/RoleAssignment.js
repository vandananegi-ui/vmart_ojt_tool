import mongoose from 'mongoose'

const scopeSchema = new mongoose.Schema({
  type: { type: String, required: true, enum: ['self', 'store', 'region', 'zone', 'organisation', 'platform'] },
  id: { type: String, required: true, trim: true },
}, { _id: false })

const auditEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true },
  actorEmployeeKey: { type: String, default: null },
  subjectEmployeeKey: { type: String, default: null },
  eventType: { type: String, required: true, enum: ['role_granted', 'role_revoked'] },
  outcome: { type: String, required: true, enum: ['success', 'denied'] },
  reasonCode: { type: String, required: true, maxlength: 80 },
  route: { type: String, maxlength: 180 },
  permissionKey: { type: String, maxlength: 120 },
  roleCode: { type: String, maxlength: 80 },
  scopeType: { type: String, maxlength: 40 },
  scopeId: { type: String, maxlength: 120 },
  occurredAt: { type: Date, required: true },
}, { _id: false, strict: 'throw' })

const assignmentHistorySchema = new mongoose.Schema({
  eventId: { type: String, required: true },
  action: { type: String, required: true, enum: ['granted', 'revoked', 'scope_changed'] },
  previousScope: { type: scopeSchema, default: null },
  newScope: { type: scopeSchema, default: null },
  actorEmployeeKey: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 240 },
  occurredAt: { type: Date, required: true },
  auditEvent: { type: auditEventSchema, required: true },
}, { _id: false, strict: 'throw' })

const roleAssignmentSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true, index: true },
  roleCode: { type: String, required: true, trim: true, lowercase: true, index: true },
  scope: { type: scopeSchema, required: true },
  grantSource: { type: String, required: true, enum: ['development-mock', 'designation-mapping', 'explicit-admin', 'initial-bootstrap'] },
  status: { type: String, required: true, enum: ['active', 'revoked'], default: 'active' },
  assignedAt: { type: Date, required: true, default: Date.now },
  expiresAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  grantedByEmployeeKey: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 240 },
  history: { type: [assignmentHistorySchema], default: [] },
}, { timestamps: true, strict: 'throw' })

roleAssignmentSchema.index(
  { employeeKey: 1, roleCode: 1, 'scope.type': 1, 'scope.id': 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
)

export default mongoose.models.RoleAssignment ?? mongoose.model('RoleAssignment', roleAssignmentSchema, 'role_assignments')
