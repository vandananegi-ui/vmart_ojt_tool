import mongoose from 'mongoose'

const authSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, select: false },
  csrfTokenHash: { type: String, required: true, select: false },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'AppUser', required: true, index: true },
  employeeKey: { type: String, required: true, index: true },
  authorizationVersion: { type: Number, required: true, min: 1 },
  authenticationMethod: { type: String, enum: ['development-mock', 'standalone-password', 'peoplestrong-sso'], required: true },
  issuedAt: { type: Date, required: true, default: Date.now },
  lastSeenAt: { type: Date, required: true, default: Date.now },
  idleExpiresAt: { type: Date, required: true },
  absoluteExpiresAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
}, { timestamps: true, strict: 'throw' })

authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.models.AuthSession ?? mongoose.model('AuthSession', authSessionSchema, 'auth_sessions')
