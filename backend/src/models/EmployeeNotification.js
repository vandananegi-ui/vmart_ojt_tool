import mongoose from 'mongoose'

const employeeNotificationSchema = new mongoose.Schema({
  employeeKey: { type: String, required: true, trim: true },
  eventKey: { type: String, required: true, trim: true, maxlength: 180 },
  type: {
    type: String,
    required: true,
    enum: [
      'ojt_assigned',
      'due_soon',
      'overdue',
      'submission_received',
      'submission_returned',
      'submission_approved',
      'result_available',
      'refresher_eligible',
      'refresher_assigned',
    ],
  },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 500 },
  relatedAssignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'ConversionOjtAssignment', default: null },
  readAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' })

employeeNotificationSchema.index({ employeeKey: 1, eventKey: 1 }, { unique: true })
employeeNotificationSchema.index({ employeeKey: 1, createdAt: -1 })

export default mongoose.models.EmployeeNotification
  ?? mongoose.model('EmployeeNotification', employeeNotificationSchema, 'employee_notifications')
