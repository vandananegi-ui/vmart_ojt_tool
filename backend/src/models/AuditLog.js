import mongoose from 'mongoose'

const auditLogSchema = new mongoose.Schema({
  eventId: { type: String, default: undefined },
  actorEmployeeKey: { type: String, default: null, index: true },
  subjectEmployeeKey: { type: String, default: null, index: true },
  eventType: {
    type: String,
    enum: ['login_succeeded', 'login_denied', 'logout', 'access_denied', 'session_expired', 'session_invalidated', 'role_granted', 'role_denied', 'role_revoked', 'role_permissions_updated', 'self_approval_denied', 'review_authorization_checked', 'review_approved', 'review_returned', 'employee_account_created', 'employee_details_updated', 'employee_setup_link_issued', 'employee_initial_password_configured', 'employee_account_activated', 'employee_account_deactivated', 'ojt_assignment_created', 'ojt_rule_status_changed'],
    required: true,
  },
  outcome: { type: String, enum: ['success', 'denied'], required: true },
  reasonCode: { type: String, required: true, maxlength: 80 },
  route: { type: String, maxlength: 180 },
  permissionKey: { type: String, maxlength: 120 },
  roleCode: { type: String, maxlength: 80 },
  scopeType: { type: String, maxlength: 40 },
  scopeId: { type: String, maxlength: 120 },
  occurredAt: { type: Date, required: true, default: Date.now, index: true },
}, { versionKey: false, strict: 'throw' })

auditLogSchema.index({ eventId: 1 }, { unique: true, sparse: true })

export default mongoose.models.AuditLog ?? mongoose.model('AuditLog', auditLogSchema, 'audit_logs')
