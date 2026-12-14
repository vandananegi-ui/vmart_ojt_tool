import mongoose from 'mongoose'

const bootstrapStateSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  employeeKey: { type: String, required: true },
  status: { type: String, required: true, enum: ['in_progress', 'completed'] },
  completedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' })

export default mongoose.models.BootstrapState ?? mongoose.model('BootstrapState', bootstrapStateSchema, 'bootstrap_state')
