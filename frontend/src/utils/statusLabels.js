const STATUS_LABELS = {
  assigned: 'Not Started',
  in_progress: 'In Progress',
  submitted: 'Submitted for Review',
  returned: 'Returned for Correction',
  approved: 'Approved',
  completed: 'Approved',
  Pass: 'Passed',
  Fail: 'Failed',
}

export function formatOjtStatus(status) {
  return STATUS_LABELS[status] || status || 'Not Started'
}

export function getOjtNextAction(status) {
  switch (status) {
    case 'assigned':
      return 'Your Conversion OJT has been assigned. Open My Conversion OJT to begin.'
    case 'in_progress':
      return 'Your progress is saved. Open My Conversion OJT to finish and submit.'
    case 'submitted':
      return 'Your Conversion OJT has been submitted to your Store Manager for review.'
    case 'returned':
      return 'Your Conversion OJT has been returned for correction. Please read your Store Manager’s remarks, update your answers, and submit it again.'
    case 'approved':
    case 'completed':
      return 'Your Conversion OJT has been reviewed. Your final result is available in My Conversion OJT.'
    default:
      return 'Check My Conversion OJT for your current assignment.'
  }
}
