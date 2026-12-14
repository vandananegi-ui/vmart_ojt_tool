import mongoose from 'mongoose'

const loginAttemptSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  failures: { type: Number, required: true, default: 0, min: 0 },
  lockedUntil: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, strict: 'throw' })

loginAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.LoginAttempt ?? mongoose.model('LoginAttempt', loginAttemptSchema, 'login_attempts')
