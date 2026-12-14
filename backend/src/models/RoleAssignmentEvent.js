import mongoose from 'mongoose'

const scopeSchema = new mongoose.Schema({
  type: { type: String, enum: ['self', 'store', 'region', 'zone', 'organisation', 'platform'] },
  id: { type: String },
}, { _id: false })

const roleAssignmentEventSchema = new mongoose.Schema({
  eventId: { type: String, default: undefined },
  assignmentId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  employeeKey: { type: String, required: true, index: true },
  roleCode: { type: String, required: true },
  action: { type: String, enum: ['granted', 'revoked', 'scope_changed'], required: true },
  previousScope: { type: scopeSchema, default: null },
  newScope: { type: scopeSchema, default: null },
  actorEmployeeKey: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 240 },
  occurredAt: { type: Date, required: true, default: Date.now, index: true },
}, { versionKey: false, strict: 'throw' })

roleAssignmentEventSchema.index({ eventId: 1 }, { unique: true, sparse: true })

export default mongoose.models.RoleAssignmentEvent ?? mongoose.model('RoleAssignmentEvent', roleAssignmentEventSchema, 'role_assignment_events')
