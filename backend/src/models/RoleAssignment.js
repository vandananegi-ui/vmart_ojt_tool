import mongoose from 'mongoose'

const scopeSchema = new mongoose.Schema({
  type: { type: String, required: true, enum: ['self', 'store', 'region', 'zone', 'organisation', 'platform'] },
  id: { type: String, required: true, trim: true },
}, { _id: false })

const roleAssignmentSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true, index: true },
  roleCode: { type: String, required: true, trim: true, lowercase: true, index: true },
  scope: { type: scopeSchema, required: true },
  grantSource: { type: String, required: true, enum: ['development-mock', 'designation-mapping', 'explicit-admin'] },
  status: { type: String, required: true, enum: ['active', 'revoked'], default: 'active' },
  assignedAt: { type: Date, required: true, default: Date.now },
  expiresAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  grantedByEmployeeKey: { type: String, required: true },
  reason: { type: String, required: true, maxlength: 240 },
}, { timestamps: true, strict: 'throw' })

roleAssignmentSchema.index(
  { employeeKey: 1, roleCode: 1, 'scope.type': 1, 'scope.id': 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
)

export default mongoose.models.RoleAssignment ?? mongoose.model('RoleAssignment', roleAssignmentSchema, 'role_assignments')
