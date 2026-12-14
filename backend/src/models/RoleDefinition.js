import mongoose from 'mongoose'

const roleDefinitionSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, lowercase: true },
  label: { type: String, required: true, trim: true },
  permissions: { type: [String], default: [] },
  scopeTypes: { type: [String], enum: ['self', 'store', 'region', 'zone', 'organisation', 'platform'], default: [] },
  sensitive: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  version: { type: Number, default: 1, min: 1 },
}, { timestamps: true, strict: 'throw' })

export default mongoose.models.RoleDefinition ?? mongoose.model('RoleDefinition', roleDefinitionSchema, 'role_definitions')
